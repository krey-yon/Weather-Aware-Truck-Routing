from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC
from typing import Any, Literal

from django.core.cache import cache

IDEMPOTENCY_IN_PROGRESS_TTL = 600
IDEMPOTENCY_RESULT_TTL = 3600


@dataclass(frozen=True)
class IdempotencyClaim:
    status: Literal["claimed", "replay", "in_progress", "reused"]
    cache_key: str
    request_hash: str
    body: dict[str, Any] | None = None


def validate_idempotency_header(raw_key: str | None) -> str | None:
    """Return stripped Idempotency-Key or raise ValueError if malformed."""
    if raw_key is None:
        return None
    cleaned = raw_key.strip()
    if not cleaned or len(cleaned) > 128:
        raise ValueError("Idempotency-Key header must be a non-empty string up to 128 characters.")
    return cleaned


def canonical_request_hash(data: dict[str, Any]) -> str:
    canonical = {
        "origin": data["origin"],
        "destination": data["destination"],
        "departure_time": data["departure_time"].astimezone(UTC).isoformat(),
        "load_weight_lbs": float(data["load_weight_lbs"]),
        "interval_miles": int(data["interval_miles"]),
        "mode": data["mode"],
    }
    encoded = json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


def claim_idempotency_key(idem_key: str, data: dict[str, Any]) -> IdempotencyClaim:
    req_hash = canonical_request_hash(data)
    key_digest = hashlib.sha256(idem_key.encode()).hexdigest()[:32]
    cache_key = f"idem:route-analysis:{key_digest}"

    claimed = cache.add(
        cache_key,
        {"state": "in_progress", "request_hash": req_hash},
        timeout=IDEMPOTENCY_IN_PROGRESS_TTL,
    )
    if claimed:
        return IdempotencyClaim(status="claimed", cache_key=cache_key, request_hash=req_hash)

    existing = cache.get(cache_key)
    if existing is None:
        return IdempotencyClaim(status="in_progress", cache_key=cache_key, request_hash=req_hash)
    if existing.get("request_hash") != req_hash:
        return IdempotencyClaim(status="reused", cache_key=cache_key, request_hash=req_hash)
    if existing.get("state") == "succeeded" and isinstance(existing.get("body"), dict):
        return IdempotencyClaim(
            status="replay",
            cache_key=cache_key,
            request_hash=req_hash,
            body=existing["body"],
        )
    return IdempotencyClaim(status="in_progress", cache_key=cache_key, request_hash=req_hash)


def complete_idempotency_key(cache_key: str, request_hash: str, payload: dict[str, Any]) -> None:
    cache.set(
        cache_key,
        {"state": "succeeded", "request_hash": request_hash, "body": payload},
        timeout=IDEMPOTENCY_RESULT_TTL,
    )


def release_idempotency_key(cache_key: str) -> None:
    cache.delete(cache_key)
