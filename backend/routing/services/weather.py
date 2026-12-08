from __future__ import annotations

import hashlib
import logging
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from django.conf import settings
from django.core.cache import cache

from routing.domain.risk import RiskLevel, evaluate_checkpoint_risk
from routing.domain.validators import validate_finite_float
from routing.services.budget import (
    admit,
    claim_single_flight,
    mark_weather_day_stop,
    release_single_flight,
    wait_single_flight,
)
from routing.services.upstream import UpstreamRateLimitError, is_daily_quota, request_with_backoff

logger = logging.getLogger(__name__)

COMPASS_DIRS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]
MAX_MATCH_GAP_SECONDS = 5400  # 90 minutes beyond forecast horizon -> Unknown
OPEN_METEO_CHUNK = 80
WEATHER_CACHE_TTL = 600
# Open-Meteo counts each coordinate toward a 600-call minute limit.
# One long trip at 10-mile spacing can exceed that in a single request.
MAX_WEATHER_LOCATIONS = 80
# Off-route halo. Kept small enough to share the checkpoint request when possible.
MAX_CORRIDOR_GRID_POINTS = 40


class WeatherError(Exception):
    pass


def degrees_to_compass(deg: float | None) -> str:
    if deg is None:
        return "VAR"
    idx = round((float(deg) % 360.0) / 22.5) % 16
    return COMPASS_DIRS[idx]


def _convert_wind_to_mph(value: float, unit: str) -> float:
    u = unit.lower().strip()
    if "km" in u:
        return value * 0.621371
    if "m/s" in u or "ms" in u:
        return value * 2.23694
    if "kn" in u:
        return value * 1.15078
    return value


def _convert_precip_to_inches(value: float, unit: str) -> float:
    u = unit.lower().strip()
    if u == "cm":
        return value / 2.54
    if u == "mm":
        return value / 25.4
    return value


def _normalize_open_meteo_entry(entry: dict[str, Any]) -> dict[str, Any]:
    hourly = entry.get("hourly") or {}
    units = entry.get("hourly_units") or {}
    times = hourly.get("time") or []
    winds = hourly.get("wind_speed_10m") or []
    wind_dirs = hourly.get("wind_direction_10m") or []
    rains = hourly.get("rain") or []
    snows = hourly.get("snowfall") or []
    temps = hourly.get("temperature_2m") or []

    wind_unit = str(units.get("wind_speed_10m") or "mp/h")
    rain_unit = str(units.get("rain") or "inch")
    snow_unit = str(units.get("snowfall") or "inch")

    normalized_hours: list[dict[str, Any]] = []
    for i, t_str in enumerate(times):
        dt = datetime.fromisoformat(t_str.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)

        w_val = validate_finite_float(winds[i] if i < len(winds) else None, min_val=0.0)
        r_val = validate_finite_float(rains[i] if i < len(rains) else None, min_val=0.0)
        s_val = validate_finite_float(snows[i] if i < len(snows) else None, min_val=0.0)
        wd = validate_finite_float(wind_dirs[i] if i < len(wind_dirs) else None)
        temp = validate_finite_float(temps[i] if i < len(temps) else None)

        if w_val is None or r_val is None or s_val is None:
            normalized_hours.append(
                {
                    "time_utc": dt,
                    "missing": True,
                    "wind_mph": None,
                    "wind_dir": "—",
                    "rain_in_hr": None,
                    "snow_in_hr": None,
                    "temp_f": round(temp, 1) if temp is not None else None,
                }
            )
            continue

        normalized_hours.append(
            {
                "time_utc": dt,
                "missing": False,
                "wind_mph": _convert_wind_to_mph(w_val, wind_unit),
                "wind_dir": degrees_to_compass(wd),
                "rain_in_hr": _convert_precip_to_inches(r_val, rain_unit),
                "snow_in_hr": _convert_precip_to_inches(s_val, snow_unit),
                "temp_f": round(temp, 1) if temp is not None else None,
            }
        )

    return {
        "lat": float(entry.get("latitude", 0.0)),
        "lng": float(entry.get("longitude", 0.0)),
        "hours": normalized_hours,
    }


def corridor_grid_budget(unique_checkpoint_count: int) -> int:
    """How many halo points fit without opening another Open-Meteo request."""
    if unique_checkpoint_count <= 0:
        return MAX_CORRIDOR_GRID_POINTS
    room = OPEN_METEO_CHUNK - (unique_checkpoint_count % OPEN_METEO_CHUNK)
    if room == OPEN_METEO_CHUNK:
        return 0
    return min(MAX_CORRIDOR_GRID_POINTS, room)


def _weather_point_cache_key(date_bucket: str, lng: float, lat: float) -> str:
    return f"wxpt:{date_bucket}:{lng:.3f},{lat:.3f}"


def select_weather_sites(count: int, limit: int = MAX_WEATHER_LOCATIONS) -> list[int]:
    """Evenly spaced indexes, always keeping the first and last point."""
    if count <= limit:
        return list(range(count))
    if limit <= 1:
        return [0]
    picked: list[int] = []
    for step in range(limit):
        idx = round(step * (count - 1) / (limit - 1))
        if not picked or picked[-1] != idx:
            picked.append(idx)
    return picked


def _nearest_site(point: list[float], sites: list[list[float]]) -> int:
    plng, plat = point
    best_i = 0
    best_d = float("inf")
    for idx, site in enumerate(sites):
        dist = (plng - site[0]) ** 2 + (plat - site[1]) ** 2
        if dist < best_d:
            best_d = dist
            best_i = idx
    return best_i


def fetch_batched_weather(
    points: list[list[float]],
    departure_utc: datetime,
    horizon_hours: int = 56,
) -> list[dict[str, Any]]:
    if not points:
        return []

    # Deduplicate rounded coordinates to cut Open-Meteo payload size across routes
    unique_points: list[list[float]] = []
    coord_to_uidx: dict[tuple[float, float], int] = {}
    point_mapping: list[int] = []

    for pt in points:
        key = (round(float(pt[0]), 3), round(float(pt[1]), 3))
        uidx = coord_to_uidx.get(key)
        if uidx is None:
            uidx = len(unique_points)
            coord_to_uidx[key] = uidx
            unique_points.append([key[0], key[1]])
        point_mapping.append(uidx)

    coord_key = "|".join(f"{pt[0]:.3f},{pt[1]:.3f}" for pt in unique_points)
    date_bucket = departure_utc.astimezone(UTC).strftime("%Y-%m-%dT%H")
    cache_key = "wx:" + hashlib.sha256(f"{date_bucket}:{coord_key}".encode()).hexdigest()[:24]
    cached = cache.get(cache_key)
    if cached is not None and len(cached) == len(unique_points):
        return [cached[idx] for idx in point_mapping]

    site_indexes = select_weather_sites(len(unique_points))
    sites = [unique_points[idx] for idx in site_indexes]
    site_series: list[dict[str, Any] | None] = [None] * len(sites)
    missing_points: list[list[float]] = []
    missing_indexes: list[int] = []
    for idx, pt in enumerate(sites):
        point_hit = cache.get(_weather_point_cache_key(date_bucket, pt[0], pt[1]))
        if point_hit is not None:
            site_series[idx] = point_hit
        else:
            missing_points.append(pt)
            missing_indexes.append(idx)

    if missing_points:
        _fill_cold_weather_points(
            sites,
            site_series,
            missing_points,
            missing_indexes,
            date_bucket,
            departure_utc,
            horizon_hours,
        )

    known = [
        (pt, series)
        for pt, series in zip(sites, site_series, strict=True)
        if series is not None
    ]
    if not known:
        raise WeatherError("Unexpected Open-Meteo coordinate count mismatch.")
    known_sites = [pt for pt, _series in known]
    known_series = [series for _pt, series in known]
    stored: list[dict[str, Any]] = []
    for pt in unique_points:
        nearest_idx = _nearest_site(pt, known_sites)
        is_estimate = pt != known_sites[nearest_idx]
        stored.append({**known_series[nearest_idx], "is_estimate": is_estimate})
    cache.set(cache_key, stored, timeout=WEATHER_CACHE_TTL)
    return [stored[idx] for idx in point_mapping]


def _fill_cold_weather_points(
    sites: list[list[float]],
    site_series: list[dict[str, Any] | None],
    missing_points: list[list[float]],
    missing_indexes: list[int],
    date_bucket: str,
    departure_utc: datetime,
    horizon_hours: int,
) -> None:
    digest = hashlib.sha256(
        (
            f"{date_bucket}:" + "|".join(f"{pt[0]:.3f},{pt[1]:.3f}" for pt in missing_points)
        ).encode()
    ).hexdigest()[:24]
    owner = claim_single_flight("open-meteo", digest)
    if not owner:
        wait_single_flight("open-meteo", digest)
        still_points: list[list[float]] = []
        still_indexes: list[int] = []
        for idx, pt in zip(missing_indexes, missing_points, strict=True):
            point_hit = cache.get(_weather_point_cache_key(date_bucket, pt[0], pt[1]))
            if point_hit is not None:
                site_series[idx] = point_hit
            else:
                still_points.append(pt)
                still_indexes.append(idx)
        missing_points = still_points
        missing_indexes = still_indexes
        if missing_points:
            owner = claim_single_flight("open-meteo", digest)
        else:
            return
    try:
        if not missing_points:
            return
        lease = admit("open-meteo", len(missing_points))
        sent = False
        try:
            if lease.granted == 0 and lease.reason == "day":
                raise UpstreamRateLimitError(
                    "Weather budget is spent for today.",
                    reason="day",
                )
            if lease.granted == 0:
                if not any(series is not None for series in site_series):
                    raise UpstreamRateLimitError(
                        "The weather service is rate limiting requests. "
                        "Wait a minute and try again, or switch to Demo data."
                    )
                return
            fetch_points = missing_points
            fetch_indexes = missing_indexes
            if lease.granted < len(missing_points):
                picked = select_weather_sites(len(missing_points), lease.granted)
                fetch_points = [missing_points[idx] for idx in picked]
                fetch_indexes = [missing_indexes[idx] for idx in picked]
            lease.spend(len(fetch_points))
            sent = True
            fetched = _fetch_open_meteo_chunks(fetch_points, departure_utc, horizon_hours)
            if len(fetched) != len(fetch_points):
                raise WeatherError("Unexpected Open-Meteo coordinate count mismatch.")
            for idx, series in zip(fetch_indexes, fetched, strict=True):
                site_series[idx] = series
                lng, lat = sites[idx]
                cache.set(
                    _weather_point_cache_key(date_bucket, lng, lat),
                    series,
                    timeout=WEATHER_CACHE_TTL,
                )
        finally:
            if not sent:
                lease.release_unspent()
    finally:
        if owner:
            release_single_flight("open-meteo", digest)


def _fetch_open_meteo_chunks(
    unique_points: list[list[float]],
    departure_utc: datetime,
    horizon_hours: int,
) -> list[dict[str, Any]]:
    unique_series: list[dict[str, Any]] = []
    start_date = departure_utc.astimezone(UTC).date()
    end_date = (departure_utc.astimezone(UTC) + timedelta(hours=horizon_hours)).date()

    try:
        with httpx.Client(timeout=18.0) as client:
            for start_idx in range(0, len(unique_points), OPEN_METEO_CHUNK):
                chunk = unique_points[start_idx : start_idx + OPEN_METEO_CHUNK]
                lats = ",".join(f"{pt[1]:.4f}" for pt in chunk)
                lngs = ",".join(f"{pt[0]:.4f}" for pt in chunk)
                params = {
                    "latitude": lats,
                    "longitude": lngs,
                    "hourly": "wind_speed_10m,wind_direction_10m,rain,snowfall,temperature_2m",
                    "wind_speed_unit": "mph",
                    "precipitation_unit": "inch",
                    "temperature_unit": "fahrenheit",
                    "timezone": "UTC",
                    "start_date": start_date.isoformat(),
                    "end_date": end_date.isoformat(),
                }
                resp = request_with_backoff(
                    client,
                    "GET",
                    f"{settings.OPEN_METEO_BASE_URL}/v1/forecast",
                    params=params,
                )
                if resp.status_code == 429:
                    if is_daily_quota(resp):
                        mark_weather_day_stop()
                        raise UpstreamRateLimitError(
                            "Weather budget is spent for today.",
                            reason="day",
                        )
                    raise UpstreamRateLimitError(
                        "The weather service is rate limiting requests. "
                        "Wait a minute and try again, or switch to Demo data."
                    )
                resp.raise_for_status()
                payload = resp.json()
                entries = payload if isinstance(payload, list) else [payload]
                for entry in entries:
                    unique_series.append(_normalize_open_meteo_entry(entry))
    except httpx.TimeoutException as exc:
        logger.warning("Weather provider timed out: %s", type(exc).__name__)
        raise WeatherError(
            "Weather forecast service timed out. Retry shortly or switch to Demo data."
        ) from exc
    except httpx.HTTPStatusError as exc:
        code = exc.response.status_code
        logger.warning("Weather provider returned HTTP %s", code)
        if code == 400:
            raise WeatherError(
                "Weather forecast data is unavailable for the selected departure window. Choose a closer date or switch to Demo data."
            ) from exc
        raise WeatherError(
            f"Weather forecast service is temporarily unavailable (HTTP {code})."
        ) from exc
    except httpx.HTTPError as exc:
        logger.warning("Weather provider request failed: %s", type(exc).__name__)
        raise WeatherError(
            "Weather forecast service could not be reached. Retry or switch to Demo data."
        ) from exc

    if len(unique_series) != len(unique_points):
        raise WeatherError("Unexpected Open-Meteo coordinate count mismatch.")
    return unique_series


def match_weather_at_eta(series: dict[str, Any], eta_utc: datetime) -> dict[str, Any]:
    hours = series.get("hours") or []
    if not hours:
        return {
            "missing": True,
            "wind_mph": None,
            "wind_dir": "—",
            "rain_in_hr": None,
            "snow_in_hr": None,
            "temp_f": None,
        }
    target_ts = eta_utc.astimezone(UTC).timestamp()
    best = min(hours, key=lambda h: abs(h["time_utc"].timestamp() - target_ts))
    gap = abs(best["time_utc"].timestamp() - target_ts)
    if gap > MAX_MATCH_GAP_SECONDS or best.get("missing"):
        return {
            "missing": True,
            "wind_mph": None,
            "wind_dir": "—",
            "rain_in_hr": None,
            "snow_in_hr": None,
            "temp_f": None,
        }
    return best


def build_heatmap_frames(
    corridor_points: list[list[float]],
    weather_series: list[dict[str, Any]],
    departure_utc: datetime,
    load_weight_lbs: float,
) -> list[dict[str, Any]]:
    frames: list[dict[str, Any]] = []
    dep_utc = departure_utc.astimezone(UTC)
    for hour_offset in range(49):
        frame_dt = dep_utc + timedelta(hours=hour_offset)
        frame_points: list[list[float | int | None]] = []
        for pt, series in zip(corridor_points, weather_series, strict=True):
            wx = match_weather_at_eta(series, frame_dt)
            if wx.get("missing"):
                frame_points.append([round(pt[0], 4), round(pt[1], 4), 0.0, -1, 0.0, 0.0, 0.0])
                continue
            risk = evaluate_checkpoint_risk(
                wx["wind_mph"],
                wx["rain_in_hr"],
                wx["snow_in_hr"],
                load_weight_lbs,
            )
            precip_boost = min(0.2, wx["snow_in_hr"] * 0.06 + wx["rain_in_hr"] * 0.15)
            wind_boost = min(0.15, max(0.0, wx["wind_mph"] - 15.0) * 0.004)
            base_intensity = {
                RiskLevel.LOW: 0.14,
                RiskLevel.MODERATE: 0.36,
                RiskLevel.HIGH: 0.62,
                RiskLevel.SEVERE: 0.86,
                RiskLevel.NO_TRAVEL: 1.0,
            }[risk.level]
            intensity = round(min(1.0, base_intensity + precip_boost + wind_boost), 3)
            frame_points.append(
                [
                    round(pt[0], 4),
                    round(pt[1], 4),
                    intensity,
                    int(risk.level),
                    round(wx["wind_mph"], 1),
                    round(wx["snow_in_hr"], 2),
                    round(wx["rain_in_hr"], 2),
                ]
            )
        frames.append(
            {
                "hour_offset": hour_offset,
                "timestamp_utc": frame_dt.isoformat(),
                "points": frame_points,
            }
        )
    return frames
