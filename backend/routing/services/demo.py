from __future__ import annotations

import math
from datetime import UTC, datetime, timedelta
from typing import Any

from routing.domain.geometry import (
    build_corridor_grid,
    build_route_segments,
    extract_corridor_highways,
    haversine_miles,
    sample_route_checkpoints,
)
from routing.domain.risk import (
    RiskLevel,
    evaluate_checkpoint_risk,
    rank_routes,
    summarize_route_risk,
)
from routing.services.directions import NoRouteError

# Three realistic NJ/PA/NY freight corridors between Trenton, NJ and Buffalo, NY
# Route A (central I-80 -> I-380 -> I-81 -> I-86 -> US-219): Balanced / Recommended
DEMO_ROUTE_A_COORDS: list[list[float]] = [
    [-74.7429, 40.2171],  # Trenton, NJ
    [-74.8800, 40.4200],  # Flemington area
    [-75.0200, 40.6600],  # Phillipsburg / I-78
    [-75.2050, 40.9200],  # Stroudsburg / I-80
    [-75.4200, 41.1500],  # Pocono Summit / I-380
    [-75.6624, 41.4090],  # Scranton, PA
    [-75.7800, 41.7200],  # New Milford / I-81
    [-75.9180, 42.0987],  # Binghamton, NY
    [-76.2700, 42.1050],  # Owego / I-86
    [-76.8077, 42.0898],  # Elmira / I-86
    [-77.0544, 42.1429],  # Corning / I-86
    [-77.6610, 42.3275],  # Hornell / I-86
    [-78.2739, 42.2267],  # Cuba / I-86
    [-78.6680, 42.4520],  # Springville / US-219
    [-78.7950, 42.6850],  # Orchard Park / US-219
    [-78.8784, 42.8864],  # Buffalo, NY
]

# Route B (southern/western PA corridor via Allentown -> Williamsport -> Bradford): Lower weather, longer drive
DEMO_ROUTE_B_COORDS: list[list[float]] = [
    [-74.7429, 40.2171],  # Trenton, NJ
    [-75.1500, 40.2800],  # Doylestown, PA
    [-75.4902, 40.6084],  # Allentown / I-78
    [-76.1955, 40.6856],  # Pottsville / I-81
    [-76.8844, 40.9100],  # Sunbury / US-15
    [-77.0011, 41.2412],  # Williamsport / US-15
    [-77.4500, 41.4200],  # Lock Haven / PA-120
    [-78.1500, 41.6800],  # Emporium / PA-120
    [-78.6450, 41.9560],  # Bradford / US-219
    [-78.7160, 42.2600],  # Salamanca / US-219
    [-78.7850, 42.5800],  # Ellicottville / US-219
    [-78.8784, 42.8864],  # Buffalo, NY
]

# Route C (eastern I-87/NYS Thruway/I-90 snowband corridor): Fastest dry time, hits heavy snow & crosswinds
DEMO_ROUTE_C_COORDS: list[list[float]] = [
    [-74.7429, 40.2171],  # Trenton, NJ
    [-74.4518, 40.4862],  # New Brunswick / I-95
    [-74.1724, 40.7357],  # Newark / I-95
    [-74.0850, 41.0800],  # Suffern / I-87
    [-74.0104, 41.5034],  # Newburgh / I-87
    [-73.9974, 41.9270],  # Kingston / I-87
    [-73.7562, 42.6526],  # Albany / I-87 -> I-90
    [-74.3718, 42.9387],  # Amsterdam / I-90
    [-75.2327, 43.1009],  # Utica / I-90
    [-76.1474, 43.0481],  # Syracuse / I-90
    [-77.1500, 43.0200],  # Waterloo / I-90
    [-77.6109, 43.0800],  # Rochester / I-90
    [-78.1830, 43.0000],  # Batavia / I-90
    [-78.8784, 42.8864],  # Buffalo, NY
]

DEMO_CORRIDORS: list[dict[str, Any]] = [
    {
        "id": "demo-r1",
        "coords": DEMO_ROUTE_A_COORDS,
        "distance_miles": 374.0,
        "duration_seconds": 6 * 3600 + 52 * 60,  # 6h 52m
        "step_markers": [
            (28.0, "I-78 / MP 28"),
            (58.0, "I-80 / Stroudsburg"),
            (88.0, "Scranton, PA"),
            (116.0, "I-81 / MP 194"),
            (142.0, "Binghamton, NY"),
            (185.0, "Elmira / I-86"),
            (240.0, "I-86 / Hornell"),
            (310.0, "Cuba / I-86"),
            (348.0, "US-219 / Springville"),
        ],
    },
    {
        "id": "demo-r2",
        "coords": DEMO_ROUTE_B_COORDS,
        "distance_miles": 392.0,
        "duration_seconds": 7 * 3600 + 10 * 60,  # 7h 10m
        "step_markers": [
            (35.0, "US-202 / Doylestown"),
            (72.0, "I-78 / Allentown"),
            (120.0, "I-81 / Pottsville"),
            (168.0, "US-15 / Williamsport"),
            (225.0, "PA-120 / Emporium"),
            (292.0, "US-219 / Bradford"),
            (338.0, "US-219 / Salamanca"),
        ],
    },
    {
        "id": "demo-r3",
        "coords": DEMO_ROUTE_C_COORDS,
        "distance_miles": 412.0,
        "duration_seconds": 6 * 3600 + 32 * 60,  # 6h 32m (fastest interstate)
        "step_markers": [
            (48.0, "I-95 / Newark"),
            (98.0, "I-87 / Newburgh"),
            (150.0, "I-87 / Albany"),
            (228.0, "I-90 / Utica"),
            (278.0, "I-90 / Syracuse"),
            (345.0, "I-90 / Rochester"),
            (385.0, "I-90 / Batavia"),
        ],
    },
]


def _synthetic_storm_weather(lng: float, lat: float, hours_ahead: float) -> dict[str, Any]:
    """
    Deterministic winter storm field over NY/PA (2026-12-08 lake-effect + Hudson/Mohawk system).
    Produces realistic snowbands, crosswinds, and temporal storm evolution across 0..48h.
    """
    # Band 1: Mohawk Valley / I-90 heavy snow & gusty crosswinds (peaks around +3h..+10h)
    band1_lng = -75.65 - 0.14 * min(18.0, max(0.0, hours_ahead))
    band1_lat = 43.02
    d1 = haversine_miles(lat, lng, band1_lat, band1_lng)

    # Band 2: Lake Erie / Batavia-Buffalo shore snow squall (strengthens +5h..+18h)
    band2_lng = -78.30 + 0.04 * math.sin(hours_ahead * 0.25)
    band2_lat = 42.94
    d2 = haversine_miles(lat, lng, band2_lat, band2_lng)

    # Band 3: Northern PA / Catskills secondary trough
    band3_lng = -75.95
    band3_lat = 41.90 + 0.03 * math.cos(hours_ahead * 0.2)
    d3 = haversine_miles(lat, lng, band3_lat, band3_lng)

    # Band 4: Western Alleghenies light snow pocket (hits R2 slightly near Salamanca)
    d4 = haversine_miles(lat, lng, -78.65, 42.15)

    time_wave = 0.78 + 0.22 * math.sin((hours_ahead + 2.0) * math.pi / 14.0)
    fade = max(0.32, 1.0 - max(0.0, hours_ahead - 20.0) / 38.0)

    snow = 0.0
    # Mohawk Valley / Syracuse -> Rochester heavy snowband on R3 (I-90)
    snow += 2.35 * math.exp(-(d1 ** 2) / (2.0 * 44.0 ** 2)) * time_wave * fade
    # Lake Erie / Batavia-Buffalo snow squall hitting R3 approach
    snow += 2.10 * math.exp(-(d2 ** 2) / (2.0 * 24.0 ** 2)) * (0.78 + 0.22 * math.sin(hours_ahead * 0.3)) * fade
    # Northern PA / Catskills moderate-to-high snow along R1 (Scranton / Binghamton)
    snow += 0.90 * math.exp(-(d3 ** 2) / (2.0 * 38.0 ** 2)) * time_wave * fade
    # Western Alleghenies pocket hitting R2 slightly near Bradford/Salamanca (produces ~25 severe mi on R2)
    snow += 2.20 * math.exp(-(d4 ** 2) / (2.0 * 22.0 ** 2)) * fade

    # Wind field: R1 stays <= 28 mph (no severe override), R2/R3 get wind-load pressure
    wind = 11.0 + max(0.0, (lat - 40.0) * 1.4)
    wind += 24.0 * math.exp(-(d1 ** 2) / (2.0 * 46.0 ** 2)) * time_wave * fade
    wind += 22.0 * math.exp(-(d2 ** 2) / (2.0 * 28.0 ** 2)) * fade
    wind += 9.0 * math.exp(-(d3 ** 2) / (2.0 * 36.0 ** 2)) * fade
    wind += 28.0 * math.exp(-(d4 ** 2) / (2.0 * 22.0 ** 2)) * fade

    # Light rain on southern NJ/PA boundary when warmer
    rain = 0.0
    if lat < 40.95:
        d_south = haversine_miles(lat, lng, -75.0, 40.5)
        rain = 0.14 * math.exp(-(d_south ** 2) / (2.0 * 35.0 ** 2)) * fade

    wind_dir = "WNW" if lng < -76.5 else "NW" if lat < 42.0 else "W"
    return {
        "wind_mph": wind,
        "wind_dir": wind_dir,
        "rain_in_hr": rain,
        "snow_in_hr": snow,
        "temp_f": round(34.0 - (lat - 40.0) * 4.2 - snow * 1.5, 1),
    }


def _round_demo_weather_for_display(wx: dict[str, Any]) -> dict[str, Any]:
    return {
        "wind_mph": round(float(wx["wind_mph"]), 1),
        "wind_dir": wx["wind_dir"],
        "rain_in_hr": round(float(wx["rain_in_hr"]), 2),
        "snow_in_hr": round(float(wx["snow_in_hr"]), 2),
        "temp_f": wx["temp_f"],
    }


def _shift_coords(
    coords: list[list[float]],
    orig_from: list[float],
    dest_from: list[float],
    orig_to: list[float],
    dest_to: list[float],
) -> list[list[float]]:
    if (
        abs(orig_from[0] - orig_to[0]) < 0.08
        and abs(orig_from[1] - orig_to[1]) < 0.08
        and abs(dest_from[0] - dest_to[0]) < 0.08
        and abs(dest_from[1] - dest_to[1]) < 0.08
    ):
        return coords

    # Affine interpolation if user swapped Trenton/Buffalo or entered custom demo cities
    n = len(coords) - 1
    shifted: list[list[float]] = []
    for i, pt in enumerate(coords):
        t = i / n if n > 0 else 0.0
        base_lng = orig_from[0] + t * (dest_from[0] - orig_from[0])
        base_lat = orig_from[1] + t * (dest_from[1] - orig_from[1])
        dev_lng = pt[0] - base_lng
        dev_lat = pt[1] - base_lat
        new_lng = orig_to[0] + t * (dest_to[0] - orig_to[0]) + dev_lng
        new_lat = orig_to[1] + t * (dest_to[1] - orig_to[1]) + dev_lat
        shifted.append([round(new_lng, 5), round(new_lat, 5)])
    return shifted


def analyze_demo_routes(
    origin: dict[str, Any],
    destination: dict[str, Any],
    departure_utc: datetime,
    load_weight_lbs: float,
    interval_miles: int,
) -> dict[str, Any]:
    dep_utc = departure_utc.astimezone(UTC)
    default_orig = DEMO_ROUTE_A_COORDS[0]
    default_dest = DEMO_ROUTE_A_COORDS[-1]
    target_orig = [float(origin["lng"]), float(origin["lat"])]
    target_dest = [float(destination["lng"]), float(destination["lat"])]

    def _in_north_america(pt: list[float]) -> bool:
        return -168.0 <= pt[0] <= -50.0 and 15.0 <= pt[1] <= 72.0

    direct_miles = haversine_miles(target_orig[1], target_orig[0], target_dest[1], target_dest[0])
    if not _in_north_america(target_orig) or not _in_north_america(target_dest) or direct_miles > 3500.0:
        raise NoRouteError(
            "No drivable North American highway route exists between these locations."
        )

    is_default_corridor = (
        haversine_miles(target_orig[1], target_orig[0], default_orig[1], default_orig[0]) < 20.0
        and haversine_miles(target_dest[1], target_dest[0], default_dest[1], default_dest[0]) < 20.0
    )

    analyzed_routes: list[dict[str, Any]] = []
    all_geoms: list[list[list[float]]] = []

    for idx, corridor in enumerate(DEMO_CORRIDORS):
        coords = _shift_coords(corridor["coords"], default_orig, default_dest, target_orig, target_dest)
        all_geoms.append(coords)

        if is_default_corridor:
            dist_miles = corridor["distance_miles"]
            dur_seconds = corridor["duration_seconds"]
            markers = corridor["step_markers"]
        else:
            straight = max(40.0, haversine_miles(target_orig[1], target_orig[0], target_dest[1], target_dest[0]))
            factor = [1.22, 1.29, 1.18][idx]
            dist_miles = round(straight * factor, 1)
            speed_mph = [54.5, 53.0, 58.0][idx]
            dur_seconds = round((dist_miles / speed_mph) * 3600)
            markers = None

        checkpoints = sample_route_checkpoints(
            coords=coords,
            total_duration_seconds=dur_seconds,
            interval_miles=interval_miles,
            departure_dt=dep_utc,
            origin_name=origin["name"],
            dest_name=destination["name"],
            step_markers=markers,
            reported_distance_miles=dist_miles,
        )

        for cp in checkpoints:
            hours_ahead = cp["elapsed_seconds"] / 3600.0
            # Shift storm phase gently if user picks another departure hour
            dep_phase = (dep_utc.hour % 24) * 0.15
            wx = _synthetic_storm_weather(cp["lng"], cp["lat"], hours_ahead + dep_phase)
            risk = evaluate_checkpoint_risk(
                wx["wind_mph"],
                wx["rain_in_hr"],
                wx["snow_in_hr"],
                load_weight_lbs,
            )
            cp.update(_round_demo_weather_for_display(wx))
            cp.update(risk.to_dict())

        summary = summarize_route_risk(checkpoints, dist_miles, dur_seconds)
        if interval_miles != 10:
            dense_checkpoints = sample_route_checkpoints(
                coords=coords,
                total_duration_seconds=dur_seconds,
                interval_miles=10,
                departure_dt=dep_utc,
                origin_name=origin["name"],
                dest_name=destination["name"],
                step_markers=markers,
                reported_distance_miles=dist_miles,
            )
            dep_phase = (dep_utc.hour % 24) * 0.15
            for dcp in dense_checkpoints:
                d_hours = dcp["elapsed_seconds"] / 3600.0
                dwx = _synthetic_storm_weather(dcp["lng"], dcp["lat"], d_hours + dep_phase)
                drisk = evaluate_checkpoint_risk(
                    dwx["wind_mph"],
                    dwx["rain_in_hr"],
                    dwx["snow_in_hr"],
                    load_weight_lbs,
                )
                dcp.update(_round_demo_weather_for_display(dwx))
                dcp.update(drisk.to_dict())
            dense_summary = summarize_route_risk(dense_checkpoints, dist_miles, dur_seconds)
            for key in (
                "severe_miles",
                "high_miles",
                "moderate_miles",
                "low_miles",
                "no_travel_miles",
                "has_no_travel",
            ):
                summary[key] = dense_summary[key]
        segments_geojson = build_route_segments(coords, checkpoints)
        corridor_highways = extract_corridor_highways(markers, checkpoints)

        route_entry: dict[str, Any] = {
            "id": corridor["id"],
            "distance_miles": dist_miles,
            "duration_seconds": dur_seconds,
            "geometry": {"type": "LineString", "coordinates": coords},
            "segments_geojson": segments_geojson,
            "checkpoints": checkpoints,
            "summary": summary,
        }
        if corridor_highways:
            route_entry["corridor_highways"] = corridor_highways
        analyzed_routes.append(route_entry)

    ranked_routes, recommendation = rank_routes(analyzed_routes)

    # Generate 49 hourly heatmap frames (0..48h) across corridor grid
    corridor_points = build_corridor_grid(all_geoms, max_points=64)
    dep_phase = (dep_utc.hour % 24) * 0.15
    frames: list[dict[str, Any]] = []
    for hour_offset in range(49):
        frame_dt = dep_utc + timedelta(hours=hour_offset)
        frame_points: list[list[float | int]] = []
        for pt in corridor_points:
            wx = _synthetic_storm_weather(pt[0], pt[1], hour_offset + dep_phase)
            risk = evaluate_checkpoint_risk(
                wx["wind_mph"],
                wx["rain_in_hr"],
                wx["snow_in_hr"],
                load_weight_lbs,
            )
            base_intensity = {
                RiskLevel.LOW: 0.14,
                RiskLevel.MODERATE: 0.36,
                RiskLevel.HIGH: 0.62,
                RiskLevel.SEVERE: 0.86,
                RiskLevel.NO_TRAVEL: 1.0,
            }[risk.level]
            precip_boost = min(0.18, wx["snow_in_hr"] * 0.05 + wx["rain_in_hr"] * 0.12)
            intensity = round(min(1.0, base_intensity + precip_boost), 3)
            frame_points.append(
                [
                    pt[0],
                    pt[1],
                    intensity,
                    int(risk.level),
                    wx["wind_mph"],
                    wx["snow_in_hr"],
                    wx["rain_in_hr"],
                ]
            )
        frames.append(
            {
                "hour_offset": hour_offset,
                "timestamp_utc": frame_dt.isoformat(),
                "points": frame_points,
            }
        )

    return {
        "mode": "demo",
        "routing_disclaimer": (
            "Simulated storm replay — commercial truck restrictions, border delays, "
            "and live road conditions are not checked."
        ),
        "origin": origin,
        "destination": destination,
        "departure_utc": dep_utc.isoformat(),
        "load_weight_lbs": load_weight_lbs,
        "interval_miles": interval_miles,
        "recommendation": recommendation,
        "routes": ranked_routes,
        "heatmap_frames": frames,
    }
