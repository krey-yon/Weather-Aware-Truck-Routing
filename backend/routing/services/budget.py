"""Shared call budget for public routing, weather, and geocoding providers.

Every outbound call takes a lease from Django cache first. Cache hits never
reach this module. A lease reserves its cost immediately so two workers cannot
both spend the same remainder. ``spend`` keeps the reservation. ``release_unspent``
gives it back when the request was never sent.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from django.core.cache import cache

OSRM_GAP_SECONDS = 1.1
NOMINATIM_GAP_SECONDS = 1.1
PHOTON_PER_SECOND = 2
OPEN_METEO_PER_MINUTE = 480
OPEN_METEO_PER_HOUR = 4_000
OPEN_METEO_PER_DAY = 8_000
FLIGHT_TTL_SECONDS = 20
LOCK_WAIT_SECONDS = 2.0

WEATHER_DAY_STOP_KEY = "budget:wx:day:stop"


@dataclass
class Lease:
    provider: str
    granted: int
    reason: str
    _counters: list[tuple[str, int, int]] = field(default_factory=list)
    _pace_key: str | None = None
    _pace_value: float | None = None
    _spent: bool = False
    _closed: bool = False

    def spend(self, sent: int | None = None) -> None:
        """Keep the reservation, refunding any locations that were not sent."""
        if self._spent or self._closed or self.granted <= 0:
            self._spent = True
            return
        actual = self.granted if sent is None else max(0, min(int(sent), self.granted))
        refund = self.granted - actual
        if refund and self._counters:
            _refund_counters(self._counters, refund)
        self._spent = True

    def release_unspent(self) -> None:
        """Return a reservation that never left the process."""
        if self._spent or self._closed:
            return
        if self.granted and self._counters:
            _refund_counters(self._counters, self.granted)
        if self._pace_key is not None and cache.get(self._pace_key) == self._pace_value:
            cache.delete(self._pace_key)
        self._closed = True


def admit(provider: str, cost: int = 1, *, wait: bool = False) -> Lease:
    """Reserve ``cost`` units, or a smaller count when the bucket is short."""
    if cost <= 0:
        return Lease(provider=provider, granted=0, reason="ok")
    if provider == "osrm":
        return _admit_paced("osrm", "budget:osrm:next", OSRM_GAP_SECONDS, wait=wait)
    if provider == "nominatim":
        return _admit_paced(
            "nominatim",
            "budget:nominatim:next",
            NOMINATIM_GAP_SECONDS,
            wait=wait,
        )
    if provider == "photon":
        return _admit_photon()
    if provider == "open-meteo":
        return _admit_weather(cost)
    raise ValueError(f"Unknown provider budget: {provider}")


def weather_bucket_keys(now: datetime | None = None) -> dict[str, str]:
    moment = (now or datetime.now(UTC)).astimezone(UTC)
    return {
        "minute": f"budget:wx:min:{moment.strftime('%Y%m%d%H%M')}",
        "hour": f"budget:wx:hour:{moment.strftime('%Y%m%d%H')}",
        "day": f"budget:wx:day:{moment.strftime('%Y%m%d')}",
        "stop": WEATHER_DAY_STOP_KEY,
    }


def mark_weather_day_stop() -> None:
    """Block new weather calls until the next UTC midnight."""
    cache.set(WEATHER_DAY_STOP_KEY, "1", timeout=_seconds_until_utc_midnight())


def claim_single_flight(provider: str, digest: str) -> bool:
    return bool(cache.add(_flight_key(provider, digest), "1", timeout=FLIGHT_TTL_SECONDS))


def release_single_flight(provider: str, digest: str) -> None:
    cache.delete(_flight_key(provider, digest))


def wait_single_flight(provider: str, digest: str, seconds: float = 8.0) -> None:
    """Block until the owner finishes or the lock expires."""
    key = _flight_key(provider, digest)
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if cache.get(key) is None:
            return
        time.sleep(0.05)


def _flight_key(provider: str, digest: str) -> str:
    return f"inflight:{provider}:{digest}"


def _seconds_until_utc_midnight() -> int:
    now = datetime.now(UTC)
    tomorrow = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return max(60, int((tomorrow - now).total_seconds()))


def _read_int(key: str) -> int:
    value = cache.get(key)
    if isinstance(value, bool) or not isinstance(value, int | float):
        return 0
    return int(value)


def _under_lock(name: str, fn):
    key = f"budget:lock:{name}"
    deadline = time.monotonic() + LOCK_WAIT_SECONDS
    while True:
        if cache.add(key, "1", timeout=5):
            try:
                return fn()
            finally:
                cache.delete(key)
        if time.monotonic() >= deadline:
            return None
        time.sleep(0.02)


def _refund_counters(counters: list[tuple[str, int, int]], amount: int) -> None:
    def _apply() -> None:
        for key, _ttl, _reserved in counters:
            cache.set(key, max(0, _read_int(key) - amount), timeout=_ttl_of(key, counters))

    _under_lock("wx", _apply)


def _ttl_of(key: str, counters: list[tuple[str, int, int]]) -> int:
    for candidate, ttl, _reserved in counters:
        if candidate == key:
            return ttl
    return 120


def _admit_weather(cost: int) -> Lease:
    if cache.get(WEATHER_DAY_STOP_KEY):
        return Lease(provider="open-meteo", granted=0, reason="day")

    def _reserve():
        if cache.get(WEATHER_DAY_STOP_KEY):
            return 0, "day", []
        keys = weather_bucket_keys()
        specs = (
            (keys["minute"], OPEN_METEO_PER_MINUTE, 120),
            (keys["hour"], OPEN_METEO_PER_HOUR, 2 * 60 * 60),
            (keys["day"], OPEN_METEO_PER_DAY, 26 * 60 * 60),
        )
        rooms = [max(0, ceiling - _read_int(key)) for key, ceiling, _ttl in specs]
        granted = min(cost, *rooms)
        if granted <= 0:
            if rooms[2] <= 0:
                reason = "day"
            elif rooms[1] <= 0:
                reason = "hour"
            else:
                reason = "minute"
            return 0, reason, []
        reserved: list[tuple[str, int, int]] = []
        for key, _ceiling, ttl in specs:
            cache.set(key, _read_int(key) + granted, timeout=ttl)
            reserved.append((key, ttl, granted))
        reason = "ok" if granted == cost else "partial"
        return granted, reason, reserved

    reserved_result = _under_lock("wx", _reserve)
    if reserved_result is None:
        return Lease(provider="open-meteo", granted=0, reason="minute")
    granted, reason, counters = reserved_result
    return Lease(provider="open-meteo", granted=granted, reason=reason, _counters=counters)


def _admit_paced(provider: str, key: str, gap: float, *, wait: bool) -> Lease:
    slot = _take_pace_slot(provider, key, gap)
    if slot is not None:
        return slot
    if not wait:
        return Lease(provider=provider, granted=0, reason="pace")
    nxt = cache.get(key)
    ready_at = float(nxt) if isinstance(nxt, int | float) else time.time()
    delay = min(gap, max(0.0, ready_at - time.time()))
    if delay >= 0.05:
        time.sleep(delay)
    slot = _take_pace_slot(provider, key, gap)
    if slot is not None:
        return slot
    return Lease(provider=provider, granted=0, reason="pace")


def _take_pace_slot(provider: str, key: str, gap: float) -> Lease | None:
    def _reserve():
        now = time.time()
        nxt = cache.get(key)
        if isinstance(nxt, int | float) and float(nxt) > now + 0.01:
            return None
        slot_at = now + gap
        cache.set(key, slot_at, timeout=2)
        return slot_at

    slot_at = _under_lock(provider, _reserve)
    if slot_at is None:
        return None
    return Lease(
        provider=provider,
        granted=1,
        reason="ok",
        _pace_key=key,
        _pace_value=slot_at,
    )


def _admit_photon() -> Lease:
    def _reserve():
        second = int(time.time())
        key = f"budget:photon:sec:{second}"
        used = _read_int(key)
        if used >= PHOTON_PER_SECOND:
            return None
        cache.set(key, used + 1, timeout=2)
        return key

    key = _under_lock("photon", _reserve)
    if not key:
        return Lease(provider="photon", granted=0, reason="pace")
    return Lease(provider="photon", granted=1, reason="ok")
