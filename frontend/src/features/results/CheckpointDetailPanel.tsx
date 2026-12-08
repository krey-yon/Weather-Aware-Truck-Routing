import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Ellipsis,
  CloudRain,
  Flag,
  HelpCircle,
  ListOrdered,
  Snowflake,
  Wind,
  Thermometer,
} from "lucide-react";
import {
  computeRoutePlayback,
  formatDuration,
  formatEtCheckpointTime,
  formatEtTimeOnly,
  getCheckpointRiskGuidance,
  isElevatedRisk,
  type Checkpoint,
  type CheckpointInterval,
  type DataMode,
  type RiskGuidanceTone,
  type RouteOption,
} from "../../domain";
import { CheckpointDetailSkeleton } from "./DashboardSkeletons";

const GUIDANCE_TONE_CLASSES: Record<RiskGuidanceTone, string> = {
  low: "font-normal text-slate-500",
  ice: "font-medium text-sky-700",
  moderate: "font-semibold text-[#1D5FD1]",
  high: "font-semibold text-purple-700",
  severe: "font-bold text-[#C93B3B]",
  no_travel: "font-bold text-slate-950",
  unknown: "font-normal text-slate-500",
};

interface CheckpointDetailPanelProps {
  route: RouteOption | null;
  originName: string;
  destinationName: string;
  departureUtc?: string;
  intervalMiles: CheckpointInterval;
  mode?: DataMode;
  loading?: boolean;
  hasFormErrors?: boolean;
  forecastHourOffset?: number;
  isForecastPlaying?: boolean;
  selectedCheckpointIndex: number | null;
  onSelectCheckpoint: (checkpoint: Checkpoint) => void;
}

function StartPinIcon({ color }: { color: string }) {
  return (
    <svg
      viewBox="0 0 16 18"
      width="14"
      height="16"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M8 1C4.69 1 2 3.69 2 7c0 4.25 5.15 8.95 5.65 9.38a.55.55 0 0 0 .7 0C8.85 15.95 14 11.25 14 7c0-3.31-2.69-6-6-6Z"
        fill={color}
      />
      <circle cx="8" cy="7" r="2.3" fill="#FFFFFF" />
    </svg>
  );
}

const DEFAULT_VISIBLE_ROWS = 10;

export function CheckpointDetailPanel({
  route,
  originName,
  destinationName,
  departureUtc,
  intervalMiles,
  mode: _mode,
  loading = false,
  hasFormErrors = false,
  forecastHourOffset = 0,
  isForecastPlaying = false,
  selectedCheckpointIndex,
  onSelectCheckpoint,
}: CheckpointDetailPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [expandedAll, setExpandedAll] = useState(false);
  const [hazardsOnly, setHazardsOnly] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const prevLoadingRef = useRef(loading);
  const prevPanelKeyRef = useRef<string>("");
  const optionsRef = useRef<HTMLDetailsElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Record<number, HTMLTableRowElement | null>>({});

  const panelKey = route ? `${route.id}|${intervalMiles}|${route.checkpoints.length}` : "";
  useEffect(() => {
    const finishedLoading = prevLoadingRef.current && !loading && Boolean(route);
    const panelChanged = prevPanelKeyRef.current !== "" && prevPanelKeyRef.current !== panelKey;
    prevLoadingRef.current = loading;
    if (panelKey) {
      prevPanelKeyRef.current = panelKey;
    }
    if ((finishedLoading || panelChanged) && route && !loading) {
      setRevealing(true);
    }
  }, [loading, route, panelKey]);

  const hazardCheckpoints = useMemo(
    () =>
      route
        ? route.checkpoints.filter(
            (cp) => isElevatedRisk(cp.risk_level) || cp.risk_level === "unknown",
          )
        : [],
    [route],
  );

  const visibleCheckpoints = useMemo(
    () =>
      route
        ? hazardsOnly && hazardCheckpoints.length > 0
          ? hazardCheckpoints
          : route.checkpoints
        : [],
    [route, hazardsOnly, hazardCheckpoints],
  );

  useEffect(() => {
    const pos =
      selectedCheckpointIndex !== null
        ? visibleCheckpoints.findIndex((cp) => cp.index === selectedCheckpointIndex)
        : -1;
    if (pos >= DEFAULT_VISIBLE_ROWS) {
      setExpandedAll(true);
    } else {
      setExpandedAll(false);
    }
  }, [originName, destinationName]);

  useEffect(() => {
    if (selectedCheckpointIndex === null) return;
    const pos = visibleCheckpoints.findIndex((cp) => cp.index === selectedCheckpointIndex);
    if (pos >= DEFAULT_VISIBLE_ROWS) {
      setExpandedAll(true);
    }
  }, [selectedCheckpointIndex, visibleCheckpoints]);

  const playback = useMemo(
    () =>
      computeRoutePlayback(
        route,
        departureUtc,
        forecastHourOffset,
        isForecastPlaying,
      ),
    [route, departureUtc, forecastHourOffset, isForecastPlaying],
  );

  useEffect(() => {
    const focusIdx = selectedCheckpointIndex ?? (playback.active ? playback.currentCheckpointIndex : null);
    if (focusIdx === null) return;
    const row = rowRefs.current[focusIdx];
    const container = tableScrollRef.current;
    if (!row || !container) return;
    const rowTop = row.getBoundingClientRect().top;
    const containerTop = container.getBoundingClientRect().top;
    const headerHeight = container.querySelector("thead")?.offsetHeight ?? 0;
    if (rowTop < containerTop + headerHeight) {
      container.scrollTop += rowTop - containerTop - headerHeight;
    } else if (rowTop + row.offsetHeight > containerTop + container.clientHeight) {
      container.scrollTop += rowTop + row.offsetHeight - containerTop - container.clientHeight;
    }
  }, [
    route?.id,
    selectedCheckpointIndex,
    playback.active,
    playback.currentCheckpointIndex,
    collapsed,
    hazardsOnly,
    expandedAll,
  ]);

  if (loading && !route) return <CheckpointDetailSkeleton />;
  if (!route) return null;

  const lastIdx = route.checkpoints.length - 1;
  const worstStretch = route.summary.worst_stretch ?? null;
  const hasMoreRows = visibleCheckpoints.length > DEFAULT_VISIBLE_ROWS;
  const displayedCheckpoints =
    expandedAll || playback.active || !hasMoreRows
      ? visibleCheckpoints
      : visibleCheckpoints.slice(0, DEFAULT_VISIBLE_ROWS);

  const showOptions = hazardCheckpoints.length > 0 || Boolean(worstStretch);

  const closeOptions = () => {
    if (optionsRef.current) {
      optionsRef.current.open = false;
      optionsRef.current.querySelector("summary")?.focus();
    }
  };

  const handleJumpToWorstStretch = () => {
    if (!worstStretch) return;
    const targetCp = route.checkpoints.find(
      (c) => c.index === worstStretch.checkpoint_index,
    );
    if (!targetCp) return;
    closeOptions();
    onSelectCheckpoint(targetCp);
  };

  return (
    <section
      aria-label="Route checkpoints"
      className="dashboard-panel checkpoint-panel"
      data-expanded={expandedAll && !collapsed}
      data-collapsed={collapsed}
    >
      <div className="border-b border-slate-200 px-3.5 py-2">
        <div className="flex items-center justify-between gap-1">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span
                className="route-code"
                style={{ backgroundColor: route.badge_color }}
              >
                {route.code}
              </span>
              <h2 className="truncate text-[14.5px] font-bold leading-tight text-slate-900">
                Route Checkpoints
              </h2>
            </div>
          </div>
          {!collapsed && hasMoreRows && (
            <button
              type="button"
              onClick={() => setExpandedAll((prev) => !prev)}
              title={
                expandedAll
                  ? "Show first 10 checkpoints"
                  : `View all ${visibleCheckpoints.length} checkpoints`
              }
              className="inline-flex shrink-0 items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-[#1D5FD1] transition-colors hover:border-blue-200 hover:bg-blue-50 focus:outline-none"
            >
              {expandedAll ? "Show 10" : "View all"}
            </button>
          )}
          {!collapsed && showOptions && (
            <details ref={optionsRef} className="checkpoint-options">
              <summary
                aria-label="Checkpoint options"
                title="Checkpoint options"
                className="dashboard-icon-button list-none focus:outline-none"
                onKeyDown={(event) => {
                  if (event.key === "Escape") closeOptions();
                }}
              >
                <Ellipsis size={15} aria-hidden="true" />
              </summary>
              <div
                className="checkpoint-options-content"
                onKeyDown={(event) => {
                  if (event.key === "Escape") closeOptions();
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                  <div className="flex items-center gap-1.5">
                    {hazardCheckpoints.length > 0 && (
                      <div
                        role="group"
                        aria-label="Filter checkpoints"
                        className="inline-flex overflow-hidden rounded-lg border border-slate-300 bg-white"
                      >
                        <button
                          type="button"
                          aria-pressed={!hazardsOnly}
                          onClick={() => setHazardsOnly(false)}
                          className={`px-2.5 py-1 text-xs font-semibold transition-colors focus:outline-none ${
                            !hazardsOnly
                              ? "bg-slate-800 text-white"
                              : "bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          All ({route.checkpoints.length})
                        </button>
                        <button
                          type="button"
                          aria-pressed={hazardsOnly}
                          onClick={() => setHazardsOnly(true)}
                          className={`border-l border-slate-200 px-2.5 py-1 text-xs font-semibold transition-colors focus:outline-none ${
                            hazardsOnly
                              ? "bg-slate-800 text-white"
                              : "bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          Hazards ({hazardCheckpoints.length})
                        </button>
                      </div>
                    )}
                  </div>
                  {worstStretch && (
                    <button
                      type="button"
                      onClick={handleJumpToWorstStretch}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 focus:outline-none"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>Jump to worst stretch</span>
                    </button>
                  )}
                </div>
                {worstStretch && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/90 px-4 py-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="rounded-full px-2 py-0.5 text-[10.5px] font-bold text-white"
                          style={{ backgroundColor: worstStretch.risk_color }}
                        >
                          {worstStretch.risk_label} stretch
                        </span>
                        <span className="font-semibold text-slate-900">
                          {worstStretch.start_label === worstStretch.end_label
                            ? worstStretch.start_label
                            : `${worstStretch.start_label} → ${worstStretch.end_label}`}
                        </span>
                        <span className="text-slate-600 tabular-nums">
                          (MP {Math.round(worstStretch.start_mile)}–{Math.round(worstStretch.end_mile)} ·{" "}
                          {formatEtTimeOnly(worstStretch.start_eta_utc)}–
                          {formatEtTimeOnly(worstStretch.end_eta_utc)} ET)
                        </span>
                      </div>
                      {worstStretch.reasons.length > 0 && (
                        <p className="mt-0.5 text-xs text-slate-700">
                          {worstStretch.reasons.join(" · ")}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </details>
          )}
          <button
            type="button"
            aria-label={collapsed ? "Expand checkpoint panel" : "Collapse checkpoint panel"}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((prev) => !prev)}
            className="dashboard-icon-button focus:outline-none"
          >
            {collapsed ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronUp size={15} aria-hidden="true" />}
          </button>
        </div>
      <p className="checkpoint-summary mt-0.5 text-[11px] leading-tight text-slate-600 tabular-nums">
        {originName} → {destinationName}
        {route.corridor_highways ? ` · via ${route.corridor_highways}` : ""} ·{" "}
        {route.checkpoints.length} checkpoints ·{" "}
        ~{Math.round(route.summary.severe_miles)} est. severe mi ·{" "}
        {(route.summary.unknown_miles ?? 0) > 0 && (
          <span>{Math.round(route.summary.unknown_miles ?? 0)} unmeasured mi · </span>
        )}
        {Math.round(route.distance_miles)} mi ·{" "}
        <span className="whitespace-nowrap">{formatDuration(route.duration_seconds)}</span>
      </p>
      </div>

      {!collapsed && playback.active && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-100 bg-[#F5F9FD] px-3.5 py-1.5 text-[11px]"
        >
          <div className="flex min-w-0 items-center gap-2 font-semibold text-slate-800">
            {playback.arrived ? (
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                <Check size={10} strokeWidth={3} aria-hidden="true" />
              </span>
            ) : (
              <span
                className="inline-block h-2 w-2 shrink-0 rounded-full animate-pulse"
                style={{ backgroundColor: route.badge_color }}
                aria-hidden="true"
              />
            )}
            <span className="truncate tabular-nums">
              {playback.arrived
                ? `+${playback.hourOffset}h · Arrived at ${destinationName} (${playback.reachedCount}/${playback.totalCount})`
                : `+${playback.hourOffset}h · Reached ${playback.reachedCount}/${playback.totalCount}${
                    playback.currentCheckpointLabel
                      ? ` · Next: ${playback.currentCheckpointLabel}`
                      : ""
                  }`}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 tabular-nums">
            {playback.totalDelayMinutes > 0 ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-bold text-amber-900">
                +{playback.totalDelayMinutes}m delay vs ETA
              </span>
            ) : (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800">
                On schedule
              </span>
            )}
          </div>
        </div>
      )}

      {!collapsed && (
        <div
          ref={tableScrollRef}
          role="region"
          aria-label="Checkpoint rows"
          tabIndex={0}
          onAnimationEnd={() => setRevealing(false)}
          className={`checkpoint-scroll transition-opacity focus:outline-none ${
            hasFormErrors ? "opacity-55 " : ""
          }${expandedAll && !playback.active ? "overflow-x-auto" : "overflow-auto"}${
            revealing ? " t-skeleton-reveal" : ""
          }`}
        >
          <table className="dashboard-table checkpoint-table">
            <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs">
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-700">
                <th scope="col" aria-label="Stop number" className="py-2 px-1.5 w-8 text-center">
                  <ListOrdered size={13} className="mx-auto text-slate-500" aria-hidden="true" />
                </th>
                <th scope="col" className="py-2 px-1.5">
                  Checkpoint{" "}
                  <span className="checkpoint-heading-detail font-normal text-slate-600">
                    (≈ {intervalMiles} mi)
                  </span>
                </th>
                <th scope="col" className="py-2 px-1.5">ETA (ET)</th>
                <th scope="col" aria-label="Weather at truck ETA">Weather<span className="checkpoint-heading-detail"> at truck ETA</span></th>
                <th scope="col" aria-label="Risk reason">Risk<span className="checkpoint-heading-detail"> reason</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {displayedCheckpoints.map((cp, rowIdx) => {
                const isFirst = cp.index === 1;
                const isLast = cp.index === route.checkpoints[lastIdx]?.index;
                const elevated = isElevatedRisk(cp.risk_level);
                const selected = selectedCheckpointIndex === cp.index;
                const pb = playback.active ? playback.byIndex[cp.index] : undefined;
                const pbStatus = pb?.status;
                const isReached = pbStatus === "reached";
                const isCurrent = pbStatus === "current";
                const hasRail = displayedCheckpoints.length > 1;
                const railMode: "start" | "middle" | "end" =
                  rowIdx === 0
                    ? "start"
                    : isLast && rowIdx === displayedCheckpoints.length - 1
                      ? "end"
                      : "middle";

                const isUnavailable = cp.risk_level === "unknown";
                const hasSnow = !isUnavailable && (cp.snow_in_hr ?? 0) > 0;
                const hasRain = !isUnavailable && (cp.rain_in_hr ?? 0) > 0;
                const hasWind = !isUnavailable && (cp.wind_mph ?? 0) >= 25;
                const WeatherIcon = isUnavailable
                  ? HelpCircle
                  : hasSnow
                    ? Snowflake
                    : hasRain
                      ? CloudRain
                      : hasWind
                        ? Wind
                        : cp.temp_f !== null
                          ? Thermometer
                          : HelpCircle;
                const weatherLabel = isUnavailable
                  ? "Forecast unavailable"
                  : hasSnow
                    ? "Snow"
                    : hasRain
                      ? "Rain"
                      : hasWind
                        ? "Windy"
                        : cp.temp_f === null
                          ? "Forecast unavailable"
                          : "Temperature";
                const weatherDetails = isUnavailable
                  ? "Weather forecast unavailable at truck ETA"
                  : [
                      cp.rain_in_hr !== null && `Rain ${cp.rain_in_hr.toFixed(2)} in/hr`,
                      cp.snow_in_hr !== null && `Snow ${cp.snow_in_hr.toFixed(2)} in/hr`,
                      cp.wind_mph !== null && `Wind ${cp.wind_dir} ${Math.round(cp.wind_mph)} mph`,
                      cp.weather_is_estimate && "Estimated from nearest sampled point",
                    ]
                      .filter(Boolean)
                      .join(" · ");
                const riskGuidance = getCheckpointRiskGuidance(cp);

                return (
                  <tr
                    key={`${route.id}-cp-${cp.index}`}
                    ref={(el) => {
                      rowRefs.current[cp.index] = el;
                    }}
                    tabIndex={0}
                    role="button"
                    aria-label={`Inspect checkpoint ${cp.index}: ${cp.label}`}
                    onClick={() => onSelectCheckpoint(cp)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectCheckpoint(cp);
                      }
                    }}
                    aria-pressed={selected}
                    data-progress={pbStatus ?? "idle"}
                    className={`cursor-pointer hover:bg-slate-50 focus:outline-none ${
                      selected
                        ? "bg-blue-50"
                        : isCurrent
                          ? "bg-blue-50/55"
                          : pbStatus === "upcoming"
                            ? "opacity-75"
                            : ""
                    }`}
                  >
                    <td className="text-center tabular-nums text-slate-600">{cp.index}</td>
                    <td
                      title={cp.label}
                      className="checkpoint-name-cell"
                      style={{ "--rail-color": route.badge_color } as CSSProperties}
                    >
                      <div className="checkpoint-step-cell">
                        {hasRail && (
                          <span
                            className="checkpoint-rail"
                            data-rail={railMode}
                            data-progress={pbStatus ?? "idle"}
                            aria-hidden="true"
                          />
                        )}
                        <span className="checkpoint-node" aria-hidden="true">
                          {isFirst ? (
                            <StartPinIcon color="#1D5FD1" />
                          ) : isCurrent ? (
                            <span
                              className="checkpoint-node-live"
                              style={{ "--node-color": elevated ? cp.risk_color : route.badge_color } as CSSProperties}
                            />
                          ) : isReached && !isLast ? (
                            <span className="checkpoint-node-reached">
                              <Check size={9} strokeWidth={3} />
                            </span>
                          ) : isLast ? (
                            <span
                              className={`flex h-4 w-4 items-center justify-center rounded-full ${
                                isReached ? "bg-emerald-600 text-white" : "bg-white text-slate-600"
                              }`}
                            >
                              <Flag size={11} />
                            </span>
                          ) : (
                            <span
                              className="checkpoint-dot"
                              style={{ borderColor: elevated ? cp.risk_color : route.badge_color }}
                            />
                          )}
                        </span>
                        <span
                          className={`checkpoint-label ${
                            isFirst || isCurrent ? "font-semibold text-slate-950" : "font-medium text-slate-900"
                          }`}
                        >
                          {cp.label}
                        </span>
                      </div>
                    </td>
                    <td
                      title={
                        pb && pb.cumulativeDelayMinutes > 0
                          ? `Scheduled ${formatEtCheckpointTime(
                              cp.eta_utc,
                              departureUtc ?? route.checkpoints[0]?.eta_utc,
                              isFirst,
                            )} ET · +${pb.cumulativeDelayMinutes}m weather delay`
                          : undefined
                      }
                      className="checkpoint-eta py-2 px-1.5 align-middle tabular-nums text-slate-700"
                    >
                      <div className="flex flex-wrap items-center gap-1">
                        <span className={isFirst || isLast || isCurrent ? "font-semibold text-slate-900" : ""}>
                          {formatEtCheckpointTime(
                            pb && pb.cumulativeDelayMinutes > 0 ? pb.adjustedEtaUtc : cp.eta_utc,
                            departureUtc ?? route.checkpoints[0]?.eta_utc,
                            isFirst,
                          )}
                        </span>
                        {pb && isReached && (
                          <span className="rounded bg-emerald-50 px-1 py-0.2 text-[9.5px] font-semibold text-emerald-700">
                            Reached
                          </span>
                        )}
                        {pb && isCurrent && (
                          <span className="rounded bg-blue-100 px-1 py-0.2 text-[9.5px] font-semibold text-[#1D5FD1]">
                            En route
                          </span>
                        )}
                        {pb && pb.cumulativeDelayMinutes > 0 && (
                          <span className="rounded bg-amber-100 px-1 py-0.2 text-[9.5px] font-bold text-amber-800">
                            +{pb.cumulativeDelayMinutes}m
                          </span>
                        )}
                      </div>
                    </td>
                    <td title={weatherDetails || undefined} className="whitespace-nowrap text-slate-700">
                      <div className="checkpoint-weather flex items-center gap-1.5">
                        <WeatherIcon size={14} className={hasSnow || hasRain ? "text-[#1D5FD1]" : "text-slate-500"} aria-hidden="true" />
                        {!isUnavailable && cp.temp_f !== null && <span className="tabular-nums">{Math.round(cp.temp_f)}°F</span>}
                        {(weatherLabel !== "Temperature" || isUnavailable || cp.temp_f === null) && <span>{weatherLabel}</span>}
                        {!isUnavailable && cp.weather_is_estimate && (
                          <span
                            className="checkpoint-source"
                            title="Forecast borrowed from the nearest sampled weather location"
                          >
                            Est.
                          </span>
                        )}
                      </div>
                    </td>
                    <td title={riskGuidance.detail} className={GUIDANCE_TONE_CLASSES[riskGuidance.tone]}>
                      {isUnavailable ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="checkpoint-source text-slate-500">Unavailable</span>
                          <span className="checkpoint-reason text-[11.5px] text-slate-500">Check NWS</span>
                        </span>
                      ) : (
                        <span className="checkpoint-reason">{riskGuidance.text}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
