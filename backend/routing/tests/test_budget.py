from datetime import UTC, datetime

import httpx
import pytest
import respx
from django.core.cache import cache

from routing.services.budget import (
    admit,
    claim_single_flight,
    mark_weather_day_stop,
    release_single_flight,
    wait_single_flight,
    weather_bucket_keys,
)
from routing.services.directions import fetch_three_routes
from routing.services.upstream import UpstreamRateLimitError
from routing.services.weather import fetch_batched_weather


@pytest.fixture(autouse=True)
def clear_cache() -> None:
    cache.clear()


def test_weather_release_returns_the_reserved_locations() -> None:
    lease = admit("open-meteo", 10)
    assert lease.granted == 10
    assert lease.reason == "ok"
    assert cache.get(weather_bucket_keys()["day"]) == 10
    lease.release_unspent()
    assert cache.get(weather_bucket_keys()["day"]) == 0


def test_weather_partial_grant_stops_at_the_smallest_bucket() -> None:
    keys = weather_bucket_keys()
    cache.set(keys["minute"], 478, timeout=120)
    lease = admit("open-meteo", 10)
    assert lease.granted == 2
    assert lease.reason == "partial"
    lease.spend(2)
    assert cache.get(keys["minute"]) == 480
    assert cache.get(keys["day"]) == 2


def test_weather_day_stop_denies_before_any_counter_moves() -> None:
    mark_weather_day_stop()
    lease = admit("open-meteo", 4)
    assert lease.granted == 0
    assert lease.reason == "day"
    assert cache.get(weather_bucket_keys()["day"]) is None


def test_osrm_keeps_calls_one_gap_apart() -> None:
    first = admit("osrm", 1)
    assert first.granted == 1
    first.spend()
    denied = admit("osrm", 1, wait=False)
    assert denied.granted == 0
    assert denied.reason == "pace"


def test_unused_osrm_lease_frees_the_slot() -> None:
    lease = admit("osrm", 1)
    lease.release_unspent()
    follow = admit("osrm", 1, wait=False)
    assert follow.granted == 1


def test_photon_allows_two_searches_in_the_same_second() -> None:
    assert admit("photon", 1).granted == 1
    assert admit("photon", 1).granted == 1
    denied = admit("photon", 1)
    assert denied.granted == 0
    assert denied.reason == "pace"


def test_wait_single_flight_returns_when_the_owner_finishes(monkeypatch: pytest.MonkeyPatch) -> None:
    claim_single_flight("open-meteo", "same-trip")

    def _release(_seconds: float) -> None:
        release_single_flight("open-meteo", "same-trip")

    monkeypatch.setattr("routing.services.budget.time.sleep", _release)
    wait_single_flight("open-meteo", "same-trip", seconds=2)
    assert cache.get("inflight:open-meteo:same-trip") is None


@respx.mock
def test_day_stop_does_not_call_open_meteo() -> None:
    mark_weather_day_stop()
    route = respx.get("https://api.open-meteo.com/v1/forecast").mock(
        return_value=httpx.Response(200, json=[])
    )
    with pytest.raises(UpstreamRateLimitError) as exc_info:
        fetch_batched_weather([[-74.74, 40.22]], datetime(2026, 12, 8, 11, tzinfo=UTC))
    assert exc_info.value.reason == "day"
    assert route.call_count == 0


@respx.mock
def test_short_weather_budget_thins_the_batch() -> None:
    keys = weather_bucket_keys()
    cache.set(keys["day"], 7_998, timeout=1000)

    def respond(request: httpx.Request) -> httpx.Response:
        lats = request.url.params["latitude"].split(",")
        lngs = request.url.params["longitude"].split(",")
        entries = [
            {
                "latitude": float(lat),
                "longitude": float(lng),
                "hourly_units": {"wind_speed_10m": "mp/h", "rain": "inch", "snowfall": "inch"},
                "hourly": {
                    "time": ["2026-12-08T11:00"],
                    "wind_speed_10m": [12.0],
                    "wind_direction_10m": [270],
                    "rain": [0.0],
                    "snowfall": [0.0],
                    "temperature_2m": [40.0],
                },
            }
            for lat, lng in zip(lats, lngs, strict=True)
        ]
        body = entries[0] if len(entries) == 1 else entries
        return httpx.Response(200, json=body)

    route = respx.get("https://api.open-meteo.com/v1/forecast").mock(side_effect=respond)
    series = fetch_batched_weather(
        [[-74.74, 40.22], [-75.16, 39.95], [-75.5, 40.4], [-76.0, 41.2]],
        datetime(2026, 12, 8, 11, tzinfo=UTC),
    )
    assert len(series) == 4
    assert route.call_count == 1
    assert route.calls[0].request.url.params["latitude"].count(",") == 1
    assert cache.get(keys["day"]) == 8_000


@respx.mock
def test_via_probes_stop_when_the_osrm_token_is_spent() -> None:
    route = respx.get(url__startswith="https://router.project-osrm.org/route/v1/driving/").mock(
        return_value=httpx.Response(
            200,
            json={
                "code": "Ok",
                "routes": [
                    {
                        "distance": 160934.0,
                        "duration": 7200.0,
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [[-74.74, 40.22], [-76.0, 41.0], [-78.88, 42.88]],
                        },
                        "legs": [{"steps": []}],
                    }
                ],
            },
        )
    )
    routes = fetch_three_routes(
        {"lng": -74.74, "lat": 40.22},
        {"lng": -78.88, "lat": 42.88},
    )
    assert route.call_count == 1
    assert len(routes) == 1
