from __future__ import annotations

from typing import Any


def build_openapi_schema() -> dict[str, Any]:
    error_ref = {"$ref": "#/components/schemas/ApiError"}
    return {
        "openapi": "3.1.0",
        "info": {
            "title": "Route Weather API",
            "version": "1.0.0",
            "description": (
                "Weather-aware commercial truck routing API with checkpoint weather risk "
                "scoring, 0-48h forecast heatmaps, paginated location search, and idempotent route analysis."
            ),
        },
        "paths": {
            "/api/health/": {
                "get": {
                    "summary": "Service health check",
                    "responses": {
                        "200": {
                            "description": "Service is healthy",
                            "content": {
                                "application/json": {
                                    "schema": {
                                        "type": "object",
                                        "required": ["status", "service", "timestamp_utc"],
                                        "properties": {
                                            "status": {"type": "string", "example": "ok"},
                                            "service": {"type": "string", "example": "route-weather-api"},
                                            "timestamp_utc": {"type": "string", "format": "date-time"},
                                            "cache": {
                                                "type": "string",
                                                "enum": ["shared", "local"],
                                                "example": "shared",
                                            },
                                        },
                                    }
                                }
                            },
                        }
                    },
                }
            },
            "/api/locations/": {
                "get": {
                    "summary": "Search locations (RESTful resource)",
                    "parameters": [
                        {"name": "q", "in": "query", "required": False, "schema": {"type": "string", "maxLength": 160}},
                        {"name": "page", "in": "query", "required": False, "schema": {"type": "integer", "minimum": 1, "default": 1}},
                        {"name": "page_size", "in": "query", "required": False, "schema": {"type": "integer", "minimum": 1, "maximum": 8, "default": 5}},
                        {"name": "limit", "in": "query", "required": False, "schema": {"type": "integer", "minimum": 1, "maximum": 8}},
                    ],
                    "responses": {
                        "200": {
                            "description": "Paginated geocoded location suggestions",
                            "content": {
                                "application/json": {
                                    "schema": {"$ref": "#/components/schemas/LocationSearchResponse"}
                                }
                            },
                        },
                        "400": {"description": "Invalid query parameter", "content": {"application/json": {"schema": error_ref}}},
                    },
                }
            },
            "/api/geocode/": {
                "get": {
                    "summary": "Search locations (backward-compatible alias for /api/locations/)",
                    "parameters": [
                        {"name": "q", "in": "query", "required": False, "schema": {"type": "string", "maxLength": 160}},
                        {"name": "page", "in": "query", "required": False, "schema": {"type": "integer", "minimum": 1, "default": 1}},
                        {"name": "page_size", "in": "query", "required": False, "schema": {"type": "integer", "minimum": 1, "maximum": 8, "default": 5}},
                        {"name": "limit", "in": "query", "required": False, "schema": {"type": "integer", "minimum": 1, "maximum": 8}},
                    ],
                    "responses": {
                        "200": {
                            "description": "Paginated geocoded location suggestions",
                            "content": {
                                "application/json": {
                                    "schema": {"$ref": "#/components/schemas/LocationSearchResponse"}
                                }
                            },
                        },
                        "400": {"description": "Invalid query parameter", "content": {"application/json": {"schema": error_ref}}},
                    },
                }
            },
            "/api/route-analyses/": {
                "post": {
                    "summary": "Analyze weather-aware truck routes (RESTful resource)",
                    "parameters": [
                        {
                            "name": "Idempotency-Key",
                            "in": "header",
                            "required": False,
                            "schema": {"type": "string", "maxLength": 128},
                            "description": "Optional atomic idempotency key for safe retries.",
                        }
                    ],
                    "requestBody": {
                        "required": True,
                        "content": {
                            "application/json": {
                                "schema": {"$ref": "#/components/schemas/AnalyzeRoutesRequest"}
                            }
                        },
                    },
                    "responses": {
                        "200": {"description": "Ranked route analysis with checkpoints and 48h heatmap"},
                        "400": {"description": "Validation or geocoding error", "content": {"application/json": {"schema": error_ref}}},
                        "409": {"description": "Idempotent request currently in progress", "content": {"application/json": {"schema": error_ref}}},
                        "422": {"description": "Idempotency key reused with a different payload", "content": {"application/json": {"schema": error_ref}}},
                        "502": {"description": "Upstream routing or weather provider unavailable", "content": {"application/json": {"schema": error_ref}}},
                    },
                }
            },
            "/api/routes/analyze/": {
                "post": {
                    "summary": "Analyze weather-aware truck routes (backward-compatible alias)",
                    "parameters": [
                        {
                            "name": "Idempotency-Key",
                            "in": "header",
                            "required": False,
                            "schema": {"type": "string", "maxLength": 128},
                        }
                    ],
                    "requestBody": {
                        "required": True,
                        "content": {
                            "application/json": {
                                "schema": {"$ref": "#/components/schemas/AnalyzeRoutesRequest"}
                            }
                        },
                    },
                    "responses": {
                        "200": {"description": "Ranked route analysis with checkpoints and 48h heatmap"},
                        "400": {"description": "Validation or geocoding error", "content": {"application/json": {"schema": error_ref}}},
                        "409": {"description": "Idempotent request currently in progress", "content": {"application/json": {"schema": error_ref}}},
                        "422": {"description": "Idempotency key reused with a different payload", "content": {"application/json": {"schema": error_ref}}},
                        "502": {"description": "Upstream routing or weather provider unavailable", "content": {"application/json": {"schema": error_ref}}},
                    },
                }
            },
            "/api/schema/": {
                "get": {
                    "summary": "OpenAPI 3.1 contract schema",
                    "responses": {"200": {"description": "OpenAPI schema document"}},
                }
            },
        },
        "components": {
            "schemas": {
                "ApiError": {
                    "type": "object",
                    "required": ["error"],
                    "properties": {
                        "error": {
                            "type": "object",
                            "required": ["code", "message"],
                            "properties": {
                                "code": {"type": "string", "example": "VALIDATION_ERROR"},
                                "message": {"type": "string", "example": "Invalid request parameters."},
                                "details": {"type": ["object", "array", "null"]},
                                "hint": {"type": "string"},
                            },
                        }
                    },
                },
                "PaginationMeta": {
                    "type": "object",
                    "required": ["page", "page_size", "total_items", "total_pages", "has_more"],
                    "properties": {
                        "page": {"type": "integer"},
                        "page_size": {"type": "integer"},
                        "total_items": {"type": "integer"},
                        "total_pages": {"type": "integer"},
                        "has_more": {"type": "boolean"},
                    },
                },
                "LocationSearchResponse": {
                    "type": "object",
                    "required": ["results", "pagination"],
                    "properties": {
                        "results": {"type": "array", "items": {"type": "object"}},
                        "pagination": {"$ref": "#/components/schemas/PaginationMeta"},
                    },
                },
                "AnalyzeRoutesRequest": {
                    "type": "object",
                    "required": ["origin", "destination", "departure_time", "load_weight_lbs"],
                    "properties": {
                        "origin": {"type": ["string", "object"]},
                        "destination": {"type": ["string", "object"]},
                        "departure_time": {"type": "string", "format": "date-time"},
                        "load_weight_lbs": {"type": "number", "minimum": 0, "maximum": 200000},
                        "interval_miles": {"type": "integer", "enum": [10, 25, 50], "default": 25},
                        "mode": {"type": "string", "enum": ["demo", "live"], "default": "live"},
                    },
                },
            }
        },
    }
