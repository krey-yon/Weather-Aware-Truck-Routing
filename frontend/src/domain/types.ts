export type RiskSlug = "low" | "moderate" | "high" | "severe" | "no_travel" | "unknown";
export type CheckpointInterval = 10 | 25 | 50;
export type DataMode = "demo" | "live";

export type RouteId = string & { readonly __brand: "RouteId" };
export type PresetLaneId = string & { readonly __brand: "PresetLaneId" };

export function asRouteId(id: string): RouteId {
  return id as RouteId;
}

export function asPresetLaneId(id: string): PresetLaneId {
  return id as PresetLaneId;
}

export interface LocationValue {
  name: string;
  label?: string;
  lng?: number;
  lat?: number;
}

export interface ResolvedLocation {
  name: string;
  label?: string;
  lng: number;
  lat: number;
}

export interface PaginationMeta {
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
  has_more: boolean;
}

export interface GeocodeResult {
  name: string;
  label: string;
  subtitle?: string;
  place_type?: string;
  lng: number;
  lat: number;
}

export interface LocationSearchResponse {
  results: GeocodeResult[];
  pagination?: PaginationMeta;
}

export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "GEOCODING_FAILED"
  | "UPSTREAM_UNAVAILABLE"
  | "IDEMPOTENCY_KEY_REUSED"
  | "IDEMPOTENCY_IN_PROGRESS"
  | "METHOD_NOT_ALLOWED"
  | "NOT_FOUND"
  | "INTERNAL_ERROR"
  | "INVALID_RESPONSE"
  | "NETWORK_ERROR";

export interface ApiErrorEnvelope {
  error: {
    code: ApiErrorCode | string;
    message: string;
    details?: unknown;
    hint?: string;
  };
}

export interface Checkpoint {
  index: number;
  label: string;
  lng: number;
  lat: number;
  distance_miles: number;
  eta_utc: string;
  elapsed_seconds: number;
  wind_mph: number | null;
  wind_dir: string;
  rain_in_hr: number | null;
  snow_in_hr: number | null;
  temp_f: number | null;
  weather_is_estimate?: boolean;
  risk_level: RiskSlug;
  risk_label: string;
  risk_score: number | null;
  risk_color: string;
  load_override_applied: boolean;
  reasons: string[];
}

export interface WorstStretch {
  checkpoint_index: number;
  peak_label?: string;
  risk_level: RiskSlug;
  risk_label: string;
  risk_color: string;
  start_label: string;
  end_label: string;
  start_mile: number;
  end_mile: number;
  start_eta_utc: string;
  end_eta_utc: string;
  reasons: string[];
}

export interface RouteSummary {
  no_travel_miles: number;
  severe_miles: number;
  high_miles: number;
  moderate_miles: number;
  low_miles: number;
  unknown_miles?: number;
  coverage?: number;
  is_incomplete?: boolean;
  average_risk: number;
  max_risk_score: number;
  max_risk_level: RiskSlug;
  has_no_travel: boolean;
  load_override_count?: number;
  duration_seconds: number;
  worst_stretch?: WorstStretch | null;
}

export interface RouteSegmentProperties {
  risk_level: RiskSlug;
  risk_score: number;
  color: string;
  checkpoint_index: number;
}

export type LocationSelection =
  | { status: "verified"; location: ResolvedLocation }
  | { status: "unverified"; name: string };

export interface AnalysisError {
  message: string;
  code?: string;
  hint?: string;
}

export type AnalysisQueryState =
  | { status: "loading"; data: null }
  | { status: "error"; error: AnalysisError; data: AnalyzeRoutesResponse | null }
  | { status: "ready"; data: AnalyzeRoutesResponse; isRefreshing: boolean };

export interface RouteOption {
  id: RouteId;
  code: string;
  is_recommended: boolean;
  is_fastest: boolean;
  role_title: string;
  role_subtitle: string;
  badge_color: string;
  distance_miles: number;
  duration_seconds: number;
  route_id?: string;
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
  segments_geojson: {
    type: "FeatureCollection";
    features: Array<{
      type: "Feature";
      properties: RouteSegmentProperties;
      geometry: {
        type: "LineString";
        coordinates: [number, number][];
      };
    }>;
  };
  checkpoints: Checkpoint[];
  summary: RouteSummary;
  corridor_highways?: string;
  truck_warning?: string | null;
}

export interface RecommendationBannerData {
  recommended_code: string | null;
  fastest_code?: string | null;
  severity_status: "recommended" | "optimal" | "danger" | "unknown";
  dispatch_verdict?: string;
  headline: string;
  subheadline: string;
  delta_minutes?: number;
}

// [lng, lat, intensity, risk_score, wind_mph, snow_in_hr, rain_in_hr]
export type HeatmapPointTuple = [number, number, number, number, number, number, number];

export interface HeatmapFrame {
  hour_offset: number;
  timestamp_utc: string;
  points: HeatmapPointTuple[];
}

export interface AnalyzeRoutesResponse {
  mode: DataMode;
  rules_version?: string;
  routing_disclaimer?: string;
  routes_requested?: number;
  routes_returned?: number;
  origin: ResolvedLocation;
  destination: ResolvedLocation;
  departure_utc: string;
  load_weight_lbs: number;
  interval_miles: CheckpointInterval;
  recommendation: RecommendationBannerData;
  routes: RouteOption[];
  heatmap_frames: HeatmapFrame[];
}

export interface AnalyzeRoutesPayload {
  origin: LocationValue | string;
  destination: LocationValue | string;
  departure_time: string;
  load_weight_lbs: number;
  interval_miles: CheckpointInterval;
  mode: DataMode;
}
