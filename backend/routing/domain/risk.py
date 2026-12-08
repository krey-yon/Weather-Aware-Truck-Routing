from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum
from typing import Any

UNKNOWN_RISK_COLOR = "#94A3B8"


class RiskLevel(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def slug(self) -> str:
        return {
            RiskLevel.LOW: "low",
            RiskLevel.MODERATE: "moderate",
            RiskLevel.HIGH: "high",
            RiskLevel.SEVERE: "severe",
            RiskLevel.NO_TRAVEL: "no_travel",
        }[self]

    @property
    def label(self) -> str:
        return {
            RiskLevel.LOW: "Low",
            RiskLevel.MODERATE: "Moderate",
            RiskLevel.HIGH: "High",
            RiskLevel.SEVERE: "Severe",
            RiskLevel.NO_TRAVEL: "No Travel",
        }[self]

    @property
    def color(self) -> str:
        return {
            RiskLevel.LOW: "#7DD3FC",
            RiskLevel.MODERATE: "#3B6EF6",
            RiskLevel.HIGH: "#9333EA",
            RiskLevel.SEVERE: "#C93B3B",
            RiskLevel.NO_TRAVEL: "#475569",
        }[self]


@dataclass(frozen=True)
class CheckpointRiskEvaluation:
    level: RiskLevel
    wind_level: RiskLevel
    rain_level: RiskLevel
    snow_level: RiskLevel
    load_level: RiskLevel
    load_override_applied: bool
    reasons: list[str]

    def to_dict(self) -> dict[str, Any]:
        return {
            "risk_level": self.level.slug,
            "risk_label": self.level.label,
            "risk_score": int(self.level),
            "risk_color": self.level.color,
            "load_override_applied": self.load_override_applied,
            "reasons": self.reasons,
        }


def unknown_checkpoint_risk(reason: str | None = None) -> dict[str, Any]:
    return {
        "risk_level": "unknown",
        "risk_label": "Unknown",
        "risk_score": None,
        "risk_color": UNKNOWN_RISK_COLOR,
        "load_override_applied": False,
        "reasons": [reason or "Forecast unavailable for checkpoint ETA (Unknown, not Low)"],
    }


def classify_wind(wind_mph: float) -> RiskLevel:
    w = max(0.0, float(wind_mph))
    if w >= 55.0:
        return RiskLevel.NO_TRAVEL
    if w >= 45.0:
        return RiskLevel.SEVERE
    if w >= 35.0:
        return RiskLevel.HIGH
    if w >= 25.0:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


def classify_rain(rain_in_hr: float) -> RiskLevel:
    r = max(0.0, float(rain_in_hr))
    if r > 1.00:
        return RiskLevel.NO_TRAVEL
    if r >= 0.50:
        return RiskLevel.SEVERE
    if r >= 0.25:
        return RiskLevel.HIGH
    if r >= 0.10:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


def classify_snow(snow_in_hr: float) -> RiskLevel:
    s = max(0.0, float(snow_in_hr))
    if s > 3.0:
        return RiskLevel.NO_TRAVEL
    if s >= 2.0:
        return RiskLevel.SEVERE
    if s >= 1.0:
        return RiskLevel.HIGH
    if s >= 0.5:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


def classify_load_override(wind_mph: float, load_weight_lbs: float) -> tuple[RiskLevel, str | None]:
    w = max(0.0, float(wind_mph))
    weight = max(0.0, float(load_weight_lbs))
    if w >= 55.0:
        return RiskLevel.NO_TRAVEL, "Wind >= 55 mph -> No Travel for any load"
    if 45.0 <= w < 55.0 and weight > 30000.0:
        return (
            RiskLevel.NO_TRAVEL,
            f"Wind {w:.0f} mph + load {weight:,.0f} lb (> 30,000 lb) -> No Travel",
        )
    if 35.0 <= w < 45.0 and weight > 40000.0:
        return (
            RiskLevel.SEVERE,
            f"Wind {w:.0f} mph + load {weight:,.0f} lb (> 40,000 lb) -> Severe",
        )
    return RiskLevel.LOW, None


def _format_wind_reason_value(wind_mph: float) -> str:
    """Keep enough decimals so rounded display text never crosses a risk boundary."""
    w = max(0.0, float(wind_mph))
    rounded_int = round(w)
    for boundary in (25, 35, 45, 55):
        if w < boundary <= rounded_int:
            rounded_1 = round(w, 1)
            return f"{w:.2f}" if rounded_1 >= boundary else f"{w:.1f}"
    return f"{w:.0f}"


def _format_precip_reason_value(rate: float, thresholds: tuple[float, ...]) -> str:
    """Keep 3 decimals when 2-decimal rounding would hide a strict boundary crossing."""
    val = max(0.0, float(rate))
    rounded_2 = round(val, 2)
    for boundary in thresholds:
        if (val > boundary and rounded_2 <= boundary) or (val < boundary <= rounded_2):
            return f"{val:.3f}"
    return f"{val:.2f}"


def evaluate_checkpoint_risk(
    wind_mph: float,
    rain_in_hr: float,
    snow_in_hr: float,
    load_weight_lbs: float,
) -> CheckpointRiskEvaluation:
    wind_lvl = classify_wind(wind_mph)
    rain_lvl = classify_rain(rain_in_hr)
    snow_lvl = classify_snow(snow_in_hr)
    load_lvl, load_reason = classify_load_override(wind_mph, load_weight_lbs)

    base_max = max(wind_lvl, rain_lvl, snow_lvl)
    overall = max(base_max, load_lvl)
    load_override_applied = load_lvl > base_max or (
        load_reason is not None and load_lvl == overall and wind_lvl < load_lvl
    )

    reasons: list[str] = []
    if wind_lvl > RiskLevel.LOW:
        reasons.append(f"Wind {_format_wind_reason_value(wind_mph)} mph ({wind_lvl.label})")
    if rain_lvl > RiskLevel.LOW:
        rain_str = _format_precip_reason_value(rain_in_hr, (0.10, 0.25, 0.50, 1.00))
        reasons.append(f"Rain {rain_str} in/hr ({rain_lvl.label})")
    if snow_lvl > RiskLevel.LOW:
        snow_str = _format_precip_reason_value(snow_in_hr, (0.5, 1.0, 2.0, 3.0))
        reasons.append(f"Snow {snow_str} in/hr ({snow_lvl.label})")
    if load_reason is not None and load_lvl > wind_lvl:
        reasons.append(load_reason)
    if not reasons:
        reasons.append("Conditions within normal limits")

    return CheckpointRiskEvaluation(
        level=overall,
        wind_level=wind_lvl,
        rain_level=rain_lvl,
        snow_level=snow_lvl,
        load_level=load_lvl,
        load_override_applied=load_override_applied,
        reasons=reasons,
    )


def compute_voronoi_spans(distances: list[float], total_distance_miles: float) -> list[float]:
    if not distances:
        return []
    n = len(distances)
    if n == 1:
        return [max(0.0, float(total_distance_miles))]

    ordered = [max(0.0, float(d)) for d in distances]
    total = max(float(total_distance_miles), ordered[-1])
    spans: list[float] = []
    for i in range(n):
        if i == 0:
            left = 0.0
            right = (ordered[0] + ordered[1]) / 2.0
        elif i == n - 1:
            left = (ordered[n - 2] + ordered[n - 1]) / 2.0
            right = total
        else:
            left = (ordered[i - 1] + ordered[i]) / 2.0
            right = (ordered[i] + ordered[i + 1]) / 2.0
        spans.append(max(0.0, right - left))
    return spans


def compute_worst_stretch(checkpoints: list[dict[str, Any]]) -> dict[str, Any] | None:
    elevated = [
        cp
        for cp in checkpoints
        if cp.get("risk_score") is not None and int(cp["risk_score"]) >= int(RiskLevel.HIGH)
    ]
    if not elevated:
        return None

    peak_score = max(int(cp["risk_score"]) for cp in elevated)

    # Find contiguous runs of checkpoints at peak_score
    runs: list[list[dict[str, Any]]] = []
    current_run: list[dict[str, Any]] = []
    for cp in checkpoints:
        raw_score = cp.get("risk_score")
        if raw_score is not None and int(raw_score) == peak_score:
            current_run.append(cp)
        else:
            if current_run:
                runs.append(current_run)
                current_run = []
    if current_run:
        runs.append(current_run)

    if not runs:
        return None

    # Pick the longest contiguous stretch at peak severity
    best_run = max(
        runs,
        key=lambda run: (run[-1]["distance_miles"] - run[0]["distance_miles"], len(run)),
    )
    start_cp = best_run[0]
    end_cp = best_run[-1]
    peak_cp = max(
        best_run,
        key=lambda cp: (float(cp.get("wind_mph") or 0.0), float(cp.get("snow_in_hr") or 0.0)),
    )

    level = RiskLevel(peak_score)
    return {
        "checkpoint_index": peak_cp.get("index", 1),
        "peak_label": peak_cp.get("label", f"MP {round(peak_cp['distance_miles'])}"),
        "risk_level": peak_cp.get("risk_level", level.slug),
        "risk_label": peak_cp.get("risk_label", level.label),
        "risk_color": peak_cp.get("risk_color", level.color),
        "start_label": start_cp.get("label", f"MP {round(start_cp['distance_miles'])}"),
        "end_label": end_cp.get("label", f"MP {round(end_cp['distance_miles'])}"),
        "start_mile": start_cp["distance_miles"],
        "end_mile": end_cp["distance_miles"],
        "start_eta_utc": start_cp.get("eta_utc", ""),
        "end_eta_utc": end_cp.get("eta_utc", ""),
        "reasons": peak_cp.get("reasons", []),
    }


def summarize_route_risk(
    checkpoints: list[dict[str, Any]],
    total_distance_miles: float,
    duration_seconds: float,
) -> dict[str, Any]:
    distances = [float(cp["distance_miles"]) for cp in checkpoints]
    spans = compute_voronoi_spans(distances, total_distance_miles)

    bucket_miles = {level: 0.0 for level in RiskLevel}
    unknown_miles_raw = 0.0
    known_miles_raw = 0.0
    weighted_sum = 0.0
    total_span = sum(spans)
    max_score = 0

    for cp, span in zip(checkpoints, spans, strict=True):
        raw_score = cp.get("risk_score")
        if raw_score is None or cp.get("risk_level") == "unknown":
            unknown_miles_raw += span
            continue
        score = int(raw_score)
        level = RiskLevel(score)
        bucket_miles[level] += span
        known_miles_raw += span
        weighted_sum += score * span
        if score > max_score:
            max_score = score

    avg_risk = (weighted_sum / known_miles_raw) if known_miles_raw > 0 else 0.0
    coverage = (known_miles_raw / total_span) if total_span > 0 else 0.0

    no_travel_miles = round(bucket_miles[RiskLevel.NO_TRAVEL], 1)
    severe_miles = round(bucket_miles[RiskLevel.SEVERE], 1)
    high_miles = round(bucket_miles[RiskLevel.HIGH], 1)
    moderate_miles = round(bucket_miles[RiskLevel.MODERATE], 1)
    low_miles = round(bucket_miles[RiskLevel.LOW], 1)
    unknown_miles = round(unknown_miles_raw, 1)
    load_override_count = sum(1 for cp in checkpoints if cp.get("load_override_applied"))

    return {
        "no_travel_miles": no_travel_miles,
        "severe_miles": severe_miles,
        "high_miles": high_miles,
        "moderate_miles": moderate_miles,
        "low_miles": low_miles,
        "unknown_miles": unknown_miles,
        "coverage": round(coverage, 3),
        "is_incomplete": unknown_miles_raw > 0.0,
        "average_risk": round(avg_risk, 3),
        "max_risk_score": max_score,
        "max_risk_level": RiskLevel(max_score).slug if known_miles_raw > 0 else "unknown",
        "has_no_travel": bucket_miles[RiskLevel.NO_TRAVEL] > 0.0,
        "load_override_count": load_override_count,
        "duration_seconds": round(float(duration_seconds)),
        "worst_stretch": compute_worst_stretch(checkpoints),
    }


def _format_duration_compact(seconds: float) -> str:
    total_minutes = max(1, round(seconds / 60))
    hours = total_minutes // 60
    minutes = total_minutes % 60
    if hours == 0:
        return f"{minutes}m"
    return f"{hours}h {minutes:02d}m"


def rank_routes(routes: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    if not routes:
        return [], {
            "recommended_code": None,
            "fastest_code": None,
            "severity_status": "unknown",
            "dispatch_verdict": "No routes",
            "headline": "No routes available",
            "subheadline": "Adjust origin or destination and calculate again.",
        }

    def sort_key(r: dict[str, Any]) -> tuple[bool, float, float, float, float, float, bool, float]:
        s = r["summary"]
        return (
            bool(s.get("has_no_travel", False)),
            round(float(s.get("no_travel_miles", 0.0)), 2),
            round(float(s["severe_miles"]), 2),
            round(float(s["high_miles"]), 2),
            round(float(s["average_risk"]), 4),
            round(float(s["duration_seconds"]), 1),
            bool(s.get("is_incomplete", False)),
            round(float(s.get("unknown_miles", 0.0)), 2),
        )

    ranked = sorted(routes, key=sort_key)
    eligible = [
        r
        for r in ranked
        if not r["summary"].get("has_no_travel", False) and not r["summary"].get("is_incomplete", False)
    ]

    fastest_pool = eligible if eligible else ranked
    fastest = min(fastest_pool, key=lambda r: float(r["summary"]["duration_seconds"]))
    fastest_id = fastest["id"]

    lead_summary = ranked[0]["summary"]
    has_eligible = not bool(lead_summary.get("has_no_travel", False)) and not bool(
        lead_summary.get("is_incomplete", False)
    )
    lead_dur_sec = float(ranked[0]["summary"]["duration_seconds"])
    lead_severe = float(ranked[0]["summary"].get("severe_miles", 0.0))
    lead_high = float(ranked[0]["summary"].get("high_miles", 0.0))
    fast_miles_ref = float(fastest["distance_miles"])

    for idx, route in enumerate(ranked):
        code = f"R{idx + 1}"
        route["code"] = code
        route["is_recommended"] = has_eligible and idx == 0
        route["is_fastest"] = route["id"] == fastest_id

        s = route["summary"]
        total_mi = round(float(route["distance_miles"]))
        detour_extra_mi = round(float(route["distance_miles"]) - fast_miles_ref)
        is_large_detour = (
            route["id"] != fastest_id
            and fast_miles_ref > 0.0
            and float(route["distance_miles"]) > fast_miles_ref * 1.5
            and detour_extra_mi >= 5
        )
        detour_suffix = f" · +{detour_extra_mi} mi detour" if is_large_detour else ""

        if has_eligible and idx == 0:
            route["role_title"] = "Recommended"
            if lead_severe > 0:
                route["role_subtitle"] = (
                    f"{total_mi} mi · Lowest exposure (~{lead_severe:.0f} severe mi){detour_suffix}"
                )
            else:
                route["role_subtitle"] = (
                    f"{total_mi} mi · Fastest & lowest risk"
                    if route["id"] == fastest_id
                    else f"{total_mi} mi · Best safety tradeoff{detour_suffix}"
                )
            route["badge_color"] = "#1D5FD1"
        elif not has_eligible and idx == 0:
            route["role_title"] = "Lowest Exposure"
            route["role_subtitle"] = (
                f"{total_mi} mi · Blocked by weather rule{detour_suffix}"
                if s.get("has_no_travel")
                else f"{total_mi} mi · Incomplete weather forecast{detour_suffix}"
            )
            route["badge_color"] = "#475569"
        else:
            delta_vs_r1 = round((float(s["duration_seconds"]) - lead_dur_sec) / 60)
            if delta_vs_r1 < 0:
                time_phrase = f"{abs(delta_vs_r1)} min faster than R1"
            elif delta_vs_r1 > 0:
                time_phrase = f"{delta_vs_r1} min slower than R1"
            else:
                time_phrase = "Same time as R1"

            no_travel_mi = float(s.get("no_travel_miles", 0.0))
            sev_mi = float(s.get("severe_miles", 0.0))
            high_mi = float(s.get("high_miles", 0.0))
            unk_mi = float(s.get("unknown_miles", 0.0))

            if no_travel_mi > 0:
                hazard_phrase = f"~{no_travel_mi:.0f} est. no-travel mi"
            elif sev_mi > 0:
                hazard_phrase = f"~{sev_mi:.0f} est. severe mi"
            elif high_mi > 0:
                hazard_phrase = f"~{high_mi:.0f} est. high mi"
            elif s.get("is_incomplete"):
                hazard_phrase = f"~{unk_mi:.0f} mi unmeasured"
            else:
                hazard_phrase = "0 severe / 0 high mi"

            route["role_subtitle"] = (
                f"{total_mi} mi{detour_suffix} · {time_phrase} · {hazard_phrase}"
            )
            if route["id"] == fastest_id:
                route["role_title"] = "Fastest"
                route["badge_color"] = "#7C3AED"
            else:
                route["role_title"] = "Alternate"
                route["badge_color"] = "#16A34A" if idx == 1 else "#7C3AED"

    lead = ranked[0]
    lead_summary = lead["summary"]
    fast_summary = fastest["summary"]

    lead_dur_str = _format_duration_compact(lead_summary["duration_seconds"])
    fast_dur_str = _format_duration_compact(fast_summary["duration_seconds"])
    delta_min = max(
        0, round((lead_summary["duration_seconds"] - fast_summary["duration_seconds"]) / 60)
    )

    if not has_eligible:
        severity_status = "danger"
        if all(r["summary"].get("has_no_travel", False) for r in ranked):
            dispatch_verdict = "Don't roll yet"
            headline = (
                f"No eligible recommendation — all corridors hit No-Travel rule "
                f"(~{lead_summary['no_travel_miles']:.0f} est. mi on {lead['code']})"
            )
            subheadline = (
                "Weather/load thresholds exceed safe travel limits on every route. "
                "Delay departure or adjust payload before dispatching."
            )
        else:
            dispatch_verdict = "Verify forecast"
            headline = "No confident recommendation — incomplete weather coverage"
            subheadline = (
                f"{lead['code']} has ~{lead_summary.get('unknown_miles', 0.0):.0f} unmeasured weather miles "
                "outside the forecast horizon."
            )
        recommendation = {
            "recommended_code": None,
            "fastest_code": fastest["code"],
            "severity_status": severity_status,
            "dispatch_verdict": dispatch_verdict,
            "headline": headline,
            "subheadline": subheadline,
            "delta_minutes": delta_min,
        }
        return ranked, recommendation

    if lead_severe > 0:
        severity_status = "danger"
        dispatch_verdict = "Hold / Delay"
        headline = (
            f"All routes hit severe weather (~{lead_severe:.0f} est. mi on {lead['code']}) "
            "— consider delaying"
        )
        subheadline = (
            f"Lowest exposure is {lead['code']} ({lead_dur_str}), "
            "but severe weather remains on every corridor."
        )
    elif lead["id"] == fastest_id:
        severity_status = "optimal"
        dispatch_verdict = "Go now" if lead_high == 0 else "Go · Caution"
        if lead_high > 0:
            headline = f"Fastest route has lowest risk ({lead_dur_str} · ~{lead_high:.0f} high mi)"
        else:
            headline = f"Fastest route is also safest ({lead_dur_str})"
        subheadline = (
            f"{lead['code']} has ~{lead_summary['severe_miles']:.0f} est. severe mi and "
            f"~{lead_summary['high_miles']:.0f} est. high mi across {lead['distance_miles']:.0f} total miles."
        )
    else:
        severity_status = "recommended"
        dispatch_verdict = "Go now" if lead_high == 0 else "Go · Caution"
        avoided_severe = max(0.0, fast_summary["severe_miles"] - lead_summary["severe_miles"])
        avoided_high = max(0.0, fast_summary["high_miles"] - lead_summary["high_miles"])

        if avoided_severe > 0:
            avoid_phrase = f"avoids ~{avoided_severe:.0f} est. severe miles"
        elif avoided_high > 0:
            avoid_phrase = f"avoids ~{avoided_high:.0f} est. high-risk miles"
        else:
            avoid_phrase = "lowers overall corridor weather risk"

        headline = f"{delta_min} min longer · {avoid_phrase}"
        subheadline = (
            f"Recommended route vs. fastest ({lead_dur_str} vs. {fast_dur_str}), "
            f"with ~{lead_summary['severe_miles']:.0f} est. severe miles."
        )

    recommendation = {
        "recommended_code": lead["code"],
        "fastest_code": fastest["code"],
        "severity_status": severity_status,
        "dispatch_verdict": dispatch_verdict,
        "headline": headline,
        "subheadline": subheadline,
        "delta_minutes": delta_min,
    }
    return ranked, recommendation
