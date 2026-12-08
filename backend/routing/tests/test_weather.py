from datetime import UTC, datetime

import httpx
import pytest
import respx
from django.core.cache import cache

from routing.services.upstream import UpstreamRateLimitError
from routing.services.weather import (
    build_heatmap_frames,
    corridor_grid_budget,
    degrees_to_compass,
    fetch_batched_weather,
    match_weather_at_eta,
    select_weather_sites,
)


@pytest.fixture(autouse=True)
def clear_cache() -> None:
    cache.clear()


def test_degrees_to_compass() -> None:
    assert degrees_to_compass(0) == "N"
    assert degrees_to_compass(270) == "W"
    assert degrees_to_compass(315) == "NW"
    assert degrees_to_compass(None) == "VAR"


@respx.mock
def test_fetch_batched_weather_and_unit_conversion() -> None:
    dep = datetime(2026, 12, 8, 11, 0, tzinfo=UTC)
    times = [
        "2026-12-08T11:00",
        "2026-12-08T12:00",
    ]
    mock_payload = [
        {
            "latitude": 40.22,
            "longitude": -74.74,
            "hourly_units": {
                "wind_speed_10m": "km/h",
                "rain": "mm",
                "snowfall": "cm",
            },
            "hourly": {
                "time": times,
                "wind_speed_10m": [64.37, 80.47],  # ~40 mph, ~50 mph
                "wind_direction_10m": [270, 290],
                "rain": [2.54, 0.0],  # 0.10 in/hr
                "snowfall": [2.54, 5.08],  # 1.0 in/hr, 2.0 in/hr
                "temperature_2m": [32.0, 28.0],
            },
        },
        {
            "latitude": 42.88,
            "longitude": -78.88,
            "hourly_units": {
                "wind_speed_10m": "mp/h",
                "rain": "inch",
                "snowfall": "inch",
            },
            "hourly": {
                "time": times,
                "wind_speed_10m": [18.0, 22.0],
                "wind_direction_10m": [315, 315],
                "rain": [0.0, 0.0],
                "snowfall": [0.2, 0.4],
                "temperature_2m": [26.0, 25.0],
            },
        },
    ]

    route = respx.get("https://api.open-meteo.com/v1/forecast").mock(
        return_value=httpx.Response(200, json=mock_payload)
    )

    series = fetch_batched_weather([[-74.74, 40.22], [-78.88, 42.88]], dep)
    assert route.called
    assert len(series) == 2

    wx0 = match_weather_at_eta(series[0], dep)
    assert abs(wx0["wind_mph"] - 40.0) < 0.2
    assert abs(wx0["rain_in_hr"] - 0.1) < 0.02
    assert abs(wx0["snow_in_hr"] - 1.0) < 0.02
    assert wx0["wind_dir"] == "W"

    frames = build_heatmap_frames([[-74.74, 40.22], [-78.88, 42.88]], series, dep, 42000)
    assert len(frames) == 49
    assert frames[0]["hour_offset"] == 0
    assert frames[-1]["hour_offset"] == 48
    # At 40 mph + 42,000 lb -> load override elevates to Severe (score 3)
    assert frames[0]["points"][0][3] == 3


@respx.mock
def test_deduplicates_identical_coordinates_and_flags_missing_horizon() -> None:
    dep = datetime(2026, 12, 8, 11, 0, tzinfo=UTC)
    route = respx.get("https://api.open-meteo.com/v1/forecast").mock(
        return_value=httpx.Response(
            200,
            json=[
                {
                    "latitude": 40.22,
                    "longitude": -74.74,
                    "hourly_units": {"wind_speed_10m": "mp/h", "rain": "inch", "snowfall": "inch"},
                    "hourly": {
                        "time": ["2026-12-08T11:00"],
                        "wind_speed_10m": [20.0],
                        "wind_direction_10m": [270],
                        "rain": [0.0],
                        "snowfall": [0.0],
                        "temperature_2m": [32.0],
                    },
                }
            ],
        )
    )

    # Pass duplicate coordinates -> only 1 coordinate requested upstream
    series = fetch_batched_weather([[-74.7401, 40.2201], [-74.7402, 40.2202]], dep)
    assert len(series) == 2
    assert len(route.calls) == 1
    assert "," not in route.calls[0].request.url.params["latitude"]

    # Query 5 hours outside horizon -> marked missing (Unknown, not Low, and no stale temp leak)
    wx_far = match_weather_at_eta(series[0], datetime(2026, 12, 8, 16, 0, tzinfo=UTC))
    assert wx_far["missing"] is True
    assert wx_far["wind_mph"] is None
    assert wx_far["temp_f"] is None


def test_select_weather_sites_caps_a_long_route() -> None:
    sites = select_weather_sites(400, limit=80)
    assert sites[0] == 0
    assert sites[-1] == 399
    assert len(sites) <= 80
    assert sites == sorted(set(sites))


@respx.mock
def test_open_meteo_429_retries_then_raises_rate_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("routing.services.upstream.time.sleep", lambda _seconds: None)
    dep = datetime(2026, 12, 8, 11, 0, tzinfo=UTC)
    route = respx.get("https://api.open-meteo.com/v1/forecast").mock(
        return_value=httpx.Response(429, json={"error": True, "reason": "Minutely limit"})
    )

    with pytest.raises(UpstreamRateLimitError):
        fetch_batched_weather([[-74.74, 40.22]], dep)
    assert len(route.calls) == 3


def test_corridor_grid_budget_stays_inside_the_current_request() -> None:
    assert corridor_grid_budget(0) == 40
    assert corridor_grid_budget(10) == 40
    assert corridor_grid_budget(70) == 10
    assert corridor_grid_budget(80) == 0
    assert corridor_grid_budget(150) == 10


def _hour(lat: float, lng: float) -> dict:
    return {
        "latitude": lat,
        "longitude": lng,
        "hourly_units": {"wind_speed_10m": "mp/h", "rain": "inch", "snowfall": "inch"},
        "hourly": {
            "time": ["2026-12-08T11:00"],
            "wind_speed_10m": [20.0],
            "wind_direction_10m": [270],
            "rain": [0.0],
            "snowfall": [0.0],
            "temperature_2m": [32.0],
        },
    }


@respx.mock
def test_reuses_cached_coordinates_and_requests_only_new_points() -> None:
    dep = datetime(2026, 12, 8, 11, 0, tzinfo=UTC)

    def respond(request: httpx.Request) -> httpx.Response:
        lats = request.url.params["latitude"].split(",")
        lngs = request.url.params["longitude"].split(",")
        entries = [_hour(float(lat), float(lng)) for lat, lng in zip(lats, lngs, strict=True)]
        body = entries[0] if len(entries) == 1 else entries
        return httpx.Response(200, json=body)

    route = respx.get("https://api.open-meteo.com/v1/forecast").mock(side_effect=respond)
    fetch_batched_weather([[-74.74, 40.22], [-78.88, 42.88]], dep)
    fetch_batched_weather([[-74.74, 40.22], [-75.16, 39.95]], dep)

    assert len(route.calls) == 2
    second_lats = route.calls[1].request.url.params["latitude"]
    assert "40.22" not in second_lats
    assert "39.95" in second_lats


@respx.mock
def test_open_meteo_400_returns_concise_error_without_query_url() -> None:
    from routing.services.weather import WeatherError

    dep = datetime(2026, 1, 8, 11, 0, tzinfo=UTC)
    respx.get("https://api.open-meteo.com/v1/forecast").mock(
        return_value=httpx.Response(400, json={"error": True, "reason": "out of bounds"})
    )

    with pytest.raises(WeatherError) as exc_info:
        fetch_batched_weather([[-74.74, 40.22], [-75.16, 39.95]], dep)

    msg = str(exc_info.value)
    assert "api.open-meteo.com" not in msg
    assert "latitude=" not in msg
    assert "departure window" in msg.lower()


@respx.mock
def test_scores_unrounded_weather_and_rounds_only_for_display() -> None:
    from routing.domain.analysis import analyze_live_routes

    dep = datetime(2026, 12, 8, 11, 0, tzinfo=UTC)

    def respond(request: httpx.Request) -> httpx.Response:
        lats = request.url.params["latitude"].split(",")
        lngs = request.url.params["longitude"].split(",")
        entries = []
        for idx, (lat, lng) in enumerate(zip(lats, lngs, strict=True)):
            if idx == 0:
                entries.append(
                    {
                        "latitude": float(lat),
                        "longitude": float(lng),
                        "hourly_units": {"wind_speed_10m": "mp/h", "rain": "inch", "snowfall": "inch"},
                        "hourly": {
                            "time": ["2026-12-08T11:00"],
                            "wind_speed_10m": [54.96],  # displays 55.0, scores < 55 (Severe for 10k lb)
                            "wind_direction_10m": [270],
                            "rain": [0.0],
                            "snowfall": [0.0],
                            "temperature_2m": [32.0],
                        },
                    }
                )
            elif idx == 1:
                entries.append(
                    {
                        "latitude": float(lat),
                        "longitude": float(lng),
                        "hourly_units": {"wind_speed_10m": "mp/h", "rain": "inch", "snowfall": "inch"},
                        "hourly": {
                            "time": ["2026-12-08T12:00"],
                            "wind_speed_10m": [10.0],
                            "wind_direction_10m": [270],
                            "rain": [1.004],  # displays 1.00, scores > 1.00 (No Travel)
                            "snowfall": [0.0],
                            "temperature_2m": [40.0],
                        },
                    }
                )
            else:
                entries.append(_hour(float(lat), float(lng)))
        return httpx.Response(200, json=entries)

    respx.get("https://api.open-meteo.com/v1/forecast").mock(side_effect=respond)

    def fake_routes(_origin: dict, _dest: dict) -> list[dict]:
        return [
            {
                "id": "r1",
                "distance_miles": 50.0,
                "duration_seconds": 3600,
                "coords": [[-74.7429, 40.2171], [-78.8784, 42.8864]],
            }
        ]

    result = analyze_live_routes(
        origin={"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
        destination={"name": "Buffalo, NY", "lng": -78.8784, "lat": 42.8864},
        departure_utc=dep,
        load_weight_lbs=10000,
        interval_miles=50,
        route_fetcher=fake_routes,
    )
    cps = result["routes"][0]["checkpoints"]
    assert cps[0]["wind_mph"] == 55.0
    assert cps[0]["risk_level"] == "severe"
    assert cps[1]["rain_in_hr"] == 1.0
    assert cps[1]["risk_level"] == "no_travel"


@respx.mock
def test_marks_borrowed_forecasts_as_estimates_when_points_exceed_site_cap() -> None:
    dep = datetime(2026, 12, 8, 11, 0, tzinfo=UTC)

    def respond(request: httpx.Request) -> httpx.Response:
        lats = request.url.params["latitude"].split(",")
        lngs = request.url.params["longitude"].split(",")
        entries = [_hour(float(lat), float(lng)) for lat, lng in zip(lats, lngs, strict=True)]
        return httpx.Response(200, json=entries)

    respx.get("https://api.open-meteo.com/v1/forecast").mock(side_effect=respond)
    points = [[-75.0 - idx * 0.01, 40.0 + idx * 0.01] for idx in range(82)]
    series = fetch_batched_weather(points, dep)
    assert len(series) == 82
    assert series[0]["is_estimate"] is False
    assert series[-1]["is_estimate"] is False
    assert any(item["is_estimate"] is True for item in series)
