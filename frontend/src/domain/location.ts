import type { CheckpointInterval, DataMode, LocationSelection, LocationValue } from "./types";

export const INITIAL_ORIGIN: LocationValue = {
  name: "Trenton, NJ",
  lng: -74.7429,
  lat: 40.2171,
};

export const INITIAL_DESTINATION: LocationValue = {
  name: "Buffalo, NY",
  lng: -78.8784,
  lat: 42.8864,
};

// Dec 8, 06:00 ET (EST = UTC-5) -> 11:00Z storm replay window
export const DEMO_DEPARTURE_UTC = "2026-12-08T11:00:00.000Z";
export const INITIAL_DEPARTURE_UTC = DEMO_DEPARTURE_UTC;

export function getDefaultLiveDepartureUtc(now: Date = new Date()): string {
  const nextHour = new Date(now.getTime());
  nextHour.setUTCMinutes(0, 0, 0);
  nextHour.setUTCHours(nextHour.getUTCHours() + 1);
  return nextHour.toISOString();
}

export function isVerifiedLocation(loc: LocationValue): boolean {
  return Boolean(
    loc.name.trim() &&
      typeof loc.lat === "number" &&
      typeof loc.lng === "number" &&
      Number.isFinite(loc.lat) &&
      Number.isFinite(loc.lng),
  );
}

export function classifyLocation(loc: LocationValue): LocationSelection {
  if (
    loc.name.trim() &&
    typeof loc.lat === "number" &&
    typeof loc.lng === "number" &&
    Number.isFinite(loc.lat) &&
    Number.isFinite(loc.lng)
  ) {
    return {
      status: "verified",
      location: {
        name: loc.name,
        label: loc.label,
        lng: loc.lng,
        lat: loc.lat,
      },
    };
  }
  return { status: "unverified", name: loc.name.trim() };
}

export function isDefaultDemoCorridor(orig: LocationValue, dest: LocationValue): boolean {
  const o = orig.name.trim().toLowerCase();
  const d = dest.name.trim().toLowerCase();
  return (
    (o === "trenton, nj" && d === "buffalo, ny") ||
    (o === "buffalo, ny" && d === "trenton, nj")
  );
}

export function resolveModeForLocations(
  orig: LocationValue,
  dest: LocationValue,
  currentMode: DataMode,
  requestedMode?: DataMode,
): DataMode {
  const baseMode = requestedMode ?? currentMode;
  if (requestedMode === undefined && baseMode === "demo" && !isDefaultDemoCorridor(orig, dest)) {
    return "live";
  }
  return baseMode;
}

export function areSameLocation(a: LocationValue, b: LocationValue): boolean {
  if (
    typeof a.lat === "number" &&
    typeof a.lng === "number" &&
    typeof b.lat === "number" &&
    typeof b.lng === "number" &&
    Number.isFinite(a.lat) &&
    Number.isFinite(a.lng) &&
    Number.isFinite(b.lat) &&
    Number.isFinite(b.lng)
  ) {
    // Compare coordinates within ~0.5 miles (approx 0.007 deg)
    const dLat = a.lat - b.lat;
    const dLng = a.lng - b.lng;
    return Math.hypot(dLat, dLng) < 0.007;
  }
  const aName = a.name.trim().toLowerCase();
  const bName = b.name.trim().toLowerCase();
  return Boolean(aName && bName && aName === bName);
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function validateLiveDepartureWindow(
  isoUtc: string,
  now: Date = new Date(),
): string | null {
  const depMs = Date.parse(isoUtc);
  if (!Number.isFinite(depMs)) {
    return "Enter a valid departure date and time.";
  }
  const earliest = now.getTime() - 1 * MS_PER_DAY;
  const latest = now.getTime() + 14 * MS_PER_DAY;
  if (depMs < earliest || depMs > latest) {
    return "Live forecasts cover 1 day ago through 14 days ahead — adjust date or switch to Demo data.";
  }
  return null;
}

export interface UrlTripState {
  mode?: DataMode;
  origin?: LocationValue;
  destination?: LocationValue;
  departureUtc?: string;
  loadWeightLbs?: number;
  intervalMiles?: CheckpointInterval;
}

function parseUrlLocation(
  params: URLSearchParams,
  nameKey: string,
  latKey: string,
  lngKey: string,
): LocationValue | undefined {
  const name = params.get(nameKey)?.trim();
  const latRaw = params.get(latKey);
  const lngRaw = params.get(lngKey);
  if (!name || latRaw === null || lngRaw === null) return undefined;
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return undefined;
  }
  return { name, lat, lng };
}

export function parseUrlTripState(search: string): UrlTripState {
  const params = new URLSearchParams(search);
  const state: UrlTripState = {};

  const modeRaw = params.get("mode");
  if (modeRaw === "demo" || modeRaw === "live") {
    state.mode = modeRaw;
  }

  const origin = parseUrlLocation(params, "o", "olat", "olng");
  if (origin) state.origin = origin;

  const destination = parseUrlLocation(params, "d", "dlat", "dlng");
  if (destination) state.destination = destination;

  const depRaw = params.get("dep");
  if (depRaw && Number.isFinite(Date.parse(depRaw))) {
    state.departureUtc = new Date(Date.parse(depRaw)).toISOString();
  }

  const lbRaw = params.get("lb");
  if (lbRaw !== null) {
    const lbs = Number(lbRaw);
    if (Number.isInteger(lbs) && lbs >= 0 && lbs <= 200000) {
      state.loadWeightLbs = lbs;
    }
  }

  const intRaw = Number(params.get("int"));
  if (intRaw === 10 || intRaw === 25 || intRaw === 50) {
    state.intervalMiles = intRaw;
  }

  return state;
}

export function buildUrlTripSearch(state: {
  mode: DataMode;
  origin: LocationValue;
  destination: LocationValue;
  departureUtc: string;
  loadWeightLbs: number;
  intervalMiles: CheckpointInterval;
}): string {
  const params = new URLSearchParams();
  params.set("mode", state.mode);
  if (isVerifiedLocation(state.origin)) {
    params.set("o", state.origin.name);
    params.set("olat", state.origin.lat!.toFixed(5));
    params.set("olng", state.origin.lng!.toFixed(5));
  }
  if (isVerifiedLocation(state.destination)) {
    params.set("d", state.destination.name);
    params.set("dlat", state.destination.lat!.toFixed(5));
    params.set("dlng", state.destination.lng!.toFixed(5));
  }
  params.set("dep", state.departureUtc);
  params.set("lb", String(Math.round(state.loadWeightLbs)));
  params.set("int", String(state.intervalMiles));
  return `?${params.toString()}`;
}
