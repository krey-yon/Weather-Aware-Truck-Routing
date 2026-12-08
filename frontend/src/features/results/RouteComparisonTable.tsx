import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  CloudLightning,
  Copy,
  HelpCircle,
  Loader2,
  ShieldCheck,
  Truck,
  Wind,
} from "lucide-react";
import {
  formatDispatchBrief,
  formatDuration,
  formatEtCheckpointTime,
  formatNumberWithCommas,
  type CheckpointInterval,
  type RecommendationBannerData,
  type RouteId,
  type RouteOption,
} from "../../domain";
import { RouteComparisonSkeleton } from "./DashboardSkeletons";

type SortColumn = "recommended" | "distance" | "severe" | "high" | "duration";
type SortDirection = "asc" | "desc";

function RoadIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M4.5 2.5 2 13.5" />
      <path d="M11.5 2.5 14 13.5" />
      <path d="M8 3.2v1.8" />
      <path d="M8 7.3v1.8" />
      <path d="M8 11.4v1.8" />
    </svg>
  );
}

function RouteTruckIllustration({ accentColor }: { accentColor: string }) {
  return (
    <svg
      viewBox="0 0 156 44"
      fill="none"
      aria-hidden="true"
      className="rw-route-truck-svg mx-auto block h-[40px] w-[148px] max-w-full select-none"
    >
      {/* S-curved dashed highway path between origin pin and destination pin */}
      <path
        d="M 41 12 C 13 12, 13 30, 44 30 L 111 30 C 141 30, 141 40, 116 40"
        stroke="#334155"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeDasharray="4.5 3.5"
        className="rw-mini-route-dash"
      />

      {/* Top Origin Pin */}
      <g>
        <path
          d="M 46 2 C 42.9 2 40.5 4.35 40.5 7.3 C 40.5 9.95 44.5 13.2 46 14.3 C 47.5 13.2 51.5 9.95 51.5 7.3 C 51.5 4.35 49.1 2 46 2 Z"
          fill="#0F172A"
        />
        <circle cx="46" cy="7.1" r="2.2" fill="#FFFFFF" />
        <circle cx="46" cy="12" r="1.4" fill="#0F172A" />
      </g>

      {/* Bottom Destination Pin */}
      <g>
        <path
          d="M 111 29 C 107.9 29 105.5 31.35 105.5 34.3 C 105.5 36.95 109.5 40.2 111 41.3 C 112.5 40.2 116.5 36.95 116.5 34.3 C 116.5 31.35 114.1 29 111 29 Z"
          fill={accentColor}
        />
        <circle cx="111" cy="34.1" r="2.2" fill="#FFFFFF" />
        <circle
          cx="111"
          cy="40"
          r="1.6"
          fill={accentColor}
          className="rw-mini-pin-dot"
        />
      </g>

      {/* Animated Freight Truck (left-facing cab + cargo box + speed lines) */}
      <g className="rw-mini-truck">
        {/* Cab */}
        <path
          d="M 55 21.5 L 58.6 15.6 C 59 15 59.6 14.6 60.4 14.6 L 66.2 14.6 L 66.2 26.8 L 55 26.8 Z"
          fill="#0F172A"
        />
        {/* Windshield cutout */}
        <polygon points="60.4,16.2 64.5,16.2 64.5,20.8 57.5,20.8" fill="#F5F9FD" />

        {/* Cargo box */}
        <rect x="67.8" y="11.2" width="23.5" height="15.6" rx="1.6" fill="#0F172A" />
        {/* Chassis seam line */}
        <rect x="67.8" y="23.4" width="23.5" height="1.2" fill="#F5F9FD" />

        {/* Rear speed lines (cutouts over cargo + trailing motion streaks) */}
        <g strokeLinecap="round" strokeWidth="1.3">
          <line x1="85.5" y1="14" x2="91.8" y2="14" stroke="#F5F9FD" />
          <line x1="84" y1="16.6" x2="91.8" y2="16.6" stroke="#F5F9FD" />
          <line x1="85.5" y1="19.2" x2="91.8" y2="19.2" stroke="#F5F9FD" />

          <line x1="92.5" y1="14" x2="100.5" y2="14" stroke="#334155" className="rw-mini-speed rw-mini-speed-1" />
          <line x1="92.5" y1="16.6" x2="102.5" y2="16.6" stroke={accentColor} className="rw-mini-speed rw-mini-speed-2" />
          <line x1="92.5" y1="19.2" x2="99.5" y2="19.2" stroke="#334155" className="rw-mini-speed rw-mini-speed-3" />
          <line x1="92.5" y1="21.8" x2="97.5" y2="21.8" stroke="#64748B" className="rw-mini-speed rw-mini-speed-4" />
        </g>

        {/* Wheels */}
        <circle cx="61.5" cy="27.2" r="3" fill="#0F172A" stroke="#F5F9FD" strokeWidth="1" />
        <circle cx="61.5" cy="27.2" r="1.2" fill="#FFFFFF" />
        <circle cx="84.5" cy="27.2" r="3" fill="#0F172A" stroke="#F5F9FD" strokeWidth="1" />
        <circle cx="84.5" cy="27.2" r="1.2" fill="#FFFFFF" />
      </g>
    </svg>
  );
}

function TextSwap({ text, className }: { text: string; className?: string }) {
  const [displayed, setDisplayed] = useState(text);
  const [phase, setPhase] = useState<"idle" | "exit" | "enter-start">("idle");
  const displayedRef = useRef(text);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (text === displayedRef.current) return;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);

    setPhase("exit");
    timerRef.current = window.setTimeout(() => {
      displayedRef.current = text;
      setDisplayed(text);
      setPhase("enter-start");
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = window.requestAnimationFrame(() => {
          setPhase("idle");
          rafRef.current = null;
        });
      });
      timerRef.current = null;
    }, 150);

    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, [text]);

  const phaseClass =
    phase === "exit" ? " is-exit" : phase === "enter-start" ? " is-enter-start" : "";
  return (
    <span className={`t-text-swap${phaseClass}${className ? ` ${className}` : ""}`}>
      {displayed}
    </span>
  );
}

interface RouteComparisonTableProps {
  routes: RouteOption[];
  selectedRouteId: RouteId | "";
  originName: string;
  destinationName: string;
  departureUtc?: string;
  intervalMiles?: CheckpointInterval;
  loadWeightLbs?: number;
  routingDisclaimer?: string;
  recommendation?: RecommendationBannerData | null;
  routesRequested?: number;
  routesReturned?: number;
  isStale?: boolean;
  hasFormErrors?: boolean;
  errorMessage?: string | null;
  loading: boolean;
  inspectRouteCode?: string | null;
  inspectLabel?: string | null;
  recommendedWorstCode?: string | null;
  recommendedWorstLabel?: string | null;
  onInspectWorst?: () => void;
  onInspectRecommendedWorst?: () => void;
  onCancel?: () => void;
  onSelectRoute: (routeId: RouteId) => void;
}

export function RouteComparisonTable({
  routes,
  selectedRouteId,
  originName,
  destinationName,
  departureUtc,
  intervalMiles,
  loadWeightLbs,
  recommendation,
  routesRequested,
  routesReturned,
  isStale = false,
  hasFormErrors = false,
  errorMessage = null,
  loading,
  inspectRouteCode,
  inspectLabel,
  recommendedWorstCode,
  recommendedWorstLabel,
  onInspectWorst,
  onInspectRecommendedWorst,
  onCancel,
  onSelectRoute,
}: RouteComparisonTableProps) {
  const [sortCol, setSortCol] = useState<SortColumn>("recommended");
  const [sortDir, setSortDir] = useState<SortDirection>("asc");
  const [revealing, setRevealing] = useState(false);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const prevLoadingRef = useRef(loading);
  const prevDataKeyRef = useRef<string>("");
  const dataKey = `${originName}|${destinationName}|${intervalMiles ?? ""}|${routes
    .map((r) => `${r.id}:${r.checkpoints.length}`)
    .join(",")}`;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const finishedLoading = prevLoadingRef.current && !loading && routes.length > 0;
    const dataChanged = prevDataKeyRef.current !== "" && prevDataKeyRef.current !== dataKey;
    prevLoadingRef.current = loading;
    if (routes.length > 0) {
      prevDataKeyRef.current = dataKey;
    }
    if ((finishedLoading || dataChanged) && routes.length > 0 && !loading) {
      setRevealing(true);
    }
  }, [loading, routes.length, dataKey]);

  const toggleSort = (col: SortColumn) => {
    if (sortCol === col) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir("asc");
    }
  };

  const sortedRoutes = useMemo(() => {
    const copy = [...routes];
    if (sortCol === "recommended") {
      return sortDir === "asc" ? copy : copy.reverse();
    }
    copy.sort((a, b) => {
      let diff = 0;
      if (sortCol === "distance") {
        diff = a.distance_miles - b.distance_miles;
      } else if (sortCol === "severe") {
        diff = a.summary.severe_miles - b.summary.severe_miles;
      } else if (sortCol === "high") {
        diff = a.summary.high_miles - b.summary.high_miles;
      } else if (sortCol === "duration") {
        diff = a.summary.duration_seconds - b.summary.duration_seconds;
      }
      return sortDir === "asc" ? diff : -diff;
    });
    return copy;
  }, [routes, sortCol, sortDir]);

  const SortIcon = ({ col }: { col: SortColumn }) => {
    if (sortCol !== col) return null;
    return sortDir === "asc" ? (
      <ArrowUp className="h-3 w-3 shrink-0 text-[#1D5FD1]" />
    ) : (
      <ArrowDown className="h-3 w-3 shrink-0 text-[#1D5FD1]" />
    );
  };

  if (loading && routes.length === 0) {
    return <RouteComparisonSkeleton />;
  }

  const recommendedRoute = routes.find((r) => r.is_recommended) ?? null;
  const fastestRoute = routes.find((r) => r.is_fastest) ?? null;
  const selectedRoute =
    routes.find((r) => r.id === selectedRouteId) ?? recommendedRoute ?? routes[0] ?? null;

  const isDanger = recommendation?.severity_status === "danger";
  const isUnknown = recommendation?.severity_status === "unknown";
  const isOptimal = recommendation?.severity_status === "optimal";

  const iconBadgeClasses = isDanger
    ? "bg-red-50 text-red-700"
    : isUnknown
      ? "bg-amber-50 text-amber-700"
      : "bg-emerald-50 text-emerald-700";

  const bannerKicker = isDanger
    ? "High-risk dispatch"
    : isUnknown
      ? "Incomplete forecast"
      : isOptimal
        ? "Optimal route"
        : "Safer corridor";

  const kickerClasses = isDanger
    ? "text-red-700"
    : isUnknown
      ? "text-amber-700"
      : "text-emerald-700";

  let plainContext = `${originName} → ${destinationName}`;
  if (recommendation?.severity_status === "recommended" && recommendedRoute && fastestRoute) {
    plainContext = `${formatDuration(recommendedRoute.duration_seconds)} vs ${formatDuration(fastestRoute.duration_seconds)}`;
  } else if (isOptimal && recommendedRoute) {
    plainContext = `${Math.round(recommendedRoute.distance_miles)} mi · ~${Math.round(recommendedRoute.summary.severe_miles)} est. severe mi`;
  } else if (recommendation?.subheadline) {
    plainContext = recommendation.subheadline;
  }
  if (intervalMiles) {
    plainContext = `${plainContext} · Est. from ${intervalMiles}-mi checkpoints`;
  }

  const hasPartialForecast = routes.some(
    (r) => r.summary.is_incomplete || (r.summary.unknown_miles ?? 0) > 0,
  );
  const hasEstimatedForecast = routes.some((r) =>
    r.checkpoints.some((cp) => Boolean(cp.weather_is_estimate)),
  );
  const ariaSortFor = (col: SortColumn): "ascending" | "descending" | "none" =>
    sortCol === col ? (sortDir === "asc" ? "ascending" : "descending") : "none";

  const selectedColIdx = sortedRoutes.findIndex((r) => r.id === selectedRouteId);

  const routeDerived = sortedRoutes.map((route) => {
    const lastCp = route.checkpoints[route.checkpoints.length - 1];
    const depRef = departureUtc ?? route.checkpoints[0]?.eta_utc;
    const etaLabel = lastCp
      ? `${formatEtCheckpointTime(lastCp.eta_utc, depRef, false)} ET`
      : "—";
    const durLabel = formatDuration(route.duration_seconds);
    const loadRuleCount =
      route.summary.load_override_count ??
      route.checkpoints.filter((c) => c.load_override_applied).length;
    const severeMi = Math.round(route.summary.severe_miles);
    const highMi = Math.round(route.summary.high_miles);
    const unknownMi = Math.round(route.summary.unknown_miles ?? 0);
    const coveragePct =
      route.summary.coverage !== undefined
        ? Math.round(route.summary.coverage * 100)
        : 100;
    const isIncomplete = Boolean(route.summary.is_incomplete || unknownMi > 0);
    const isZeroCovered = isIncomplete && coveragePct === 0;
    const extraDetour =
      fastestRoute &&
      route.id !== fastestRoute.id &&
      fastestRoute.distance_miles > 0 &&
      route.distance_miles > fastestRoute.distance_miles * 1.5
        ? Math.round(route.distance_miles - fastestRoute.distance_miles)
        : 0;

    return {
      route,
      selected: route.id === selectedRouteId,
      durLabel,
      etaLabel,
      loadRuleCount,
      severeMi,
      highMi,
      unknownMi,
      coveragePct,
      isIncomplete,
      isZeroCovered,
      extraDetour,
    };
  });

  const metricRows: Array<{
    key: string;
    label: string;
    sortKey: SortColumn;
    icon: ReactNode;
    renderValue: (item: (typeof routeDerived)[number]) => {
      text: string;
      title?: string;
      toneClass?: string;
    };
  }> = [
    {
      key: "drive-time",
      label: "Drive time",
      sortKey: "duration",
      icon: <Clock className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />,
      renderValue: (item) => ({ text: item.durLabel }),
    },
    {
      key: "arrival-et",
      label: "Arrival ET",
      sortKey: "duration",
      icon: <Calendar className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />,
      renderValue: (item) => ({ text: item.etaLabel }),
    },
    {
      key: "distance",
      label: "Distance",
      sortKey: "distance",
      icon: <RoadIcon className="h-4 w-4 shrink-0 text-slate-600" />,
      renderValue: (item) => ({ text: `${Math.round(item.route.distance_miles)} mi` }),
    },
    {
      key: "severe-miles",
      label: "Severe miles",
      sortKey: "severe",
      icon: <CloudLightning className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />,
      renderValue: (item) => ({
        text: item.isZeroCovered
          ? "—"
          : item.isIncomplete && item.severeMi === 0
            ? `${item.severeMi} mi*`
            : `${item.severeMi} mi`,
        title: item.isIncomplete
          ? `Measured only within ${item.coveragePct}% forecast coverage (${item.unknownMi} mi unmeasured)`
          : undefined,
        toneClass: item.severeMi > 0 ? "font-bold text-[#C93B3B]" : undefined,
      }),
    },
    {
      key: "high-miles",
      label: "High miles",
      sortKey: "high",
      icon: <AlertTriangle className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />,
      renderValue: (item) => ({
        text: item.isZeroCovered
          ? "—"
          : item.isIncomplete && item.highMi === 0
            ? `${item.highMi} mi*`
            : `${item.highMi} mi`,
        title: item.isIncomplete
          ? `Measured only within ${item.coveragePct}% forecast coverage (${item.unknownMi} mi unmeasured)`
          : undefined,
        toneClass: item.highMi > 0 ? "font-bold text-[#7E22CE]" : undefined,
      }),
    },
    {
      key: "load-rule",
      label: "Load rule",
      sortKey: "severe",
      icon: <Wind className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />,
      renderValue: (item) => {
        const weightText =
          loadWeightLbs !== undefined && Number.isFinite(loadWeightLbs)
            ? `${formatNumberWithCommas(loadWeightLbs)} lb`
            : "heavy load";
        return item.loadRuleCount > 0
          ? {
              text: `${item.loadRuleCount} ${item.loadRuleCount === 1 ? "stop" : "stops"}`,
              title: `${weightText} wind escalation triggered at ${item.loadRuleCount} checkpoint${
                item.loadRuleCount === 1 ? "" : "s"
              }`,
              toneClass: "font-bold text-amber-700",
            }
          : {
              text: "Clear",
              title: "No heavy-load wind escalation triggered",
              toneClass: "font-normal text-slate-500",
            };
      },
    },
  ];

  const handleCopyBrief = async () => {
    const text = formatDispatchBrief({
      originName,
      destinationName,
      loadWeightLbs,
      recommendation,
      routes,
      shareUrl: typeof window !== "undefined" ? window.location.href : undefined,
    });
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedBrief(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedBrief(false), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  const verdictLabel =
    recommendation?.dispatch_verdict ??
    (isDanger
      ? recommendation?.recommended_code
        ? "Hold / Delay"
        : "Don't roll yet"
      : isUnknown
        ? "Verify forecast"
        : "Go now");

  const railActionText = recommendation?.recommended_code
    ? `${verdictLabel} · Pick ${recommendation.recommended_code}`
    : verdictLabel;

  return (
    <section
      aria-label="Route comparison"
      className="comparison-panel flex flex-col gap-2"
    >
      {/* Top recommendation banner card (Draft 5: Aligned Segmented Grid) */}
      <div
        role="status"
        aria-live="polite"
        className="grid grid-cols-1 overflow-hidden rounded-[10px] border border-slate-200 bg-white shadow-2xs sm:grid-cols-[28%_1fr]"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 bg-[#F5F9FD] px-3 py-2 sm:border-r sm:border-b-0">
          <div
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] ${iconBadgeClasses}`}
            aria-hidden="true"
          >
            {isDanger ? (
              <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2.1} />
            ) : isUnknown ? (
              <HelpCircle className="h-3.5 w-3.5" strokeWidth={2.1} />
            ) : isOptimal ? (
              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2.1} />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2.1} />
            )}
          </div>

          <div className="min-w-0">
            <div className={`text-[10px] font-bold uppercase tracking-[0.04em] leading-tight ${kickerClasses}`}>
              {bannerKicker}
            </div>
            <div
              title={railActionText}
              className="truncate text-[11.5px] font-bold leading-tight text-slate-900"
            >
              {routes.length > 0 ? railActionText : "No routes"}
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-center gap-1 px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 flex-1 text-[13px] font-bold leading-snug tracking-[-0.01em] text-slate-900">
              <TextSwap text={recommendation?.headline ?? `${routes.length} routes`} />
            </p>
            <div className="flex shrink-0 items-center gap-1.5">
              {routesRequested &&
                routesReturned !== undefined &&
                routesReturned < routesRequested && (
                  <span className="rounded-md bg-slate-50 px-2 py-0.5 text-[10.5px] font-medium text-slate-700 ring-1 ring-slate-200/80">
                    Only {routesReturned} routes found
                  </span>
                )}
              {sortCol !== "recommended" && (
                <button
                  type="button"
                  onClick={() => {
                    setSortCol("recommended");
                    setSortDir("asc");
                  }}
                  className="rounded-lg border border-blue-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1D5FD1] transition-colors hover:bg-blue-50 focus:outline-none"
                >
                  Reset
                </button>
              )}
              {routes.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyBrief();
                  }}
                  aria-label="Copy dispatch brief"
                  title="Copy driver/dispatch text brief & share link"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300/90 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 focus:outline-none"
                >
                  {copiedBrief ? (
                    <>
                      <Check className="h-3 w-3 shrink-0 text-emerald-600" aria-hidden="true" />
                      <span className="text-emerald-700">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3 shrink-0 text-slate-500" aria-hidden="true" />
                      <span>Copy brief</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              title={plainContext}
              className="min-w-0 flex-1 truncate text-[11px] leading-tight text-slate-500 tabular-nums"
            >
              {plainContext}
            </p>

            {routes.length > 0 && (onInspectWorst || (onInspectRecommendedWorst && recommendedWorstCode)) && (
              <div className="flex shrink-0 items-center gap-1.5">
                {onInspectRecommendedWorst && recommendedWorstCode && (
                  <button
                    type="button"
                    onClick={onInspectRecommendedWorst}
                    aria-label={`Inspect worst stretch on ${recommendedWorstCode}`}
                    title={recommendedWorstLabel ?? `Inspect worst stretch on ${recommendedWorstCode}`}
                    className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50/70 px-2 py-0.5 text-[11px] font-semibold text-[#1D5FD1] transition-colors hover:bg-blue-100/70 focus:outline-none"
                  >
                    <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Inspect {recommendedWorstCode}</span>
                  </button>
                )}

                {onInspectWorst && (
                  <button
                    type="button"
                    onClick={onInspectWorst}
                    aria-label={
                      inspectRouteCode
                        ? `Inspect worst stretch on ${inspectRouteCode}`
                        : "Inspect worst stretch"
                    }
                    title={inspectLabel ?? "Inspect worst stretch"}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300/90 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 focus:outline-none"
                  >
                    <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600" aria-hidden="true" />
                    <span>{inspectRouteCode ? `Inspect ${inspectRouteCode} worst` : "Inspect worst"}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Transposed Route Comparison Matrix Card */}
      <div className="dashboard-panel comparison-matrix-card overflow-hidden">
        {hasFormErrors ? (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-semibold text-red-800"
          >
            <span>Showing last valid trip — fix invalid inputs above before recalculating.</span>
          </div>
        ) : (
          isStale &&
          !loading && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-900"
            >
              <span>Inputs changed — click Calculate Routes to update.</span>
            </div>
          )
        )}

        {loading && routes.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between gap-2 border-b border-blue-100 bg-blue-50/80 px-3.5 py-1.5 text-xs font-medium text-[#1D5FD1]"
          >
            <span className="flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>Updating routes...</span>
            </span>
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="rounded border border-blue-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1D5FD1] hover:bg-blue-50 focus:outline-none"
              >
                Cancel
              </button>
            )}
          </div>
        )}

        <div
          role="region"
          aria-label="Route metrics"
          tabIndex={0}
          onAnimationEnd={() => setRevealing(false)}
          className={`overflow-x-auto transition-opacity focus:outline-none ${
            hasFormErrors
              ? "opacity-55"
              : loading && routes.length > 0
                ? "opacity-65"
                : ""
          }${revealing ? " t-skeleton-reveal" : ""}`}
        >
          {!routes.length ? (
            <div className="px-4 py-5 text-xs font-medium text-slate-600">
              {errorMessage || "Enter an origin and destination to compare routes."}
            </div>
          ) : (
            <table className="comparison-matrix w-full border-separate border-spacing-0">
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="comparison-metric-head bg-[#F5F9FD]"
                    aria-label="Comparison metrics"
                  >
                    <RouteTruckIllustration accentColor={selectedRoute?.badge_color ?? "#1D5FD1"} />
                  </th>
                  {routeDerived.map((item, idx) => {
                    const { route, selected } = item;
                    const afterSelected = selectedColIdx >= 0 && idx === selectedColIdx + 1;
                    return (
                      <th
                        key={route.id}
                        scope="col"
                        data-selected={selected ? "true" : "false"}
                        data-after-selected={afterSelected ? "true" : "false"}
                        style={{ "--col-accent": route.badge_color } as CSSProperties}
                        onClick={(event) => {
                          if (!(event.target instanceof HTMLInputElement)) {
                            onSelectRoute(route.id);
                          }
                        }}
                        className="comparison-route-col cursor-pointer align-middle"
                      >
                        <div className="relative flex items-center justify-center pl-5">
                          <input
                            type="radio"
                            name="selected-route"
                            aria-label={`Select ${route.code} ${route.role_title}`}
                            checked={selected}
                            onChange={() => onSelectRoute(route.id)}
                            className="comparison-radio absolute left-0 cursor-pointer focus:outline-none"
                            style={{ accentColor: route.badge_color }}
                          />
                          <div className="flex flex-col items-center gap-0.5 text-center">
                            <span
                              className="route-code"
                              style={{ backgroundColor: route.badge_color }}
                            >
                              {route.code}
                            </span>
                            <div className="flex items-center justify-center gap-1">
                              <span className="text-[12px] font-bold leading-tight text-slate-900">
                                {route.role_title}
                              </span>
                              {item.loadRuleCount > 0 && (
                                <span
                                  title="Heavy load wind alert"
                                  className="inline-flex items-center text-amber-600"
                                >
                                  <Truck size={13} aria-hidden="true" />
                                  <span className="sr-only">Heavy load alert</span>
                                </span>
                              )}
                            </div>
                            {route.corridor_highways && (
                              <span
                                title={route.corridor_highways}
                                className="max-w-[138px] truncate text-[10px] font-medium leading-tight text-slate-500"
                              >
                                {route.corridor_highways}
                              </span>
                            )}
                            {(route.truck_warning ||
                              item.extraDetour >= 5 ||
                              route.summary.has_no_travel ||
                              item.isIncomplete) && (
                              <div className="mt-0.5 flex flex-wrap items-center justify-center gap-1">
                                {route.truck_warning && (
                                  <span
                                    title={route.truck_warning}
                                    className="rounded bg-amber-100 px-1 py-0.5 text-[9.5px] font-semibold leading-none text-amber-900"
                                  >
                                    Unverified rural/BLM road
                                  </span>
                                )}
                                {item.extraDetour >= 5 && (
                                  <span className="rounded bg-slate-100 px-1 py-0.5 text-[9.5px] font-semibold leading-none text-slate-700">
                                    +{item.extraDetour} mi detour
                                  </span>
                                )}
                                {route.summary.has_no_travel && (
                                  <span className="rounded bg-slate-800 px-1 py-0.5 text-[9.5px] font-semibold leading-none text-white">
                                    Unsafe
                                  </span>
                                )}
                                {item.isIncomplete && (
                                  <span className="rounded bg-slate-200 px-1 py-0.5 text-[9.5px] font-semibold leading-none text-slate-700">
                                    Partial forecast · {item.unknownMi} mi unmeasured ({item.coveragePct}% covered)
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody>
                {metricRows.map((row) => (
                  <tr key={row.key}>
                    <th
                      scope="row"
                      aria-sort={ariaSortFor(row.sortKey)}
                      className="comparison-metric-cell bg-[#F5F9FD] text-left font-semibold text-slate-900"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(row.sortKey)}
                        className="inline-flex items-center gap-2 text-left font-semibold text-slate-900 hover:text-[#1D5FD1] focus:outline-none"
                      >
                        {row.icon}
                        <span>{row.label}</span>
                        <SortIcon col={row.sortKey} />
                      </button>
                    </th>
                    {routeDerived.map((item, idx) => {
                      const { route, selected } = item;
                      const afterSelected = selectedColIdx >= 0 && idx === selectedColIdx + 1;
                      const cell = row.renderValue(item);
                      return (
                        <td
                          key={`${row.key}-${route.id}`}
                          title={cell.title}
                          data-selected={selected ? "true" : "false"}
                          data-after-selected={afterSelected ? "true" : "false"}
                          style={{ "--col-accent": route.badge_color } as CSSProperties}
                          onClick={() => onSelectRoute(route.id)}
                          className={`comparison-value-cell cursor-pointer text-center tabular-nums ${
                            cell.toneClass
                              ? cell.toneClass
                              : selected
                                ? "font-bold text-slate-950"
                                : "font-medium text-slate-700"
                          }`}
                        >
                          {cell.text}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {(hasPartialForecast || hasEstimatedForecast) && routes.length > 0 && (
          <div className="flex flex-col gap-0.5 border-t border-slate-100 bg-slate-50/60 px-3 py-1.5 text-[10.5px] leading-snug text-slate-600">
            {hasPartialForecast && (
              <span className="font-medium text-slate-700">
                *0 mi* on partial rows counts only measured miles inside the forecast window.
              </span>
            )}
            {hasEstimatedForecast && (
              <span>
                Long-haul forecasts sample up to 80 weather sites per request; checkpoints tagged{" "}
                <strong className="font-semibold text-slate-700">Est.</strong> use the nearest sampled site.
              </span>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
