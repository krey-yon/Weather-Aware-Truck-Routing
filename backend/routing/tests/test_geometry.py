from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from routing.domain.geometry import (
    build_corridor_grid,
    build_route_segments,
    cumulative_distances_miles,
    haversine_miles,
    sample_route_checkpoints,
)


def test_haversine_trenton_to_buffalo_reasonable() -> None:
    dist = haversine_miles(40.2171, -74.7429, 42.8864, -78.8784)
    assert 260.0 < dist < 310.0


def test_sample_route_checkpoints_intervals() -> None:
    coords = [
        [-74.7429, 40.2171],
        [-76.0, 41.2],
        [-77.5, 42.1],
        [-78.8784, 42.8864],
    ]
    dep = datetime(2026, 12, 8, 11, 0, tzinfo=UTC)
    cps_50 = sample_route_checkpoints(coords, 21600, 50, dep, "Trenton, NJ", "Buffalo, NY", reported_distance_miles=300.0)
    cps_25 = sample_route_checkpoints(coords, 21600, 25, dep, "Trenton, NJ", "Buffalo, NY", reported_distance_miles=300.0)
    cps_10 = sample_route_checkpoints(coords, 21600, 10, dep, "Trenton, NJ", "Buffalo, NY", reported_distance_miles=300.0)

    assert len(cps_10) > len(cps_25) > len(cps_50)
    assert cps_25[0]["distance_miles"] == 0.0
    assert cps_25[-1]["distance_miles"] == 300.0
    assert cps_25[0]["label"] == "Trenton, NJ (Start)"
    assert cps_25[-1]["label"] == "Buffalo, NY (Destination)"
    # ETAs strictly increase
    elapsed = [cp["elapsed_seconds"] for cp in cps_25]
    assert elapsed == sorted(elapsed)
    assert elapsed[0] == 0
    assert elapsed[-1] == 21600


def test_build_route_segments_matches_checkpoints() -> None:
    coords = [[-74.74, 40.21], [-76.0, 41.2], [-78.87, 42.88]]
    cum = cumulative_distances_miles(coords)
    total = round(cum[-1], 1)
    cps = [
        {"index": 1, "distance_miles": 0.0, "risk_level": "low", "risk_score": 0, "risk_color": "#7DD3FC"},
        {"index": 2, "distance_miles": total, "risk_level": "severe", "risk_score": 3, "risk_color": "#C93B3B"},
    ]
    fc = build_route_segments(coords, cps)
    assert fc["type"] == "FeatureCollection"
    assert len(fc["features"]) == 2
    assert fc["features"][0]["properties"]["risk_level"] == "low"
    assert fc["features"][1]["properties"]["risk_level"] == "severe"


def test_build_corridor_grid_capped() -> None:
    geoms = [
        [[-74.74, 40.21], [-76.0, 41.2], [-78.87, 42.88]],
        [[-74.74, 40.21], [-75.5, 42.0], [-78.87, 42.88]],
    ]
    grid = build_corridor_grid(geoms, max_points=40)
    assert 12 <= len(grid) <= 40


def test_zero_length_route_rejected() -> None:
    dep = datetime(2026, 12, 8, 11, 0, tzinfo=UTC)
    with pytest.raises(ValueError, match="zero length"):
        sample_route_checkpoints([[-74.74, 40.21], [-74.74, 40.21]], 0, 25, dep)


def test_per_segment_step_timings_non_linear_eta() -> None:
    coords = [[-74.7429, 40.2171], [-76.0, 41.2], [-78.8784, 42.8864]]
    dep = datetime(2026, 12, 8, 11, 0, tzinfo=UTC)
    # Slow first 50 mi (3600s), fast next 50 mi (1800s) -> total 5400s
    step_timings = [(0.0, 0.0), (50.0, 3600.0), (100.0, 5400.0)]
    cps = sample_route_checkpoints(
        coords,
        total_duration_seconds=5400,
        interval_miles=50,
        departure_dt=dep,
        reported_distance_miles=100.0,
        step_timings=step_timings,
    )
    assert len(cps) == 3
    assert cps[1]["elapsed_seconds"] == 3600
    assert cps[2]["elapsed_seconds"] == 5400


def test_dst_fallback_night_keeps_monotonic_utc_etas() -> None:
    # Nov 1, 2026 00:30 EDT (04:30 UTC) crosses fall-back 02:00 -> 01:00 EST
    dep_et = datetime(2026, 11, 1, 0, 30, tzinfo=ZoneInfo("America/New_York"))
    dep_utc = dep_et.astimezone(UTC)
    coords = [[-74.7429, 40.2171], [-76.5, 41.5], [-78.8784, 42.8864]]
    cps = sample_route_checkpoints(
        coords, total_duration_seconds=10800, interval_miles=50, departure_dt=dep_utc, reported_distance_miles=200.0
    )
    etas = [datetime.fromisoformat(cp["eta_utc"]) for cp in cps]
    assert etas == sorted(etas)
    assert etas[-1] - etas[0] == timedelta(seconds=10800)


def test_duplicate_interior_checkpoint_labels_get_mileposts() -> None:
    coords = [[-74.7429, 40.2171], [-76.0, 41.2], [-78.8784, 42.8864]]
    dep = datetime(2026, 12, 8, 11, 0, tzinfo=UTC)
    markers = [(50.0, "I-81 / Pottsville"), (75.0, "I-81 / Pottsville")]
    cps = sample_route_checkpoints(
        coords,
        total_duration_seconds=7200,
        interval_miles=25,
        departure_dt=dep,
        step_markers=markers,
        reported_distance_miles=100.0,
    )
    labels = [cp["label"] for cp in cps]
    assert len(labels) == len(set(labels))
    assert any("I-81 / Pottsville (MP " in lbl for lbl in labels)


def test_sample_route_checkpoints_preserves_exact_mile_markers() -> None:
    coords = [[-74.7429, 40.2171], [-75.5, 40.7]]
    dep = datetime(2026, 12, 8, 11, 0, tzinfo=UTC)

    cps_51 = sample_route_checkpoints(
        coords,
        total_duration_seconds=3600,
        interval_miles=25,
        departure_dt=dep,
        reported_distance_miles=51.0,
    )
    assert [cp["distance_miles"] for cp in cps_51] == [0.0, 25.0, 50.0, 51.0]

    cps_50 = sample_route_checkpoints(
        coords,
        total_duration_seconds=3600,
        interval_miles=25,
        departure_dt=dep,
        reported_distance_miles=50.0,
    )
    assert [cp["distance_miles"] for cp in cps_50] == [0.0, 25.0, 50.0]
