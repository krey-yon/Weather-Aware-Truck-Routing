from __future__ import annotations

import logging
import math
from datetime import UTC, datetime

from django.conf import settings
from django.core.cache import cache
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.request import Request
from rest_framework.response import Response

from routing.domain import analyze_live_routes, haversine_miles
from routing.services import (
    DirectionsError,
    GeocodingError,
    NoRouteError,
    WeatherError,
    analyze_demo_routes,
    geocode_query,
    resolve_location,
)
from routing.services.upstream import UpstreamRateLimitError

from .errors import api_error_response, attach_contract_headers
from .idempotency import (
    claim_idempotency_key,
    complete_idempotency_key,
    release_idempotency_key,
    validate_idempotency_header,
)
from .schema import build_openapi_schema
from .serializers import AnalyzeRoutesRequestSerializer, GeocodeQuerySerializer

logger = logging.getLogger(__name__)


def _cache_probe() -> tuple[str, bool]:
    """Confirm the process can read back a key. Shared means Redis or Valkey."""
    mode = "shared" if settings.CACHE_URL else "local"
    try:
        cache.set("health:cache", "1", timeout=15)
        ok = cache.get("health:cache") == "1"
        cache.delete("health:cache")
    except Exception:
        logger.warning("Cache health probe failed")
        return mode, False
    return mode, ok


@api_view(["GET"])
def health_view(_request: Request) -> Response:
    cache_mode, cache_ok = _cache_probe()
    body = {
        "status": "ok" if cache_ok else "unavailable",
        "service": "route-weather-api",
        "timestamp_utc": datetime.now(UTC).isoformat(),
        "cache": cache_mode,
    }
    resp = Response(body, status=status.HTTP_200_OK if cache_ok else status.HTTP_503_SERVICE_UNAVAILABLE)
    return attach_contract_headers(resp)


@api_view(["GET"])
def schema_view(_request: Request) -> Response:
    resp = Response(build_openapi_schema(), status=status.HTTP_200_OK)
    resp["Cache-Control"] = "public, max-age=3600"
    return attach_contract_headers(resp)


@api_view(["GET"])
def geocode_view(request: Request) -> Response:
    serializer = GeocodeQuerySerializer(data=request.query_params)
    if not serializer.is_valid():
        return api_error_response(
            "VALIDATION_ERROR",
            "Invalid location search parameters.",
            status.HTTP_400_BAD_REQUEST,
            details=serializer.errors,
        )

    params = serializer.validated_data
    q: str = params["q"]
    page: int = params["page"]
    page_size: int = params["effective_page_size"]

    if len(q) < 2:
        resp = Response(
            {
                "results": [],
                "pagination": {
                    "page": page,
                    "page_size": page_size,
                    "total_items": 0,
                    "total_pages": 0,
                    "has_more": False,
                },
            }
        )
        resp["Cache-Control"] = "public, max-age=300"
        return attach_contract_headers(resp)

    all_results = geocode_query(q, limit=24)
    total_items = len(all_results)
    start = (page - 1) * page_size
    sliced = all_results[start : start + page_size]
    total_pages = math.ceil(total_items / page_size) if total_items > 0 else 0

    resp = Response(
        {
            "results": sliced,
            "pagination": {
                "page": page,
                "page_size": page_size,
                "total_items": total_items,
                "total_pages": total_pages,
                "has_more": page < total_pages,
            },
        }
    )
    resp["Cache-Control"] = "public, max-age=900"
    return attach_contract_headers(resp)


@api_view(["POST"])
def analyze_routes_view(request: Request) -> Response:
    try:
        idem_key = validate_idempotency_header(request.headers.get("Idempotency-Key"))
    except ValueError as exc:
        return api_error_response(
            "VALIDATION_ERROR",
            str(exc),
            status.HTTP_400_BAD_REQUEST,
        )

    serializer = AnalyzeRoutesRequestSerializer(data=request.data)
    if not serializer.is_valid():
        return api_error_response(
            "VALIDATION_ERROR",
            "Invalid request parameters.",
            status.HTTP_400_BAD_REQUEST,
            details=serializer.errors,
        )

    data = serializer.validated_data
    mode: str = data["mode"]
    claim = None

    if idem_key is not None:
        claim = claim_idempotency_key(idem_key, data)
        if claim.status == "reused":
            return api_error_response(
                "IDEMPOTENCY_KEY_REUSED",
                "Idempotency-Key reused with a different request payload.",
                status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        if claim.status == "in_progress":
            return api_error_response(
                "IDEMPOTENCY_IN_PROGRESS",
                "A request with this Idempotency-Key is already in progress.",
                status.HTTP_409_CONFLICT,
            )
        if claim.status == "replay" and claim.body is not None:
            replay_resp = Response(claim.body, status=status.HTTP_200_OK)
            replay_resp["X-Idempotent-Replayed"] = "true"
            replay_resp["Cache-Control"] = "no-store"
            return attach_contract_headers(replay_resp)

    try:
        origin = resolve_location(data["origin"])
        destination = resolve_location(data["destination"])
    except GeocodingError as exc:
        if claim is not None:
            release_idempotency_key(claim.cache_key)
        return api_error_response(
            "GEOCODING_FAILED",
            str(exc),
            status.HTTP_400_BAD_REQUEST,
        )

    if haversine_miles(origin["lat"], origin["lng"], destination["lat"], destination["lng"]) < 0.5:
        if claim is not None:
            release_idempotency_key(claim.cache_key)
        return api_error_response(
            "VALIDATION_ERROR",
            "Origin and destination must be different locations.",
            status.HTTP_400_BAD_REQUEST,
            details={"destination": ["Choose a destination different from the origin."]},
        )

    departure_utc: datetime = data["departure_time"]
    load_weight_lbs: float = float(data["load_weight_lbs"])
    interval_miles: int = int(data["interval_miles"])

    if mode == "demo":
        try:
            payload = analyze_demo_routes(
                origin=origin,
                destination=destination,
                departure_utc=departure_utc,
                load_weight_lbs=load_weight_lbs,
                interval_miles=interval_miles,
            )
        except NoRouteError as exc:
            if claim is not None:
                release_idempotency_key(claim.cache_key)
            return api_error_response(
                "NO_ROUTE",
                str(exc),
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                hint="Choose two locations connected by North American highways.",
            )
        payload["rules_version"] = "spotter-v1"
        payload["routes_requested"] = 3
        payload["routes_returned"] = len(payload["routes"])
    else:
        try:
            payload = analyze_live_routes(
                origin=origin,
                destination=destination,
                departure_utc=departure_utc,
                load_weight_lbs=load_weight_lbs,
                interval_miles=interval_miles,
            )
        except NoRouteError as exc:
            if claim is not None:
                release_idempotency_key(claim.cache_key)
            return api_error_response(
                "NO_ROUTE",
                str(exc),
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                hint="Choose two locations connected by North American highways or switch to Demo data.",
            )
        except UpstreamRateLimitError as exc:
            if claim is not None:
                release_idempotency_key(claim.cache_key)
            hint = (
                "Switch to Demo data, or wait until tomorrow."
                if getattr(exc, "reason", "") == "day"
                else "Wait a minute and try again, or switch to Demo data."
            )
            return api_error_response(
                "RATE_LIMITED",
                str(exc),
                status.HTTP_429_TOO_MANY_REQUESTS,
                hint=hint,
            )
        except (DirectionsError, WeatherError, ValueError) as exc:
            if claim is not None:
                release_idempotency_key(claim.cache_key)
            return api_error_response(
                "UPSTREAM_UNAVAILABLE",
                str(exc),
                status.HTTP_502_BAD_GATEWAY,
                hint="Switch to Demo data mode or retry once external routing/weather APIs respond.",
            )

    if claim is not None:
        complete_idempotency_key(claim.cache_key, claim.request_hash, payload)

    resp = Response(payload, status=status.HTTP_200_OK)
    resp["Cache-Control"] = "no-store"
    return attach_contract_headers(resp)
