import type {
  AnalyzeRoutesPayload,
  AnalyzeRoutesResponse,
  ApiErrorEnvelope,
  GeocodeResult,
} from "../domain";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  hint?: string;
  details?: unknown;

  constructor(
    message: string,
    status: number,
    code?: string,
    hint?: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.hint = hint;
    this.details = details;
  }
}

export interface RouteWeatherAPI {
  searchLocations(query: string, signal?: AbortSignal): Promise<GeocodeResult[]>;
  analyzeRoutes(
    payload: AnalyzeRoutesPayload,
    signal?: AbortSignal,
  ): Promise<AnalyzeRoutesResponse>;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isGeocodeResult(item: unknown): item is GeocodeResult {
  if (!isObjectRecord(item)) return false;
  return (
    typeof item.label === "string" &&
    typeof item.name === "string" &&
    typeof item.lng === "number" &&
    Number.isFinite(item.lng) &&
    item.lng >= -180 &&
    item.lng <= 180 &&
    typeof item.lat === "number" &&
    Number.isFinite(item.lat) &&
    item.lat >= -90 &&
    item.lat <= 90
  );
}

function isValidRouteOption(route: unknown): boolean {
  if (!isObjectRecord(route)) return false;
  return (
    typeof route.id === "string" &&
    typeof route.code === "string" &&
    typeof route.distance_miles === "number" &&
    Number.isFinite(route.distance_miles) &&
    typeof route.duration_seconds === "number" &&
    Number.isFinite(route.duration_seconds) &&
    isObjectRecord(route.summary) &&
    isObjectRecord(route.geometry) &&
    Array.isArray(route.geometry.coordinates) &&
    Array.isArray(route.checkpoints)
  );
}

function assertAnalyzeRoutesResponse(
  body: unknown,
  status: number,
): AnalyzeRoutesResponse {
  if (
    !isObjectRecord(body) ||
    !Array.isArray(body.routes) ||
    body.routes.length === 0 ||
    !body.routes.every(isValidRouteOption) ||
    !Array.isArray(body.heatmap_frames) ||
    !isObjectRecord(body.recommendation) ||
    typeof body.recommendation.headline !== "string" ||
    !isObjectRecord(body.origin) ||
    typeof body.origin.name !== "string" ||
    !body.origin.name.trim() ||
    !isObjectRecord(body.destination) ||
    typeof body.destination.name !== "string" ||
    !body.destination.name.trim()
  ) {
    throw new ApiError(
      "Received malformed route analysis response from server.",
      status,
      "INVALID_RESPONSE",
    );
  }
  return body as unknown as AnalyzeRoutesResponse;
}

function parseApiError(
  body: unknown,
  status: number,
  fallbackMessage: string,
): ApiError {
  if (isObjectRecord(body)) {
    const nested = body.error;
    if (isObjectRecord(nested) && typeof nested.message === "string") {
      const env = body as unknown as ApiErrorEnvelope;
      return new ApiError(
        env.error.message,
        status,
        typeof env.error.code === "string" ? env.error.code : undefined,
        typeof env.error.hint === "string" ? env.error.hint : undefined,
        env.error.details,
      );
    }
    if (typeof body.error === "string") {
      return new ApiError(
        body.error,
        status,
        typeof body.code === "string" ? body.code : undefined,
        typeof body.hint === "string" ? body.hint : undefined,
        body.details,
      );
    }
  }
  const suffix = status ? ` (HTTP ${status})` : "";
  return new ApiError(`${fallbackMessage.replace(/\.$/, "")}${suffix}.`, status);
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const externalSignal = init.signal;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      throw new ApiError(
        "Request timed out waiting for routing service. Try again or switch to Demo data.",
        504,
        "TIMEOUT",
      );
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export async function searchLocations(
  query: string,
  signal?: AbortSignal,
): Promise<GeocodeResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const resp = await fetchWithTimeout(
    apiUrl(`/api/locations/?q=${encodeURIComponent(trimmed)}&page=1&page_size=6`),
    { signal },
    12_000,
  );
  const body = await resp.json().catch(() => null);
  if (!resp.ok) {
    throw parseApiError(body, resp.status, "Location search unavailable.");
  }
  if (!isObjectRecord(body) || !Array.isArray(body.results)) {
    throw new ApiError(
      "Malformed location search response.",
      resp.status,
      "INVALID_RESPONSE",
    );
  }
  return body.results.filter(isGeocodeResult);
}

export async function analyzeRoutes(
  payload: AnalyzeRoutesPayload,
  signal?: AbortSignal,
): Promise<AnalyzeRoutesResponse> {
  const resp = await fetchWithTimeout(
    apiUrl("/api/route-analyses/"),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    },
    45_000,
  );
  const body = await resp.json().catch(() => null);
  if (!resp.ok) {
    throw parseApiError(body, resp.status, "Unable to calculate routes.");
  }
  return assertAnalyzeRoutesResponse(body, resp.status);
}

export const routeWeatherApi: RouteWeatherAPI = {
  searchLocations,
  analyzeRoutes,
};
