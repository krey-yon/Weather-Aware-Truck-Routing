import { QueryClient, queryOptions } from "@tanstack/react-query";
import { ApiError, analyzeRoutes, searchLocations } from "./client";
import type { AnalyzeRoutesPayload, LocationValue } from "../domain";

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5 * 60 * 1000,
        gcTime: 30 * 60 * 1000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) =>
          !(error instanceof ApiError && error.status >= 400 && error.status < 500) &&
          failureCount < 1,
      },
    },
  });
}

export const queryClient = createQueryClient();

export function normalizeLocationKey(loc: LocationValue | string): string {
  if (typeof loc === "string") {
    return loc.trim().toLowerCase();
  }
  if (
    typeof loc.lat === "number" &&
    typeof loc.lng === "number" &&
    Number.isFinite(loc.lat) &&
    Number.isFinite(loc.lng)
  ) {
    return `${loc.lat.toFixed(4)},${loc.lng.toFixed(4)}`;
  }
  return (loc.label ?? loc.name).trim().toLowerCase();
}

export function normalizeDepartureKey(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : iso.trim();
}

export function routeAnalysisQueryKey(payload: AnalyzeRoutesPayload) {
  return [
    "route-analysis",
    payload.mode,
    normalizeLocationKey(payload.origin),
    normalizeLocationKey(payload.destination),
    normalizeDepartureKey(payload.departure_time),
    Math.round(payload.load_weight_lbs),
    payload.interval_miles,
  ] as const;
}

export function routeAnalysisQueryOptions(payload: AnalyzeRoutesPayload) {
  return queryOptions({
    queryKey: routeAnalysisQueryKey(payload),
    queryFn: ({ signal }) => analyzeRoutes(payload, signal),
    staleTime: payload.mode === "demo" ? Infinity : 5 * 60 * 1000,
    retry: false,
  });
}

export function geocodeQueryKey(query: string) {
  return ["geocode", query.trim().toLowerCase()] as const;
}

export function geocodeQueryOptions(query: string) {
  return queryOptions({
    queryKey: geocodeQueryKey(query),
    queryFn: ({ signal }) => searchLocations(query, signal),
    staleTime: 15 * 60 * 1000,
  });
}
