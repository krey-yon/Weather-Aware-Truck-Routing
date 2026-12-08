import type { Checkpoint, RiskSlug } from "./types";

export type RiskGuidanceTone =
  | "low"
  | "ice"
  | "moderate"
  | "high"
  | "severe"
  | "no_travel"
  | "unknown";

export interface RiskGuidance {
  text: string;
  tone: RiskGuidanceTone;
  detail: string;
}

function formatCheckpointRawDetail(cp: Checkpoint): string {
  const rawReasons = cp.reasons.filter((r) => r !== "Conditions within normal limits");
  if (rawReasons.length > 0) {
    return rawReasons.join(" · ");
  }

  const parts: string[] = [];
  if (cp.temp_f !== null) {
    parts.push(`${Math.round(cp.temp_f)}°F`);
  }
  if (cp.snow_in_hr !== null && cp.snow_in_hr > 0) {
    parts.push(`Snow ${cp.snow_in_hr.toFixed(2)} in/hr`);
  }
  if (cp.rain_in_hr !== null && cp.rain_in_hr > 0) {
    parts.push(`Rain ${cp.rain_in_hr.toFixed(2)} in/hr`);
  }
  if (cp.wind_mph !== null) {
    const dir = cp.wind_dir ? `${cp.wind_dir} ` : "";
    parts.push(`Wind ${dir}${Math.round(cp.wind_mph)} mph`);
  }
  return parts.join(" · ");
}

function classifyCheckpointGuidance(cp: Checkpoint): {
  text: string;
  tone: RiskGuidanceTone;
} {
  const snow = cp.snow_in_hr ?? 0;
  const rain = cp.rain_in_hr ?? 0;
  const wind = cp.wind_mph ?? 0;

  switch (cp.risk_level) {
    case "unknown":
      return { text: "Unverified · check NWS", tone: "unknown" };

    case "no_travel": {
      if (cp.load_override_applied) {
        return { text: "Do not travel · load wind limit", tone: "no_travel" };
      }
      if (snow >= 3.0) {
        return { text: "Do not travel · whiteout", tone: "no_travel" };
      }
      if (wind >= 55) {
        return { text: "Do not travel · extreme wind", tone: "no_travel" };
      }
      if (rain >= 1.0) {
        return { text: "Do not travel · flood hazard", tone: "no_travel" };
      }
      return { text: "Do not travel · delay departure", tone: "no_travel" };
    }

    case "severe": {
      const hasSevereSnow = snow >= 2.0;
      const hasSevereWind = wind >= 45;
      const hasSevereRain = rain >= 0.5;
      if (hasSevereSnow && cp.load_override_applied) {
        return { text: "Whiteout + rollover risk", tone: "severe" };
      }
      if (cp.load_override_applied) {
        return { text: "Rollover risk (>40k lb)", tone: "severe" };
      }
      if (hasSevereSnow && hasSevereWind) {
        return { text: "Blizzard · seek shelter", tone: "severe" };
      }
      if (hasSevereSnow) {
        return { text: "Whiteout · seek shelter", tone: "severe" };
      }
      if (hasSevereWind) {
        return { text: "Severe crosswind · park", tone: "severe" };
      }
      if (hasSevereRain) {
        return { text: "Flooding risk · seek shelter", tone: "severe" };
      }
      return { text: "Severe hazard · seek shelter", tone: "severe" };
    }

    case "high": {
      const hasHighSnow = snow >= 1.0;
      const hasHighWind = wind >= 35;
      const hasHighRain = rain >= 0.25;
      if (hasHighSnow && hasHighWind) {
        return { text: "Blowing snow · slow down", tone: "high" };
      }
      if (hasHighRain && hasHighWind) {
        return { text: "Heavy rain + crosswind", tone: "high" };
      }
      if (hasHighSnow) {
        return { text: "Low visibility · slow down", tone: "high" };
      }
      if (hasHighWind) {
        return { text: "High crosswind · caution", tone: "high" };
      }
      if (hasHighRain) {
        return { text: "Hydroplane risk · slow down", tone: "high" };
      }
      return { text: "High hazard · slow down", tone: "high" };
    }

    case "moderate": {
      const hasModSnow = snow >= 0.5;
      const hasModWind = wind >= 25;
      const hasModRain = rain >= 0.1;
      if (hasModSnow && hasModWind) {
        return { text: "Snow + crosswind · slow", tone: "moderate" };
      }
      if (hasModRain && hasModWind) {
        return { text: "Rain + crosswind · slow", tone: "moderate" };
      }
      if (hasModSnow) {
        return { text: "Steady snow · reduce speed", tone: "moderate" };
      }
      if (hasModWind) {
        return { text: "Moderate crosswind", tone: "moderate" };
      }
      if (hasModRain) {
        return { text: "Steady rain · reduce speed", tone: "moderate" };
      }
      return { text: "Moderate weather · caution", tone: "moderate" };
    }

    case "low": {
      const freezing = cp.temp_f !== null && cp.temp_f <= 32;
      if (rain > 0 && freezing) {
        return { text: "Black ice alert (≤32°F)", tone: "ice" };
      }
      if (snow > 0 && freezing) {
        return { text: "Light snow · slick spots", tone: "ice" };
      }
      if (snow > 0) {
        return { text: "Wet roads · light snow", tone: "low" };
      }
      if (rain > 0) {
        return { text: "Wet pavement", tone: "low" };
      }
      if (freezing) {
        return { text: "Watch bridges (≤32°F)", tone: "ice" };
      }
      if (wind >= 15) {
        return { text: "Minor crosswind", tone: "low" };
      }
      return { text: "Normal highway run", tone: "low" };
    }
  }
}

/**
 * Returns Driver / Dispatch Guidance (Option C) for a route checkpoint,
 * along with semantic tone styling and a raw numeric detail string for tooltips.
 */
export function getCheckpointRiskGuidance(cp: Checkpoint): RiskGuidance {
  const { text, tone } = classifyCheckpointGuidance(cp);
  const rawDetail = formatCheckpointRawDetail(cp);
  const baseDetail = cp.risk_level === "unknown" ? "Unverified · check NWS before dispatch" : text;
  return {
    text,
    tone,
    detail: rawDetail ? `${baseDetail} — ${rawDetail}` : baseDetail,
  };
}

export const RISK_LEGEND_ITEMS: Array<{
  slug: RiskSlug;
  label: string;
  description: string;
  color: string;
}> = [
  {
    slug: "low",
    label: "Low",
    description: "minimal weather impact",
    color: "#7DD3FC",
  },
  {
    slug: "moderate",
    label: "Moderate",
    description: "light rain/snow or 25–34 mph winds",
    color: "#3B6EF6",
  },
  {
    slug: "high",
    label: "High",
    description: "heavy rain/snow or 35–44 mph winds",
    color: "#9333EA",
  },
  {
    slug: "severe",
    label: "Severe",
    description: "storm hazard or load rule",
    color: "#C93B3B",
  },
  {
    slug: "no_travel",
    label: "No travel",
    description: "extreme weather or load limit",
    color: "#475569",
  },
];

export function getRiskColor(slug: RiskSlug): string {
  switch (slug) {
    case "low":
      return "#7DD3FC";
    case "moderate":
      return "#3B6EF6";
    case "high":
      return "#9333EA";
    case "severe":
      return "#C93B3B";
    case "no_travel":
      return "#475569";
    case "unknown":
      return "#94A3B8";
  }
}

export function isElevatedRisk(slug: RiskSlug): boolean {
  return slug === "high" || slug === "severe" || slug === "no_travel";
}
