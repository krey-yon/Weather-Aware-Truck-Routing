from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

from routing import api, domain
from routing.domain.analysis import analyze_live_routes


def test_domain_layer_has_no_http_or_drf_dependencies() -> None:
    domain_dir = Path(__file__).resolve().parent.parent / "domain"
    py_files = [p for p in domain_dir.glob("*.py") if p.name != "__init__.py"]
    assert py_files

    forbidden = ("rest_framework", "django.http")
    for py_file in py_files:
        src = py_file.read_text(encoding="utf-8")
        for token in forbidden:
            assert token not in src, f"{py_file.name} must not depend on {token}"


def test_package_contracts_expose_explicit_exports() -> None:
    assert hasattr(api, "__all__") and len(api.__all__) > 0
    assert hasattr(domain, "__all__") and len(domain.__all__) > 0
    for name in api.__all__:
        assert hasattr(api, name)
    for name in domain.__all__:
        assert hasattr(domain, name)


def test_analyze_live_routes_supports_injected_providers() -> None:
    fake_coords = [
        [-74.7429, 40.2171],
        [-75.2, 40.6],
        [-75.6624, 41.409],
    ]

    def fake_route_fetcher(_origin: dict, _destination: dict) -> list[dict]:
        return [
            {
                "id": "r1",
                "distance_miles": 100.0,
                "duration_seconds": 7200.0,
                "coords": fake_coords,
                "step_markers": [],
                "step_timings": [],
            }
        ]

    def fake_weather_fetcher(points: list[list[float]], departure: datetime) -> list[dict]:
        t0 = departure.replace(minute=0, second=0, microsecond=0)
        return [
            {
                "lat": pt[1],
                "lng": pt[0],
                "hours": [
                    {
                        "time_utc": t0,
                        "missing": False,
                        "wind_mph": 10.0,
                        "wind_dir": "W",
                        "rain_in_hr": 0.0,
                        "snow_in_hr": 0.0,
                        "temp_f": 45.0,
                    }
                ],
            }
            for pt in points
        ]

    result = analyze_live_routes(
        origin={"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
        destination={"name": "Scranton, PA", "lng": -75.6624, "lat": 41.409},
        departure_utc=datetime(2026, 12, 8, 11, 0, tzinfo=UTC),
        load_weight_lbs=40000,
        interval_miles=50,
        route_fetcher=fake_route_fetcher,
        weather_fetcher=fake_weather_fetcher,
    )
    assert result["mode"] == "live"
    assert result["routes_returned"] == 1
    assert len(result["routes"]) == 1
    assert result["routes"][0]["summary"]["max_risk_level"] == "low"
