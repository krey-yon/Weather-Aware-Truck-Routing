from __future__ import annotations

import math
import re
from typing import Any

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")
_WHITESPACE_RE = re.compile(r"\s+")


def sanitize_text(value: Any, max_len: int = 160) -> str:
    if not isinstance(value, str):
        value = "" if value is None else str(value)
    cleaned = _CONTROL_CHARS_RE.sub(" ", value)
    cleaned = _WHITESPACE_RE.sub(" ", cleaned).strip()
    if len(cleaned) > max_len:
        return cleaned[:max_len].rstrip()
    return cleaned


def validate_finite_float(
    value: Any,
    *,
    min_val: float | None = None,
    max_val: float | None = None,
) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(num):
        return None
    if min_val is not None and num < min_val:
        return None
    if max_val is not None and num > max_val:
        return None
    return num


def validate_lng_lat(lng: Any, lat: Any) -> tuple[float, float] | None:
    parsed_lng = validate_finite_float(lng, min_val=-180.0, max_val=180.0)
    parsed_lat = validate_finite_float(lat, min_val=-90.0, max_val=90.0)
    if parsed_lng is None or parsed_lat is None:
        return None
    return parsed_lng, parsed_lat


def validate_route_coordinates(coords: Any) -> list[list[float]]:
    if not isinstance(coords, list):
        return []
    validated: list[list[float]] = []
    for pt in coords:
        if not isinstance(pt, list | tuple) or len(pt) < 2:
            continue
        pair = validate_lng_lat(pt[0], pt[1])
        if pair is not None:
            validated.append([pair[0], pair[1]])
    return validated
