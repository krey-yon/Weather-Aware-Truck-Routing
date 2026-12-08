import pytest

from routing.domain.risk import (
    RiskLevel,
    classify_load_override,
    classify_rain,
    classify_snow,
    classify_wind,
    compute_voronoi_spans,
    evaluate_checkpoint_risk,
    rank_routes,
    summarize_route_risk,
    unknown_checkpoint_risk,
)


class TestThresholds:
    @pytest.mark.parametrize(
        ("wind", "expected"),
        [
            (0.0, RiskLevel.LOW),
            (24.9, RiskLevel.LOW),
            (25.0, RiskLevel.MODERATE),
            (34.9, RiskLevel.MODERATE),
            (35.0, RiskLevel.HIGH),
            (44.9, RiskLevel.HIGH),
            (45.0, RiskLevel.SEVERE),
            (54.9, RiskLevel.SEVERE),
            (55.0, RiskLevel.NO_TRAVEL),
            (80.0, RiskLevel.NO_TRAVEL),
        ],
    )
    def test_wind_boundaries(self, wind: float, expected: RiskLevel) -> None:
        assert classify_wind(wind) == expected

    @pytest.mark.parametrize(
        ("rain", "expected"),
        [
            (0.0, RiskLevel.LOW),
            (0.09, RiskLevel.LOW),
            (0.10, RiskLevel.MODERATE),
            (0.24, RiskLevel.MODERATE),
            (0.25, RiskLevel.HIGH),
            (0.49, RiskLevel.HIGH),
            (0.50, RiskLevel.SEVERE),
            (1.00, RiskLevel.SEVERE),
            (1.01, RiskLevel.NO_TRAVEL),
        ],
    )
    def test_rain_boundaries(self, rain: float, expected: RiskLevel) -> None:
        assert classify_rain(rain) == expected

    @pytest.mark.parametrize(
        ("snow", "expected"),
        [
            (0.0, RiskLevel.LOW),
            (0.49, RiskLevel.LOW),
            (0.5, RiskLevel.MODERATE),
            (0.99, RiskLevel.MODERATE),
            (1.0, RiskLevel.HIGH),
            (1.99, RiskLevel.HIGH),
            (2.0, RiskLevel.SEVERE),
            (3.0, RiskLevel.SEVERE),
            (3.01, RiskLevel.NO_TRAVEL),
        ],
    )
    def test_snow_boundaries(self, snow: float, expected: RiskLevel) -> None:
        assert classify_snow(snow) == expected


class TestLoadOverrides:
    def test_wind_55_no_travel_any_load(self) -> None:
        assert classify_load_override(55.0, 0.0)[0] == RiskLevel.NO_TRAVEL
        res = evaluate_checkpoint_risk(55.0, 0.0, 0.0, 1000.0)
        assert res.level == RiskLevel.NO_TRAVEL

    def test_45_to_54_and_over_30000_no_travel(self) -> None:
        # Exactly 30,000 lb stays Severe (not > 30,000)
        at_30k = evaluate_checkpoint_risk(48.0, 0.0, 0.0, 30000.0)
        assert at_30k.level == RiskLevel.SEVERE
        assert not at_30k.load_override_applied

        # 30,001 lb triggers No Travel
        over_30k = evaluate_checkpoint_risk(48.0, 0.0, 0.0, 30001.0)
        assert over_30k.level == RiskLevel.NO_TRAVEL
        assert over_30k.load_override_applied

    def test_35_to_44_and_over_40000_severe(self) -> None:
        # Exactly 40,000 lb stays High
        at_40k = evaluate_checkpoint_risk(38.0, 0.0, 0.0, 40000.0)
        assert at_40k.level == RiskLevel.HIGH
        assert not at_40k.load_override_applied

        # 40,001 lb triggers Severe
        over_40k = evaluate_checkpoint_risk(38.0, 0.0, 0.0, 40001.0)
        assert over_40k.level == RiskLevel.SEVERE
        assert over_40k.load_override_applied

    def test_precipitation_still_dominates_when_higher(self) -> None:
        res = evaluate_checkpoint_risk(10.0, 1.2, 0.0, 15000.0)
        assert res.level == RiskLevel.NO_TRAVEL


class TestVoronoiAndRanking:
    def test_voronoi_spans_sum_to_total_distance(self) -> None:
        spans = compute_voronoi_spans([0.0, 25.0, 50.0, 75.0, 100.0], 100.0)
        assert pytest.approx(sum(spans), abs=1e-6) == 100.0
        assert spans == [12.5, 25.0, 25.0, 25.0, 12.5]

    def test_summarize_route_risk_buckets(self) -> None:
        cps = [
            {"distance_miles": 0.0, "risk_score": 0},
            {"distance_miles": 25.0, "risk_score": 2},
            {"distance_miles": 50.0, "risk_score": 3},
            {"distance_miles": 75.0, "risk_score": 0},
        ]
        summary = summarize_route_risk(cps, 75.0, 3600)
        assert summary["low_miles"] == 25.0
        assert summary["high_miles"] == 25.0
        assert summary["severe_miles"] == 25.0
        assert summary["no_travel_miles"] == 0.0
        assert not summary["has_no_travel"]

    def test_rank_routes_priority_tiebreakers(self) -> None:
        routes = [
            {
                "id": "fast-severe",
                "distance_miles": 100.0,
                "summary": {
                    "no_travel_miles": 0.0,
                    "severe_miles": 10.0,
                    "high_miles": 0.0,
                    "average_risk": 0.3,
                    "duration_seconds": 5000,
                    "has_no_travel": False,
                },
            },
            {
                "id": "safe-slower",
                "distance_miles": 110.0,
                "summary": {
                    "no_travel_miles": 0.0,
                    "severe_miles": 0.0,
                    "high_miles": 20.0,
                    "average_risk": 0.8,
                    "duration_seconds": 6200,
                    "has_no_travel": False,
                },
            },
            {
                "id": "safe-lower-high",
                "distance_miles": 115.0,
                "summary": {
                    "no_travel_miles": 0.0,
                    "severe_miles": 0.0,
                    "high_miles": 10.0,
                    "average_risk": 0.9,
                    "duration_seconds": 6800,
                    "has_no_travel": False,
                },
            },
        ]
        ranked, rec = rank_routes(routes)
        assert [r["id"] for r in ranked] == ["safe-lower-high", "safe-slower", "fast-severe"]
        assert ranked[0]["code"] == "R1"
        assert ranked[0]["is_recommended"] is True
        assert rec["recommended_code"] == "R1"
        assert rec["fastest_code"] == "R3"
        assert "avoids ~10 est. severe miles" in rec["headline"]

    def test_unknown_weather_not_counted_as_low_and_excluded_from_recommendation(self) -> None:
        cps = [
            {"distance_miles": 0.0, **evaluate_checkpoint_risk(10, 0, 0, 40000).to_dict()},
            {"distance_miles": 25.0, **unknown_checkpoint_risk()},
            {"distance_miles": 50.0, **evaluate_checkpoint_risk(10, 0, 0, 40000).to_dict()},
        ]
        summary = summarize_route_risk(cps, 50.0, 3600)
        assert summary["unknown_miles"] == 25.0
        assert summary["low_miles"] == 25.0
        assert summary["is_incomplete"] is True
        assert summary["coverage"] == 0.5

        ranked, rec = rank_routes([{"id": "inc", "distance_miles": 50.0, "summary": summary}])
        assert ranked[0]["is_recommended"] is False
        assert rec["recommended_code"] is None
        assert rec["severity_status"] == "danger"

    def test_all_no_travel_routes_return_no_eligible_recommendation(self) -> None:
        routes = [
            {
                "id": "blocked-1",
                "distance_miles": 100.0,
                "summary": {
                    "no_travel_miles": 20.0,
                    "severe_miles": 10.0,
                    "high_miles": 0.0,
                    "unknown_miles": 0.0,
                    "is_incomplete": False,
                    "average_risk": 1.4,
                    "duration_seconds": 7200,
                    "has_no_travel": True,
                },
            },
            {
                "id": "blocked-2",
                "distance_miles": 110.0,
                "summary": {
                    "no_travel_miles": 45.0,
                    "severe_miles": 0.0,
                    "high_miles": 0.0,
                    "unknown_miles": 0.0,
                    "is_incomplete": False,
                    "average_risk": 2.0,
                    "duration_seconds": 6600,
                    "has_no_travel": True,
                },
            },
        ]
        ranked, rec = rank_routes(routes)
        assert all(not r["is_recommended"] for r in ranked)
        assert rec["recommended_code"] is None
        assert rec["severity_status"] == "danger"
        assert ranked[0]["role_title"] == "Lowest Exposure"

    def test_dynamic_subtitles_reflect_true_time_delta_and_total_miles(self) -> None:
        routes = [
            {
                "id": "r-safe-slower",
                "distance_miles": 392.0,
                "summary": {
                    "no_travel_miles": 0.0,
                    "severe_miles": 0.0,
                    "high_miles": 0.0,
                    "unknown_miles": 0.0,
                    "is_incomplete": False,
                    "average_risk": 0.1,
                    "duration_seconds": 7 * 3600 + 10 * 60,  # 7h 10m
                    "has_no_travel": False,
                },
            },
            {
                "id": "r-alt-faster",
                "distance_miles": 374.0,
                "summary": {
                    "no_travel_miles": 0.0,
                    "severe_miles": 0.0,
                    "high_miles": 100.0,
                    "unknown_miles": 0.0,
                    "is_incomplete": False,
                    "average_risk": 0.9,
                    "duration_seconds": 6 * 3600 + 52 * 60,  # 6h 52m (18 min faster)
                    "has_no_travel": False,
                },
            },
        ]
        ranked, _ = rank_routes(routes)
        assert ranked[0]["role_subtitle"] == "392 mi · Best safety tradeoff"
        assert ranked[1]["role_subtitle"] == "374 mi · 18 min faster than R1 · ~100 est. high mi"

    def test_compute_worst_stretch_finds_peak_contiguous_run(self) -> None:
        cps = [
            {
                "index": 1,
                "label": "Start",
                "distance_miles": 0.0,
                "eta_utc": "2026-12-08T11:00:00Z",
                "wind_mph": 12.0,
                "snow_in_hr": 0.0,
                **evaluate_checkpoint_risk(12, 0, 0, 42000).to_dict(),
            },
            {
                "index": 2,
                "label": "I-90 / Syracuse",
                "distance_miles": 275.0,
                "eta_utc": "2026-12-08T15:21:00Z",
                "wind_mph": 36.0,
                "snow_in_hr": 2.0,
                **evaluate_checkpoint_risk(36, 0, 2.0, 42000).to_dict(),
            },
            {
                "index": 3,
                "label": "I-90 / Rochester",
                "distance_miles": 350.0,
                "eta_utc": "2026-12-08T16:33:00Z",
                "wind_mph": 40.0,
                "snow_in_hr": 2.1,
                **evaluate_checkpoint_risk(40, 0, 2.1, 42000).to_dict(),
            },
        ]
        summary = summarize_route_risk(cps, 412.0, 23520)
        assert summary["load_override_count"] == 2
        ws = summary["worst_stretch"]
        assert ws is not None
        assert ws["checkpoint_index"] == 3
        assert ws["peak_label"] == "I-90 / Rochester"
        assert ws["start_label"] == "I-90 / Syracuse"
        assert ws["end_label"] == "I-90 / Rochester"
        assert ws["start_mile"] == 275.0
        assert ws["end_mile"] == 350.0

    def test_snow_precision_distinguishes_threshold_and_marks_detours(self) -> None:
        just_below = evaluate_checkpoint_risk(10.0, 0.0, 1.97, 30000)
        at_threshold = evaluate_checkpoint_risk(10.0, 0.0, 2.02, 30000)
        assert just_below.snow_level == RiskLevel.HIGH
        assert at_threshold.snow_level == RiskLevel.SEVERE
        assert any("1.97 in/hr" in r for r in just_below.reasons)
        assert any("2.02 in/hr" in r for r in at_threshold.reasons)

        ranked, _ = rank_routes(
            [
                {
                    "id": "direct",
                    "distance_miles": 10.0,
                    "summary": {
                        "severe_miles": 0.0,
                        "high_miles": 0.0,
                        "average_risk": 0.0,
                        "duration_seconds": 600,
                        "has_no_travel": False,
                    },
                },
                {
                    "id": "detour",
                    "distance_miles": 46.0,
                    "summary": {
                        "severe_miles": 0.0,
                        "high_miles": 0.0,
                        "average_risk": 0.0,
                        "duration_seconds": 4400,
                        "has_no_travel": False,
                    },
                },
            ]
        )
        assert "+36 mi detour" in ranked[1]["role_subtitle"]

    def test_all_severe_routes_never_marked_optimal_and_sets_dispatch_verdict(self) -> None:
        from routing.domain import extract_corridor_highways

        routes = [
            {
                "id": "r-fastest-still-severe",
                "distance_miles": 250.0,
                "summary": {
                    "no_travel_miles": 0.0,
                    "severe_miles": 45.0,
                    "high_miles": 20.0,
                    "unknown_miles": 0.0,
                    "is_incomplete": False,
                    "average_risk": 1.6,
                    "duration_seconds": 14400,
                    "has_no_travel": False,
                },
            },
            {
                "id": "r-slower-more-severe",
                "distance_miles": 280.0,
                "summary": {
                    "no_travel_miles": 0.0,
                    "severe_miles": 90.0,
                    "high_miles": 10.0,
                    "unknown_miles": 0.0,
                    "is_incomplete": False,
                    "average_risk": 2.0,
                    "duration_seconds": 16200,
                    "has_no_travel": False,
                },
            },
        ]
        ranked, rec = rank_routes(routes)
        assert rec["severity_status"] == "danger"
        assert rec["dispatch_verdict"] == "Hold / Delay"
        assert "consider delaying" in rec["headline"].lower()
        assert "Lowest exposure" in ranked[0]["role_subtitle"]

        hwys = extract_corridor_highways(
            [
                (28.0, "I-78 / MP 28"),
                (58.0, "I-80 / Stroudsburg"),
                (116.0, "I-81 / MP 194"),
                (240.0, "I-86 / Hornell"),
            ]
        )
        assert hwys == "I-78 / I-80 / I-81"

    def test_boundary_reason_text_preserves_decimals_across_thresholds(self) -> None:
        rain_no_travel = evaluate_checkpoint_risk(10.0, 1.004, 0.0, 15000.0)
        assert rain_no_travel.level == RiskLevel.NO_TRAVEL
        assert rain_no_travel.reasons == ["Rain 1.004 in/hr (No Travel)"]

        wind_severe = evaluate_checkpoint_risk(54.96, 0.0, 0.0, 15000.0)
        assert wind_severe.level == RiskLevel.SEVERE
        assert wind_severe.reasons == ["Wind 54.96 mph (Severe)"]

        snow_no_travel = evaluate_checkpoint_risk(10.0, 0.0, 3.004, 15000.0)
        assert snow_no_travel.level == RiskLevel.NO_TRAVEL
        assert snow_no_travel.reasons == ["Snow 3.004 in/hr (No Travel)"]

    def test_ranking_follows_brief_order_when_one_route_has_unknown_miles(self) -> None:
        routes = [
            {
                "id": "severe-200",
                "distance_miles": 300.0,
                "summary": {
                    "no_travel_miles": 0.0,
                    "severe_miles": 200.0,
                    "high_miles": 0.0,
                    "unknown_miles": 0.0,
                    "is_incomplete": False,
                    "average_risk": 2.0,
                    "duration_seconds": 18000,
                    "has_no_travel": False,
                },
            },
            {
                "id": "unknown-1",
                "distance_miles": 300.0,
                "summary": {
                    "no_travel_miles": 0.0,
                    "severe_miles": 0.0,
                    "high_miles": 0.0,
                    "unknown_miles": 1.0,
                    "is_incomplete": True,
                    "average_risk": 0.0,
                    "duration_seconds": 18000,
                    "has_no_travel": False,
                },
            },
        ]
        ranked, rec = rank_routes(routes)
        assert [r["id"] for r in ranked] == ["unknown-1", "severe-200"]
        assert ranked[0]["is_recommended"] is False
        assert rec["recommended_code"] is None
        assert rec["dispatch_verdict"] == "Verify forecast"
