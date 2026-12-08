from unittest.mock import patch

import httpx
import pytest
import respx
from django.core.cache import cache
from rest_framework.test import APIClient


@pytest.fixture(autouse=True)
def clear_cache() -> None:
    cache.clear()


@pytest.fixture
def client() -> APIClient:
    return APIClient()


def test_health_endpoint(client: APIClient) -> None:
    resp = client.get("/api/health/")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["cache"] == "local"


def test_geocode_fallback_returns_subtitle_and_place_type(client: APIClient) -> None:
    with respx.mock:
        respx.get("https://photon.komoot.io/api/").mock(side_effect=httpx.ConnectError("offline"))
        respx.get("https://nominatim.openstreetmap.org/search").mock(
            side_effect=httpx.ConnectError("offline")
        )
        resp = client.get("/api/geocode/?q=Buffalo")
        assert resp.status_code == 200
        results = resp.json()["results"]
        assert len(results) >= 1
        assert "Buffalo" in results[0]["label"]
        assert results[0]["subtitle"] == "Erie County, New York, US"
        assert results[0]["place_type"] == "City"


@respx.mock
def test_geocode_photon_returns_rich_subtitle_and_deduplicates(client: APIClient) -> None:
    photon_payload = {
        "features": [
            {
                "geometry": {"coordinates": [-104.991, 39.740]},
                "properties": {
                    "name": "Denver St",
                    "type": "street",
                    "state": "Colorado",
                    "countrycode": "US",
                },
            },
            {
                "geometry": {"coordinates": [-104.9903, 39.7392]},
                "properties": {
                    "name": "Denver",
                    "type": "city",
                    "county": "Denver County",
                    "state": "Colorado",
                    "countrycode": "US",
                },
            },
            {
                "geometry": {"coordinates": [-104.9903, 39.7392]},
                "properties": {
                    "name": "Denver",
                    "type": "city",
                    "county": "Denver County",
                    "state": "Colorado",
                    "countrycode": "US",
                },
            },
        ]
    }
    route = respx.get("https://photon.komoot.io/api/").mock(
        return_value=httpx.Response(200, json=photon_payload)
    )
    resp = client.get("/api/geocode/?q=Denver&limit=5")
    assert resp.status_code == 200
    assert route.called
    assert "bbox" in route.calls.last.request.url.params

    results = resp.json()["results"]
    labels = [item["label"] for item in results]
    # Settlement ("City") is prioritized above "street" and duplicates are collapsed
    assert labels[0] == "Denver, CO"
    assert results[0]["subtitle"] == "Denver County, Colorado, US"
    assert results[0]["place_type"] == "City"
    assert labels.count("Denver, CO") == 1
    assert any(item["label"] == "Denver St, CO" and item["place_type"] == "Address" for item in results)


def test_demo_analyze_returns_3_routes_and_49_frames(client: APIClient) -> None:
    payload = {
        "origin": {"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
        "destination": {"name": "Buffalo, NY", "lng": -78.8784, "lat": 42.8864},
        "departure_time": "2026-12-08T11:00:00Z",
        "load_weight_lbs": 42000,
        "interval_miles": 25,
        "mode": "demo",
    }
    resp = client.post("/api/routes/analyze/", payload, format="json")
    assert resp.status_code == 200
    body = resp.json()
    assert body["mode"] == "demo"
    assert len(body["routes"]) == 3
    assert body["routes"][0]["code"] == "R1"
    assert body["routes"][0]["is_recommended"] is True
    assert len(body["heatmap_frames"]) == 49
    assert body["recommendation"]["severity_status"] in {"recommended", "optimal", "danger"}


def test_interval_changes_checkpoint_count_in_demo(client: APIClient) -> None:
    base = {
        "origin": "Trenton, NJ",
        "destination": "Buffalo, NY",
        "departure_time": "2026-12-08T11:00:00Z",
        "load_weight_lbs": 42000,
        "mode": "demo",
    }
    r10 = client.post("/api/routes/analyze/", {**base, "interval_miles": 10}, format="json").json()
    r25 = client.post("/api/routes/analyze/", {**base, "interval_miles": 25}, format="json").json()
    r50 = client.post("/api/routes/analyze/", {**base, "interval_miles": 50}, format="json").json()

    c10 = len(r10["routes"][0]["checkpoints"])
    c25 = len(r25["routes"][0]["checkpoints"])
    c50 = len(r50["routes"][0]["checkpoints"])
    assert c10 > c25 > c50


def test_load_weight_changes_risk_in_demo(client: APIClient) -> None:
    base = {
        "origin": "Trenton, NJ",
        "destination": "Buffalo, NY",
        "departure_time": "2026-12-08T11:00:00Z",
        "interval_miles": 25,
        "mode": "demo",
    }
    light = client.post("/api/routes/analyze/", {**base, "load_weight_lbs": 15000}, format="json").json()
    heavy = client.post("/api/routes/analyze/", {**base, "load_weight_lbs": 45000}, format="json").json()

    light_severe = sum(r["summary"]["severe_miles"] for r in light["routes"])
    heavy_severe = sum(r["summary"]["severe_miles"] for r in heavy["routes"])
    assert heavy_severe > light_severe


def test_invalid_payload_returns_400(client: APIClient) -> None:
    resp = client.post(
        "/api/routes/analyze/",
        {
            "origin": "",
            "destination": "Buffalo, NY",
            "departure_time": "not-a-date",
            "load_weight_lbs": -100,
            "interval_miles": 15,
        },
        format="json",
    )
    assert resp.status_code == 400


@respx.mock
def test_live_mode_end_to_end_mocked(client: APIClient) -> None:
    osrm_resp = {
        "code": "Ok",
        "routes": [
            {
                "distance": 160934.0,
                "duration": 7200.0,
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[-74.7429, 40.2171], [-75.5, 41.2], [-76.5, 42.0]],
                },
                "legs": [{"steps": [{"distance": 80000.0, "ref": "I-80", "name": "Interstate 80"}]}],
            },
            {
                "distance": 170000.0,
                "duration": 7800.0,
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[-74.7429, 40.2171], [-75.2, 41.4], [-76.5, 42.0]],
                },
                "legs": [{"steps": []}],
            },
            {
                "distance": 180000.0,
                "duration": 8400.0,
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[-74.7429, 40.2171], [-75.9, 41.0], [-76.5, 42.0]],
                },
                "legs": [{"steps": []}],
            },
        ],
    }

    respx.get(url__startswith="https://router.project-osrm.org/route/v1/driving/").mock(
        return_value=httpx.Response(200, json=osrm_resp)
    )

    def weather_side_effect(request: httpx.Request) -> httpx.Response:
        lats = request.url.params["latitude"].split(",")
        lngs = request.url.params["longitude"].split(",")
        entries = []
        for lat, lng in zip(lats, lngs, strict=True):
            entries.append(
                {
                    "latitude": float(lat),
                    "longitude": float(lng),
                    "hourly_units": {"wind_speed_10m": "mp/h", "rain": "inch", "snowfall": "inch"},
                    "hourly": {
                        "time": ["2026-12-08T11:00", "2026-12-08T12:00", "2026-12-08T13:00"],
                        "wind_speed_10m": [18.0, 22.0, 20.0],
                        "wind_direction_10m": [270, 275, 280],
                        "rain": [0.0, 0.0, 0.0],
                        "snowfall": [0.1, 0.3, 0.2],
                        "temperature_2m": [30.0, 29.0, 28.0],
                    },
                }
            )
        return httpx.Response(200, json=entries)

    respx.get("https://api.open-meteo.com/v1/forecast").mock(side_effect=weather_side_effect)

    resp = client.post(
        "/api/routes/analyze/",
        {
            "origin": {"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
            "destination": {"name": "Binghamton, NY", "lng": -76.5, "lat": 42.0},
            "departure_time": "2026-12-08T11:00:00Z",
            "load_weight_lbs": 42000,
            "interval_miles": 25,
            "mode": "live",
        },
        format="json",
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["mode"] == "live"
    assert len(data["routes"]) == 3
    assert data["routes_requested"] == 3
    assert data["routes_returned"] == 3
    assert len(data["heatmap_frames"]) == 49


@respx.mock
def test_honest_route_count_when_provider_returns_only_one_corridor(client: APIClient) -> None:
    single_osrm = {
        "code": "Ok",
        "routes": [
            {
                "distance": 80467.0,
                "duration": 3600.0,
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[-74.7429, 40.2171], [-75.0, 40.5], [-75.3, 40.8]],
                },
                "legs": [{"steps": [{"distance": 80467.0, "duration": 3600.0, "ref": "I-78", "name": "I-78"}]}],
            }
        ],
    }
    respx.get(url__startswith="https://router.project-osrm.org/route/v1/driving/").mock(
        return_value=httpx.Response(200, json=single_osrm)
    )

    def weather_side_effect(request: httpx.Request) -> httpx.Response:
        lats = request.url.params["latitude"].split(",")
        lngs = request.url.params["longitude"].split(",")
        return httpx.Response(
            200,
            json=[
                {
                    "latitude": float(lat),
                    "longitude": float(lng),
                    "hourly_units": {"wind_speed_10m": "mp/h", "rain": "inch", "snowfall": "inch"},
                    "hourly": {
                        "time": ["2026-12-08T11:00", "2026-12-08T12:00"],
                        "wind_speed_10m": [12.0, 14.0],
                        "wind_direction_10m": [270, 270],
                        "rain": [0.0, 0.0],
                        "snowfall": [0.0, 0.0],
                        "temperature_2m": [34.0, 34.0],
                    },
                }
                for lat, lng in zip(lats, lngs, strict=True)
            ],
        )

    respx.get("https://api.open-meteo.com/v1/forecast").mock(side_effect=weather_side_effect)

    resp = client.post(
        "/api/routes/analyze/",
        {
            "origin": {"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
            "destination": {"name": "Allentown, PA", "lng": -75.3, "lat": 40.8},
            "departure_time": "2026-12-08T11:00:00Z",
            "load_weight_lbs": 42000,
            "interval_miles": 25,
            "mode": "live",
        },
        format="json",
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["routes_requested"] == 3
    assert body["routes_returned"] == 1
    assert len(body["routes"]) == 1


def test_error_envelope_for_validation_method_not_allowed_and_geocoding(client: APIClient) -> None:
    from routing.services import GeocodingError

    bad_analysis = client.post(
        "/api/route-analyses/",
        {"origin": {"name": ""}, "destination": {"name": ""}, "mode": "bad"},
        format="json",
    )
    assert bad_analysis.status_code == 400
    assert bad_analysis.headers.get("X-API-Contract") == "route-weather-v1"
    err = bad_analysis.json()["error"]
    assert err["code"] == "VALIDATION_ERROR"
    assert isinstance(err["message"], str) and err["message"]
    assert isinstance(err.get("details"), dict)

    bad_page = client.get("/api/locations/", {"q": "Chicago", "page": "0"})
    assert bad_page.status_code == 400
    assert bad_page.json()["error"]["code"] == "VALIDATION_ERROR"

    wrong_method = client.get("/api/route-analyses/")
    assert wrong_method.status_code == 405
    assert wrong_method.json()["error"]["code"] == "METHOD_NOT_ALLOWED"

    with patch(
        "routing.api.views.resolve_location",
        side_effect=GeocodingError("Unknown stop"),
    ):
        resp = client.post(
            "/api/route-analyses/",
            {
                "origin": {"name": "Nowhere"},
                "destination": {"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
                "departure_time": "2026-12-08T11:00:00Z",
                "load_weight_lbs": 40000,
                "interval_miles": 50,
                "mode": "demo",
            },
            format="json",
        )
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == "GEOCODING_FAILED"


def test_upstream_rate_limit_returns_429(client: APIClient) -> None:
    from routing.services.upstream import UpstreamRateLimitError

    with patch(
        "routing.domain.analysis.fetch_three_routes",
        side_effect=UpstreamRateLimitError("The public routing service is rate limiting requests."),
    ):
        resp = client.post(
            "/api/route-analyses/",
            {
                "origin": {"name": "Chicago, IL", "lng": -87.6298, "lat": 41.8781},
                "destination": {"name": "Dallas, TX", "lng": -96.797, "lat": 32.7767},
                "departure_time": "2026-12-08T11:00:00Z",
                "load_weight_lbs": 40000,
                "interval_miles": 50,
                "mode": "live",
            },
            format="json",
        )
    assert resp.status_code == 429
    body = resp.json()["error"]
    assert body["code"] == "RATE_LIMITED"
    assert "rate limit" in body["message"].lower()


def test_weather_day_budget_returns_429_until_tomorrow(client: APIClient) -> None:
    from routing.services.upstream import UpstreamRateLimitError

    with patch(
        "routing.api.views.analyze_live_routes",
        side_effect=UpstreamRateLimitError(
            "Weather budget is spent for today.",
            reason="day",
        ),
    ):
        resp = client.post(
            "/api/route-analyses/",
            {
                "origin": {"name": "Chicago, IL", "lng": -87.6298, "lat": 41.8781},
                "destination": {"name": "Dallas, TX", "lng": -96.797, "lat": 32.7767},
                "departure_time": "2026-12-08T11:00:00Z",
                "load_weight_lbs": 40000,
                "interval_miles": 50,
                "mode": "live",
            },
            format="json",
        )
    assert resp.status_code == 429
    error = resp.json()["error"]
    assert error["code"] == "RATE_LIMITED"
    assert "tomorrow" in error["hint"].lower()


def test_upstream_unavailable_error_envelope(client: APIClient) -> None:
    from routing.services import DirectionsError

    with patch(
        "routing.domain.analysis.fetch_three_routes",
        side_effect=DirectionsError("OSRM gateway down"),
    ):
        resp = client.post(
            "/api/route-analyses/",
            {
                "origin": {"name": "Chicago, IL", "lng": -87.6298, "lat": 41.8781},
                "destination": {"name": "Dallas, TX", "lng": -96.797, "lat": 32.7767},
                "departure_time": "2026-12-08T11:00:00Z",
                "load_weight_lbs": 40000,
                "interval_miles": 50,
                "mode": "live",
            },
            format="json",
        )
    assert resp.status_code == 502
    body = resp.json()["error"]
    assert body["code"] == "UPSTREAM_UNAVAILABLE"
    assert "hint" in body


def test_locations_pagination_and_contract_header(client: APIClient) -> None:
    sample_items = [
        {"label": f"City {i}, US", "name": f"City {i}", "lng": -87.6 + i * 0.1, "lat": 41.8, "country": "US"}
        for i in range(5)
    ]
    with patch("routing.api.views.geocode_query", return_value=sample_items):
        resp = client.get("/api/locations/", {"q": "City", "page": "2", "page_size": "2"})
        legacy = client.get("/api/geocode/", {"q": "City", "page": "1", "page_size": "2"})

    assert resp.status_code == 200
    assert resp.headers.get("X-API-Contract") == "route-weather-v1"
    data = resp.json()
    assert len(data["results"]) == 2
    assert data["results"][0]["name"] == "City 2"
    assert data["pagination"] == {
        "page": 2,
        "page_size": 2,
        "total_items": 5,
        "total_pages": 3,
        "has_more": True,
    }
    assert legacy.status_code == 200
    assert len(legacy.json()["results"]) == 2


def test_route_analyses_idempotency_replay_conflict_and_in_progress(client: APIClient) -> None:
    import hashlib

    from routing.api.idempotency import canonical_request_hash
    from routing.api.serializers import AnalyzeRoutesRequestSerializer

    cache.clear()
    payload = {
        "origin": {"name": "Chicago, IL", "lng": -87.6298, "lat": 41.8781},
        "destination": {"name": "Dallas, TX", "lng": -96.797, "lat": 32.7767},
        "departure_time": "2026-12-08T11:00:00Z",
        "load_weight_lbs": 40000,
        "interval_miles": 50,
        "mode": "demo",
    }
    headers = {"HTTP_IDEMPOTENCY_KEY": "idem-test-key-1"}

    first = client.post("/api/route-analyses/", payload, format="json", **headers)
    assert first.status_code == 200
    assert first.headers.get("X-Idempotent-Replayed") is None

    replay = client.post("/api/route-analyses/", payload, format="json", **headers)
    assert replay.status_code == 200
    assert replay.headers.get("X-Idempotent-Replayed") == "true"
    assert replay.json() == first.json()

    mutated = {**payload, "load_weight_lbs": 45000}
    conflict = client.post("/api/route-analyses/", mutated, format="json", **headers)
    assert conflict.status_code == 422
    assert conflict.json()["error"]["code"] == "IDEMPOTENCY_KEY_REUSED"

    in_flight_key = "idem-in-flight"
    ser = AnalyzeRoutesRequestSerializer(data=payload)
    assert ser.is_valid()
    req_hash = canonical_request_hash(ser.validated_data)
    key_digest = hashlib.sha256(in_flight_key.encode()).hexdigest()[:32]
    cache.set(
        f"idem:route-analysis:{key_digest}",
        {"state": "in_progress", "request_hash": req_hash},
        timeout=30,
    )

    in_flight = client.post(
        "/api/route-analyses/",
        payload,
        format="json",
        HTTP_IDEMPOTENCY_KEY=in_flight_key,
    )
    assert in_flight.status_code == 409
    assert in_flight.json()["error"]["code"] == "IDEMPOTENCY_IN_PROGRESS"


def test_schema_endpoint_returns_openapi_contract(client: APIClient) -> None:
    resp = client.get("/api/schema/")
    assert resp.status_code == 200
    assert resp.headers.get("X-API-Contract") == "route-weather-v1"
    schema = resp.json()
    assert schema["openapi"] == "3.1.0"
    for path in ["/api/locations/", "/api/route-analyses/", "/api/geocode/", "/api/routes/analyze/"]:
        assert path in schema["paths"]
    assert "ApiError" in schema["components"]["schemas"]


def test_upstream_boundary_validation_rejects_invalid_coords_and_nan(client: APIClient) -> None:
    from routing.services.geocoding import _format_photon_feature
    from routing.services.weather import _normalize_open_meteo_entry

    assert (
        _format_photon_feature(
            {"geometry": {"coordinates": [-87.6, 999]}, "properties": {"name": "Bad"}}
        )
        is None
    )

    normalized = _normalize_open_meteo_entry(
        {
            "latitude": 41.8,
            "longitude": -87.6,
            "hourly": {
                "time": ["2026-12-08T11:00"],
                "temperature_2m": [float("nan")],
                "wind_speed_10m": [-5.0],
                "wind_direction_10m": [180.0],
                "rain": [float("inf")],
                "snowfall": [0.0],
            },
        }
    )
    hour = normalized["hours"][0]
    assert hour["missing"] is True
    assert hour["temp_f"] is None
    assert hour["wind_mph"] is None
    assert hour["rain_in_hr"] is None


def test_same_origin_and_destination_rejected_with_400(client: APIClient) -> None:
    for mode in ("demo", "live"):
        resp = client.post(
            "/api/route-analyses/",
            {
                "origin": {"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
                "destination": {"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
                "departure_time": "2026-12-08T11:00:00Z",
                "load_weight_lbs": 42000,
                "interval_miles": 25,
                "mode": mode,
            },
            format="json",
        )
        assert resp.status_code == 400
        err = resp.json()["error"]
        assert err["code"] == "VALIDATION_ERROR"
        assert "different" in err["message"].lower()


def test_out_of_window_live_departure_rejected_at_serializer_boundary(client: APIClient) -> None:
    resp = client.post(
        "/api/route-analyses/",
        {
            "origin": {"name": "Philadelphia, PA", "lng": -75.1652, "lat": 39.9526},
            "destination": {"name": "Buffalo, NY", "lng": -78.8784, "lat": 42.8864},
            "departure_time": "2026-01-08T11:00:00Z",
            "load_weight_lbs": 42000,
            "interval_miles": 25,
            "mode": "live",
        },
        format="json",
    )
    assert resp.status_code == 400
    err = resp.json()["error"]
    assert err["code"] == "VALIDATION_ERROR"
    assert "departure_time" in (err.get("details") or {})


@respx.mock
def test_live_blm_step_triggers_truck_warning_and_response_disclaimer(client: APIClient) -> None:
    osrm_blm = {
        "code": "Ok",
        "routes": [
            {
                "distance": 40233.0,
                "duration": 3600.0,
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[-113.0, 33.5], [-112.5, 33.4], [-112.0, 33.45]],
                },
                "legs": [
                    {
                        "steps": [
                            {"distance": 15000.0, "duration": 1800.0, "ref": "", "name": "BLM Road 9502"}
                        ]
                    }
                ],
            }
        ],
    }
    respx.get(url__startswith="https://router.project-osrm.org/route/v1/driving/").mock(
        return_value=httpx.Response(200, json=osrm_blm)
    )
    respx.get("https://api.open-meteo.com/v1/forecast").mock(
        side_effect=lambda req: httpx.Response(
            200,
            json=[
                {
                    "latitude": float(lat),
                    "longitude": float(lng),
                    "hourly_units": {"wind_speed_10m": "mp/h", "rain": "inch", "snowfall": "inch"},
                    "hourly": {
                        "time": ["2026-12-08T11:00", "2026-12-08T12:00"],
                        "wind_speed_10m": [10.0, 12.0],
                        "wind_direction_10m": [270, 270],
                        "rain": [0.0, 0.0],
                        "snowfall": [0.0, 0.0],
                        "temperature_2m": [68.0, 70.0],
                    },
                }
                for lat, lng in zip(
                    req.url.params["latitude"].split(","),
                    req.url.params["longitude"].split(","),
                    strict=True,
                )
            ],
        )
    )

    resp = client.post(
        "/api/route-analyses/",
        {
            "origin": {"name": "Los Angeles, CA", "lng": -118.2437, "lat": 34.0522},
            "destination": {"name": "Phoenix, AZ", "lng": -112.074, "lat": 33.4484},
            "departure_time": "2026-12-08T11:00:00Z",
            "load_weight_lbs": 40000,
            "interval_miles": 25,
            "mode": "live",
        },
        format="json",
    )
    assert resp.status_code == 200
    body = resp.json()
    assert "commercial truck restrictions" in body["routing_disclaimer"].lower()
    assert "border" in body["routing_disclaimer"].lower()
    assert any("blm" in (r.get("truck_warning") or "").lower() for r in body["routes"])


def test_security_headers_slashless_post_and_gzip(client: APIClient) -> None:
    resp = client.post(
        "/api/route-analyses",
        {
            "origin": {"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
            "destination": {"name": "Buffalo, NY", "lng": -78.8784, "lat": 42.8864},
            "departure_time": "2026-12-08T11:00:00Z",
            "load_weight_lbs": 42000,
            "interval_miles": 25,
            "mode": "demo",
        },
        format="json",
        HTTP_ACCEPT_ENCODING="gzip",
    )
    assert resp.status_code == 200
    assert resp.headers.get("Cache-Control") == "no-store"
    assert resp.headers.get("X-Frame-Options") == "DENY"
    assert "frame-ancestors" in (resp.headers.get("Content-Security-Policy") or "")
    assert resp.headers.get("Content-Encoding") == "gzip"


def test_strict_validation_for_boolean_weight_long_city_extreme_year_and_text_plain(
    client: APIClient,
) -> None:
    plain_resp = client.post(
        "/api/route-analyses/",
        '{"origin": "Trenton, NJ", "destination": "Buffalo, NY"}',
        content_type="text/plain",
    )
    assert plain_resp.status_code == 415

    bool_weight = client.post(
        "/api/route-analyses/",
        {
            "origin": {"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
            "destination": {"name": "Buffalo, NY", "lng": -78.8784, "lat": 42.8864},
            "departure_time": "2026-12-08T11:00:00Z",
            "load_weight_lbs": True,
            "interval_miles": 25,
            "mode": "demo",
        },
        format="json",
    )
    assert bool_weight.status_code == 400

    long_str = client.post(
        "/api/route-analyses/",
        {
            "origin": "X" * 300,
            "destination": {"name": "Buffalo, NY", "lng": -78.8784, "lat": 42.8864},
            "departure_time": "2026-12-08T11:00:00Z",
            "load_weight_lbs": 42000,
            "interval_miles": 25,
            "mode": "demo",
        },
        format="json",
    )
    assert long_str.status_code == 400

    year_9999 = client.post(
        "/api/route-analyses/",
        {
            "origin": {"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
            "destination": {"name": "Buffalo, NY", "lng": -78.8784, "lat": 42.8864},
            "departure_time": "9999-12-31T00:00:00Z",
            "load_weight_lbs": 42000,
            "interval_miles": 25,
            "mode": "demo",
        },
        format="json",
    )
    assert year_9999.status_code == 400


def test_unroutable_pairs_return_422_and_garbage_geocode_rejected(client: APIClient) -> None:
    from routing.services import NoRouteError

    demo_ocean = client.post(
        "/api/route-analyses/",
        {
            "origin": {"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
            "destination": {"name": "Honolulu, HI", "lng": -157.8583, "lat": 21.3069},
            "departure_time": "2026-12-08T11:00:00Z",
            "load_weight_lbs": 42000,
            "interval_miles": 25,
            "mode": "demo",
        },
        format="json",
    )
    assert demo_ocean.status_code == 422
    assert demo_ocean.json()["error"]["code"] == "NO_ROUTE"

    with patch(
        "routing.domain.analysis.fetch_three_routes",
        side_effect=NoRouteError("No drivable truck route exists between these locations."),
    ):
        live_ocean = client.post(
            "/api/route-analyses/",
            {
                "origin": {"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
                "destination": {"name": "Honolulu, HI", "lng": -157.8583, "lat": 21.3069},
                "departure_time": "2026-12-08T11:00:00Z",
                "load_weight_lbs": 42000,
                "interval_miles": 25,
                "mode": "live",
            },
            format="json",
        )
    assert live_ocean.status_code == 422
    assert live_ocean.json()["error"]["code"] == "NO_ROUTE"

    for garbage in ("<script>alert(1)</script>", "'; DROP TABLE", "0000"):
        bad_geo = client.post(
            "/api/route-analyses/",
            {
                "origin": garbage,
                "destination": {"name": "Buffalo, NY", "lng": -78.8784, "lat": 42.8864},
                "departure_time": "2026-12-08T11:00:00Z",
                "load_weight_lbs": 42000,
                "interval_miles": 25,
                "mode": "demo",
            },
            format="json",
        )
        assert bad_geo.status_code == 400
        assert bad_geo.json()["error"]["code"] == "GEOCODING_FAILED"


def test_demo_severe_miles_stable_across_intervals_and_consistent_pagination(
    client: APIClient,
) -> None:
    base = {
        "origin": {"name": "Trenton, NJ", "lng": -74.7429, "lat": 40.2171},
        "destination": {"name": "Buffalo, NY", "lng": -78.8784, "lat": 42.8864},
        "departure_time": "2026-12-08T11:00:00Z",
        "load_weight_lbs": 42000,
        "mode": "demo",
    }
    res10 = client.post("/api/route-analyses/", {**base, "interval_miles": 10}, format="json").json()
    res25 = client.post("/api/route-analyses/", {**base, "interval_miles": 25}, format="json").json()
    res50 = client.post("/api/route-analyses/", {**base, "interval_miles": 50}, format="json").json()

    r3_10 = next(r for r in res10["routes"] if r["code"] == "R3")["summary"]["severe_miles"]
    r3_25 = next(r for r in res25["routes"] if r["code"] == "R3")["summary"]["severe_miles"]
    r3_50 = next(r for r in res50["routes"] if r["code"] == "R3")["summary"]["severe_miles"]
    assert r3_10 == r3_25 == r3_50

    items = [
        {"label": f"Dallas {i}, TX", "name": f"Dallas {i}", "lng": -96.7, "lat": 32.7}
        for i in range(13)
    ]
    with patch("routing.api.views.geocode_query", return_value=items):
        p1 = client.get("/api/locations/", {"q": "Dallas", "page": "1", "page_size": "6"}).json()
        p2 = client.get("/api/locations/", {"q": "Dallas", "page": "2", "page_size": "6"}).json()
    assert p1["pagination"]["total_items"] == 13
    assert p2["pagination"]["total_items"] == 13


def test_freight_location_search_erie_la_zips_and_canada_hubs(client: APIClient) -> None:
    with respx.mock:
        respx.get("https://photon.komoot.io/api/").mock(side_effect=httpx.ConnectError("offline"))
        respx.get("https://nominatim.openstreetmap.org/search").mock(
            side_effect=httpx.ConnectError("offline")
        )

        erie_resp = client.get("/api/locations/", {"q": "Erie"})
        assert erie_resp.status_code == 200
        assert erie_resp.json()["results"][0]["label"] == "Erie, PA"

        la_resp = client.get("/api/locations/", {"q": "LA"})
        assert la_resp.status_code == 200
        assert la_resp.json()["results"][0]["label"] == "Los Angeles, CA"

        zip_resp = client.get("/api/locations/", {"q": "14202"})
        assert zip_resp.status_code == 200
        assert zip_resp.json()["results"][0]["label"] == "Buffalo, NY"

        ca_postal = client.get("/api/locations/", {"q": "M5V 3A8"})
        assert ca_postal.status_code == 200
        assert ca_postal.json()["results"][0]["label"] == "Toronto, ON"
