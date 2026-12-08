from __future__ import annotations

from typing import Any

from django.http import Http404
from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

API_CONTRACT_VERSION = "route-weather-v1"


def attach_contract_headers(response: Response) -> Response:
    response["X-API-Contract"] = API_CONTRACT_VERSION
    return response


def api_error_response(
    code: str,
    message: str,
    status_code: int,
    *,
    details: Any = None,
    hint: str | None = None,
) -> Response:
    error_body: dict[str, Any] = {
        "code": code,
        "message": message,
    }
    if details is not None:
        error_body["details"] = details
    if hint:
        error_body["hint"] = hint

    response = Response({"error": error_body}, status=status_code)
    return attach_contract_headers(response)


def _code_for_status(status_code: int, exc: Exception) -> str:
    if isinstance(exc, ValidationError):
        return "VALIDATION_ERROR"
    if status_code == status.HTTP_400_BAD_REQUEST:
        return "BAD_REQUEST"
    if status_code == status.HTTP_401_UNAUTHORIZED:
        return "UNAUTHORIZED"
    if status_code == status.HTTP_403_FORBIDDEN:
        return "FORBIDDEN"
    if status_code == status.HTTP_404_NOT_FOUND:
        return "NOT_FOUND"
    if status_code == status.HTTP_405_METHOD_NOT_ALLOWED:
        return "METHOD_NOT_ALLOWED"
    if status_code == status.HTTP_409_CONFLICT:
        return "CONFLICT"
    if status_code == status.HTTP_422_UNPROCESSABLE_ENTITY:
        return "VALIDATION_ERROR"
    if status_code == status.HTTP_429_TOO_MANY_REQUESTS:
        return "RATE_LIMITED"
    return "INTERNAL_ERROR"


def _extract_message(detail: Any, default_msg: str) -> str:
    if isinstance(detail, dict):
        if isinstance(detail.get("detail"), str):
            return detail["detail"]
        return default_msg
    if isinstance(detail, list) and detail:
        return _extract_message(detail[0], default_msg)
    if isinstance(detail, str) and detail.strip():
        return detail.strip()
    return default_msg


def custom_exception_handler(exc: Exception, context: dict[str, Any]) -> Response:
    response = drf_exception_handler(exc, context)
    if response is None:
        return api_error_response(
            "INTERNAL_ERROR",
            "An unexpected internal error occurred.",
            status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    if isinstance(response.data, dict) and isinstance(response.data.get("error"), dict):
        return attach_contract_headers(response)

    if isinstance(exc, Http404):
        return api_error_response(
            "NOT_FOUND",
            "Requested resource was not found.",
            status.HTTP_404_NOT_FOUND,
        )

    code = _code_for_status(response.status_code, exc)
    default_msg = (
        "Invalid request parameters."
        if isinstance(exc, ValidationError)
        else getattr(exc, "default_detail", "Request failed.")
    )
    message = _extract_message(response.data, str(default_msg))
    details = response.data if isinstance(exc, ValidationError | APIException) else None
    if isinstance(details, dict) and set(details.keys()) == {"detail"}:
        details = None

    return api_error_response(
        code,
        message,
        response.status_code,
        details=details,
    )
