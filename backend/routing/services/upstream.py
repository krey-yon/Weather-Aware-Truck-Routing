from __future__ import annotations

import time

import httpx


class UpstreamRateLimitError(Exception):
    """The call budget or a provider refused the request."""

    def __init__(self, message: str, *, reason: str = "minute") -> None:
        super().__init__(message)
        self.reason = reason


def request_with_backoff(
    client: httpx.Client,
    method: str,
    url: str,
    *,
    attempts: int = 3,
    **kwargs: object,
) -> httpx.Response:
    """Retry HTTP 429 a few times. A daily quota message is not worth retrying."""
    delay = 1.2
    response: httpx.Response | None = None
    for attempt in range(attempts):
        response = client.request(method, url, **kwargs)
        if response.status_code != 429 or is_daily_quota(response) or attempt == attempts - 1:
            return response
        time.sleep(_retry_wait(response, delay))
        delay = min(delay * 2, 4.0)
    assert response is not None
    return response


def is_daily_quota(response: httpx.Response) -> bool:
    try:
        body = response.text.lower()
    except Exception:
        return False
    return "daily" in body or "tomorrow" in body


def _retry_wait(response: httpx.Response, delay: float) -> float:
    retry_after = response.headers.get("Retry-After")
    try:
        wait = float(retry_after) if retry_after else delay
    except ValueError:
        wait = delay
    return min(max(wait, 0.5), 4.0)
