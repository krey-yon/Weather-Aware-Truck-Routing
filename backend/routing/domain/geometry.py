from __future__ import annotations

import math
import re
from datetime import datetime, timedelta
from typing import Any

from .risk import RiskLevel

EARTH_RADIUS_MILES = 3958.7613


def haversine_miles(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    lat1_r, lng1_r = math.radians(lat1), math.radians(lng1)
    lat2_r, lng2_r = math.radians(lat2), math.radians(lng2)
    dlat = lat2_r - lat1_r
    dlng = lng2_r - lng1_r
    a = (
        math.sin(dlat / 2.0) ** 2
        + math.cos(lat1_r) * math.cos(lat2_r) * math.sin(dlng / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return EARTH_RADIUS_MILES * c


def cumulative_distances_miles(coords: list[list[float]]) -> list[float]:
    if not coords:
        return []
    distances = [0.0]
    for i in range(1, len(coords)):
        prev_lng, prev_lat = coords[i - 1][0], coords[i - 1][1]
        cur_lng, cur_lat = coords[i][0], coords[i][1]
        distances.append(distances[-1] + haversine_miles(prev_lat, prev_lng, cur_lat, cur_lng))
    return distances


def interpolate_point_at_distance(
    coords: list[list[float]],
    cum_distances: list[float],
    target_miles: float,
) -> list[float]:
    if not coords:
        return [0.0, 0.0]
    if target_miles <= 0.0 or len(coords) == 1:
        return [coords[0][0], coords[0][1]]
    total = cum_distances[-1]
    if target_miles >= total:
        return [coords[-1][0], coords[-1][1]]

    lo, hi = 0, len(cum_distances) - 1
    while lo < hi - 1:
        mid = (lo + hi) // 2
        if cum_distances[mid] <= target_miles:
            lo = mid
        else:
            hi = mid

    seg_start = cum_distances[lo]
    seg_end = cum_distances[hi]
    seg_len = seg_end - seg_start
    if seg_len <= 1e-9:
        return [coords[lo][0], coords[lo][1]]
    t = (target_miles - seg_start) / seg_len
    lng = coords[lo][0] + t * (coords[hi][0] - coords[lo][0])
    lat = coords[lo][1] + t * (coords[hi][1] - coords[lo][1])
    return [round(lng, 5), round(lat, 5)]


def _interpolate_elapsed_seconds(
    dist_mi: float,
    display_total: float,
    total_duration_seconds: float,
    step_timings: list[tuple[float, float]] | None,
) -> int:
    if dist_mi <= 0.0 or display_total <= 0.0:
        return 0
    if dist_mi >= display_total:
        return round(total_duration_seconds)

    if step_timings and len(step_timings) >= 2:
        step_total_dist = step_timings[-1][0]
        step_total_sec = step_timings[-1][1]
        if step_total_dist > 0 and step_total_sec > 0:
            scaled_dist = dist_mi * (step_total_dist / display_total)
            lo, hi = 0, len(step_timings) - 1
            while lo < hi - 1:
                mid = (lo + hi) // 2
                if step_timings[mid][0] <= scaled_dist:
                    lo = mid
                else:
                    hi = mid
            d0, s0 = step_timings[lo]
            d1, s1 = step_timings[hi]
            seg_d = d1 - d0
            frac = (scaled_dist - d0) / seg_d if seg_d > 1e-9 else 0.0
            raw_sec = s0 + frac * (s1 - s0)
            return round(raw_sec * (total_duration_seconds / step_total_sec))

    fraction = min(1.0, max(0.0, dist_mi / display_total))
    return round(total_duration_seconds * fraction)


def _lookup_step_label(
    target_miles: float,
    step_markers: list[tuple[float, str]] | None,
    idx: int,
    total_count: int,
    origin_name: str,
    dest_name: str,
) -> str:
    if idx == 0:
        return f"{origin_name} (Start)"
    if idx == total_count - 1:
        return f"{dest_name} (Destination)"
    if step_markers:
        best_label = ""
        best_dist = float("inf")
        for dist_mi, label in step_markers:
            diff = abs(dist_mi - target_miles)
            if diff < best_dist and label:
                best_dist = diff
                best_label = label
        if best_label and best_dist <= 35.0:
            return best_label
    return f"Corridor MP {round(target_miles)}"


def sample_route_checkpoints(
    coords: list[list[float]],
    total_duration_seconds: float,
    interval_miles: int,
    departure_dt: datetime,
    origin_name: str = "Origin",
    dest_name: str = "Destination",
    step_markers: list[tuple[float, str]] | None = None,
    reported_distance_miles: float | None = None,
    step_timings: list[tuple[float, float]] | None = None,
) -> list[dict[str, Any]]:
    if len(coords) < 2:
        raise ValueError("Route geometry has zero length.")

    cum = cumulative_distances_miles(coords)
    geom_total = cum[-1]
    if geom_total <= 0.05:
        raise ValueError("Route geometry has zero length.")

    display_total = (
        reported_distance_miles
        if reported_distance_miles and reported_distance_miles > 0
        else geom_total
    )

    sample_distances: list[float] = [0.0]
    step = float(max(1, interval_miles))
    cur = step
    while cur < display_total - 1e-6:
        sample_distances.append(cur)
        cur += step
    if display_total - sample_distances[-1] > 1e-6:
        sample_distances.append(display_total)

    scale = geom_total / display_total if display_total > 0 else 1.0
    total_count = len(sample_distances)
    checkpoints: list[dict[str, Any]] = []

    for i, dist_mi in enumerate(sample_distances):
        geom_dist = dist_mi * scale
        lng, lat = interpolate_point_at_distance(coords, cum, geom_dist)
        elapsed_sec = _interpolate_elapsed_seconds(
            dist_mi, display_total, total_duration_seconds, step_timings
        )
        eta_dt = departure_dt + timedelta(seconds=elapsed_sec)
        label = _lookup_step_label(
            dist_mi,
            step_markers,
            i,
            total_count,
            origin_name,
            dest_name,
        )
        checkpoints.append(
            {
                "index": i + 1,
                "label": label,
                "lng": lng,
                "lat": lat,
                "distance_miles": round(dist_mi, 1),
                "eta_utc": eta_dt.isoformat(),
                "elapsed_seconds": elapsed_sec,
            }
        )

    # Disambiguate repeated interior highway/city checkpoint labels with mileposts
    if len(checkpoints) > 2:
        label_counts: dict[str, int] = {}
        for cp in checkpoints[1:-1]:
            lbl = cp["label"]
            label_counts[lbl] = label_counts.get(lbl, 0) + 1
        for cp in checkpoints[1:-1]:
            if label_counts.get(cp["label"], 0) > 1:
                cp["label"] = f'{cp["label"]} (MP {round(cp["distance_miles"])})'

    return checkpoints


def build_route_segments(
    coords: list[list[float]],
    checkpoints: list[dict[str, Any]],
) -> dict[str, Any]:
    if len(coords) < 2:
        return {"type": "FeatureCollection", "features": []}

    cum = cumulative_distances_miles(coords)
    geom_total = cum[-1]
    if geom_total <= 0 or not checkpoints:
        return {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "properties": {
                        "risk_level": RiskLevel.LOW.slug,
                        "risk_score": int(RiskLevel.LOW),
                        "color": RiskLevel.LOW.color,
                    },
                    "geometry": {"type": "LineString", "coordinates": coords},
                }
            ],
        }

    max_cp_dist = max(float(cp["distance_miles"]) for cp in checkpoints) or geom_total
    scale = geom_total / max_cp_dist if max_cp_dist > 0 else 1.0

    cut_distances: list[float] = [0.0]
    for i in range(len(checkpoints) - 1):
        mid_mi = (checkpoints[i]["distance_miles"] + checkpoints[i + 1]["distance_miles"]) / 2.0
        cut_distances.append(mid_mi * scale)
    cut_distances.append(geom_total)

    features: list[dict[str, Any]] = []
    for idx in range(len(checkpoints)):
        start_d = cut_distances[idx]
        end_d = cut_distances[idx + 1]
        if end_d <= start_d:
            continue

        seg_coords: list[list[float]] = [interpolate_point_at_distance(coords, cum, start_d)]
        for pt, d in zip(coords, cum, strict=True):
            if start_d < d < end_d:
                seg_coords.append([round(pt[0], 5), round(pt[1], 5)])
        seg_coords.append(interpolate_point_at_distance(coords, cum, end_d))

        cp = checkpoints[idx]
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "risk_level": cp.get("risk_level", RiskLevel.LOW.slug),
                    "risk_score": cp.get("risk_score", 0),
                    "color": cp.get("risk_color", RiskLevel.LOW.color),
                    "checkpoint_index": cp["index"],
                },
                "geometry": {"type": "LineString", "coordinates": seg_coords},
            }
        )

    return {"type": "FeatureCollection", "features": features}


def build_corridor_grid(
    route_geometries: list[list[list[float]]],
    max_points: int = 64,
) -> list[list[float]]:
    all_pts = [pt for geom in route_geometries for pt in geom]
    if not all_pts:
        return []

    min_lng = min(pt[0] for pt in all_pts) - 0.55
    max_lng = max(pt[0] for pt in all_pts) + 0.55
    min_lat = min(pt[1] for pt in all_pts) - 0.45
    max_lat = max(pt[1] for pt in all_pts) + 0.45

    sampled_route_pts: list[list[float]] = []
    for geom in route_geometries:
        step = max(1, len(geom) // 45)
        sampled_route_pts.extend(geom[::step])
        if geom:
            sampled_route_pts.append(geom[-1])

    rows, cols = 10, 12
    candidates: list[tuple[float, list[float]]] = []
    for r in range(rows):
        lat = min_lat + (max_lat - min_lat) * (r / (rows - 1))
        for c in range(cols):
            lng = min_lng + (max_lng - min_lng) * (c / (cols - 1))
            min_d = min(
                haversine_miles(lat, lng, rp[1], rp[0]) for rp in sampled_route_pts
            )
            if min_d <= 48.0:
                candidates.append((min_d, [round(lng, 4), round(lat, 4)]))

    candidates.sort(key=lambda item: item[0])
    grid = [pt for _, pt in candidates[:max_points]]
    if len(grid) < 12:
        for pt in sampled_route_pts[: max_points - len(grid)]:
            grid.append([round(pt[0], 4), round(pt[1], 4)])
    return grid[:max_points]


def compute_via_waypoints(origin: list[float], dest: list[float]) -> list[list[float]]:
    mid_lng = (origin[0] + dest[0]) / 2.0
    mid_lat = (origin[1] + dest[1]) / 2.0
    dlng = dest[0] - origin[0]
    dlat = dest[1] - origin[1]
    length = math.hypot(dlng, dlat)
    if length <= 1e-6:
        return []
    offset = min(0.95, max(0.22, length * 0.22))
    perp_lng = -dlat / length
    perp_lat = dlng / length
    return [
        [round(mid_lng + perp_lng * offset, 5), round(mid_lat + perp_lat * offset, 5)],
        [round(mid_lng - perp_lng * offset, 5), round(mid_lat - perp_lat * offset, 5)],
    ]


_HIGHWAY_TOKEN_RE = re.compile(
    r"\b(?:I-\d+[A-Z]?|US-\d+[A-Z]?|PA-\d+|NY-\d+|NJ-\d+|CA-\d+|TX-\d+|OH-\d+|IL-\d+|"
    r"ON-\d+|QC-\d+|AB-\d+|BC-\d+|QEW|Hwy\s*\d+)\b",
    re.IGNORECASE,
)


def _normalize_highway_token(raw: str) -> str:
    compact = re.sub(r"\s+", " ", raw.strip()).upper()
    if compact.startswith("HWY "):
        return "Hwy " + compact[4:]
    if compact == "HWY":
        return "Hwy"
    return compact


def _is_major_highway(token: str) -> bool:
    return token.startswith(("I-", "US-", "QEW")) or (
        token.startswith(("ON-", "QC-", "AB-", "BC-"))
        and len(token) >= 6
        and token[3] == "4"
    )


def extract_corridor_highways(
    step_markers: list[tuple[float, str]] | None,
    checkpoints: list[dict[str, Any]] | None = None,
    max_highways: int = 3,
) -> str:
    """Return a concise slash-separated highway summary (e.g. 'I-78 / I-80 / I-81')."""
    sources: list[str] = []
    if step_markers:
        sources.extend(str(label) for _, label in step_markers if label)
    if not sources and checkpoints:
        sources.extend(str(cp.get("label") or "") for cp in checkpoints)

    ordered: list[str] = []
    seen: set[str] = set()
    for text in sources:
        for match in _HIGHWAY_TOKEN_RE.findall(text):
            token = _normalize_highway_token(match)
            if token not in seen:
                seen.add(token)
                ordered.append(token)

    if not ordered:
        return ""

    if len(ordered) > max_highways:
        majors = [tok for tok in ordered if _is_major_highway(tok)]
        minors = [tok for tok in ordered if not _is_major_highway(tok)]
        selected = (majors + minors)[:max_highways]
        # Preserve original travel order among selected highways
        selected_set = set(selected)
        ordered = [tok for tok in ordered if tok in selected_set]

    return " / ".join(ordered[:max_highways])
