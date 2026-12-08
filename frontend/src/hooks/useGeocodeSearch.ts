import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { geocodeQueryOptions } from "../api";

export function useGeocodeSearch(query: string, enabled: boolean) {
  const [debouncedQuery, setDebouncedQuery] = useState("");

  useEffect(() => {
    const trimmed = query.trim();
    if (!enabled || trimmed.length < 2) {
      setDebouncedQuery("");
      return;
    }

    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 450);

    return () => window.clearTimeout(timer);
  }, [query, enabled]);

  const active = enabled && debouncedQuery.length >= 2;
  const geocodeQuery = useQuery({
    ...geocodeQueryOptions(debouncedQuery),
    enabled: active,
  });

  const clearResults = useCallback(() => {
    setDebouncedQuery("");
  }, []);

  return {
    results: active ? (geocodeQuery.data ?? []) : [],
    searching: active && geocodeQuery.isFetching,
    hasSearched: active && (geocodeQuery.isFetched || geocodeQuery.isError),
    error: active && geocodeQuery.isError ? "Location search unavailable" : null,
    clearResults,
  };
}
