from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from typing import Any

from routing.services.directions import fetch_three_routes
from routing.services.weather import (
    build_heatmap_frames,
    corridor_grid_budget,
    fetch_batched_weather,
    match_weather_at_eta,
)

from .geometry import (
    build_corridor_grid,
    build_route_segments,
    extract_corridor_highways,
    sample_route_checkpoints,
)
from .risk import (
    evaluate_checkpoint_risk,
    rank_routes,
    summarize_route_risk,
    unknown_checkpoint_risk,
)

RouteFetcher = Callable[[dict[str, Any], dict[str, Any]], list[dict[str, Any]]]
WeatherFetcher = Callable[[list[list[float]], datetime], list[dict[str, Any]]]


def analyze_live_routes(
    origin: dict[str, Any],
    destination: dict[str, Any],
    departure_utc: datetime,
    load_weight_lbs: float,
    interval_miles: int,
    *,
    route_fetcher: RouteFetcher | None = None,
    weather_fetcher: WeatherFetcher | None = None,
) -> dict[str, Any]:
    """Score candidate live corridors using injected or default routing/weather providers."""
    fetch_routes = route_fetcher or fetch_three_routes
    fetch_weather = weather_fetcher or fetch_batched_weather

    raw_routes = fetch_routes(origin, destination)

    all_geoms = [r["coords"] for r in raw_routes]

    route_checkpoints: list[list[dict[str, Any]]] = []
    checkpoint_coords: list[list[float]] = []

    for r in raw_routes:
        cps = sample_route_checkpoints(
            coords=r["coords"],
            total_duration_seconds=r["duration_seconds"],
            interval_miles=interval_miles,
            departure_dt=departure_utc,
            origin_name=origin["name"],
            dest_name=destination["name"],
            step_markers=r.get("step_markers"),
            reported_distance_miles=r["distance_miles"],
            step_timings=r.get("step_timings"),
        )
        route_checkpoints.append(cps)
        for cp in cps:
            checkpoint_coords.append([cp["lng"], cp["lat"]])

    unique_checkpoints = {
        (round(pt[0], 3), round(pt[1], 3)) for pt in checkpoint_coords
    }
    corridor_points = build_corridor_grid(
        all_geoms,
        max_points=corridor_grid_budget(len(unique_checkpoints)),
    )
    combined_points = checkpoint_coords + corridor_points
    weather_series = fetch_weather(combined_points, departure_utc)

    cp_offset = 0
    analyzed_routes: list[dict[str, Any]] = []
    for r, cps in zip(raw_routes, route_checkpoints, strict=True):
        for cp in cps:
            series = weather_series[cp_offset]
            cp_offset += 1
            eta_dt = datetime.fromisoformat(cp["eta_utc"])
            wx = match_weather_at_eta(series, eta_dt)
            weather_is_estimate = bool(series.get("is_estimate", False))
            if wx.get("missing"):
                cp.update(
                    {
                        "wind_mph": None,
                        "wind_dir": "—",
                        "rain_in_hr": None,
                        "snow_in_hr": None,
                        "temp_f": wx.get("temp_f"),
                        "weather_is_estimate": weather_is_estimate,
                    }
                )
                cp.update(unknown_checkpoint_risk())
            else:
                risk = evaluate_checkpoint_risk(
                    wx["wind_mph"],
                    wx["rain_in_hr"],
                    wx["snow_in_hr"],
                    load_weight_lbs,
                )
                cp.update(
                    {
                        "wind_mph": round(wx["wind_mph"], 1),
                        "wind_dir": wx["wind_dir"],
                        "rain_in_hr": round(wx["rain_in_hr"], 2),
                        "snow_in_hr": round(wx["snow_in_hr"], 2),
                        "temp_f": round(wx["temp_f"], 1) if wx.get("temp_f") is not None else None,
                        "weather_is_estimate": weather_is_estimate,
                    }
                )
                cp.update(risk.to_dict())

        summary = summarize_route_risk(cps, r["distance_miles"], r["duration_seconds"])
        segments_geojson = build_route_segments(r["coords"], cps)
        corridor_highways = extract_corridor_highways(r.get("step_markers"), cps)
        route_entry: dict[str, Any] = {
            "id": r["id"],
            "distance_miles": r["distance_miles"],
            "duration_seconds": r["duration_seconds"],
            "geometry": {"type": "LineString", "coordinates": r["coords"]},
            "segments_geojson": segments_geojson,
            "checkpoints": cps,
            "summary": summary,
        }
        if corridor_highways:
            route_entry["corridor_highways"] = corridor_highways
        if r.get("truck_warning"):
            route_entry["truck_warning"] = r["truck_warning"]
        analyzed_routes.append(route_entry)

    heatmap_frames = build_heatmap_frames(
        combined_points, weather_series, departure_utc, load_weight_lbs
    )
    ranked_routes, recommendation = rank_routes(analyzed_routes)

    return {
        "mode": "live",
        "rules_version": "spotter-v1",
        "routing_disclaimer": (
            "Driving times only — commercial truck restrictions (weight, bridge clearance, "
            "hazmat, unpaved/BLM roads) and border/customs delays are not verified."
        ),
        "routes_requested": 3,
        "routes_returned": len(ranked_routes),
        "origin": origin,
        "destination": destination,
        "departure_utc": departure_utc.isoformat(),
        "load_weight_lbs": load_weight_lbs,
        "interval_miles": interval_miles,
        "recommendation": recommendation,
        "routes": ranked_routes,
        "heatmap_frames": heatmap_frames,
    }
