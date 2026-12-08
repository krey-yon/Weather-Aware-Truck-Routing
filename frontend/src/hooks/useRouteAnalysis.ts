import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, routeAnalysisQueryKey, routeAnalysisQueryOptions } from "../api";
import type {
  AnalysisError,
  AnalysisQueryState,
  AnalyzeRoutesPayload,
} from "../domain";

export function useRouteAnalysis(initialPayload: AnalyzeRoutesPayload) {
  const queryClient = useQueryClient();
  const [activePayload, setActivePayload] = useState<AnalyzeRoutesPayload>(initialPayload);
  const lastSettledPayloadRef = useRef<AnalyzeRoutesPayload | null>(null);

  const query = useQuery(routeAnalysisQueryOptions(activePayload));

  useEffect(() => {
    if (query.data) {
      lastSettledPayloadRef.current = {
        origin: query.data.origin,
        destination: query.data.destination,
        departure_time: query.data.departure_utc,
        load_weight_lbs: query.data.load_weight_lbs,
        interval_miles: query.data.interval_miles,
        mode: query.data.mode,
      };
    }
  }, [query.data]);

  const error: AnalysisError | null = useMemo(() => {
    if (!query.error) return null;
    if (query.error instanceof ApiError) {
      return {
        message: query.error.message,
        code: query.error.code,
        hint: query.error.hint,
      };
    }
    return {
      message:
        "Failed to reach the routing service. Check your connection or switch to Demo data.",
    };
  }, [query.error]);

  const state: AnalysisQueryState = useMemo(() => {
    if (error) {
      return {
        status: "error",
        error,
        data: query.data ?? null,
      };
    }
    if (!query.data) {
      return {
        status: "loading",
        data: null,
      };
    }
    return {
      status: "ready",
      data: query.data,
      isRefreshing: query.isFetching,
    };
  }, [error, query.data, query.isFetching]);

  const runAnalysis = useCallback(
    async (payload: AnalyzeRoutesPayload) => {
      const nextKey = routeAnalysisQueryKey(payload);
      const currentKey = routeAnalysisQueryKey(activePayload);
      if (JSON.stringify(nextKey) === JSON.stringify(currentKey)) {
        if (query.isFetching) return;
        await queryClient.invalidateQueries({ queryKey: nextKey });
      } else {
        setActivePayload(payload);
      }
    },
    [activePayload, query.isFetching, queryClient],
  );

  const cancelAnalysis = useCallback(() => {
    const key = routeAnalysisQueryKey(activePayload);
    void queryClient.cancelQueries({ queryKey: key });
    if (lastSettledPayloadRef.current) {
      setActivePayload(lastSettledPayloadRef.current);
    }
  }, [activePayload, queryClient]);

  const prefetchAnalysis = useCallback(
    (payload: AnalyzeRoutesPayload) => {
      void queryClient.prefetchQuery(routeAnalysisQueryOptions(payload));
    },
    [queryClient],
  );

  return {
    state,
    data: query.data ?? null,
    loading: query.isPending || query.isFetching,
    isInitialLoading: query.isPending,
    isRefreshing: query.isFetching && !query.isPending,
    error,
    fetchedAtUtc: query.dataUpdatedAt ? new Date(query.dataUpdatedAt).toISOString() : null,
    runAnalysis,
    cancelAnalysis,
    prefetchAnalysis,
  };
}
