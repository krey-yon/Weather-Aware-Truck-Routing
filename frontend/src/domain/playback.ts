import type { RiskSlug, RouteOption } from "./types";

export type CheckpointProgressStatus = "reached" | "current" | "upcoming";

export interface CheckpointPlaybackState {
  index: number;
  status: CheckpointProgressStatus;
  segmentDelayMinutes: number;
  cumulativeDelayMinutes: number;
  adjustedElapsedSeconds: number;
  adjustedEtaUtc: string;
}

export interface RoutePlaybackSnapshot {
  active: boolean;
  hourOffset: number;
  reachedCount: number;
  totalCount: number;
  currentCheckpointIndex: number | null;
  currentCheckpointLabel: string | null;
  arrived: boolean;
  totalDelayMinutes: number;
  projectedTotalDelayMinutes: number;
  adjustedArrivalUtc: string | null;
  byIndex: Record<number, CheckpointPlaybackState>;
}

const DELAY_MIN_PER_MILE: Record<RiskSlug, number> = {
  low: 0,
  unknown: 0,
  moderate: 0.15,
  high: 0.32,
  severe: 0.6,
  no_travel: 1.0,
};

export function computeRoutePlayback(
  route: RouteOption | null,
  departureUtc: string | undefined,
  hourOffset: number,
  isPlaying: boolean,
): RoutePlaybackSnapshot {
  const active = Boolean(route && (isPlaying || hourOffset > 0));
  if (!route || !route.checkpoints.length) {
    return {
      active: false,
      hourOffset,
      reachedCount: 0,
      totalCount: 0,
      currentCheckpointIndex: null,
      currentCheckpointLabel: null,
      arrived: false,
      totalDelayMinutes: 0,
      projectedTotalDelayMinutes: 0,
      adjustedArrivalUtc: null,
      byIndex: {},
    };
  }

  const cps = route.checkpoints;
  const depAnchorMs = Date.parse(departureUtc ?? cps[0].eta_utc);
  const baseMs = Number.isFinite(depAnchorMs) ? depAnchorMs : Date.parse(cps[0].eta_utc);
  const simElapsedSeconds = Math.max(0, hourOffset) * 3600;

  let cumulativeDelayMinutes = 0;
  let currentCheckpointIndex: number | null = null;
  let currentCheckpointLabel: string | null = null;
  let reachedCount = 0;
  let activeDelayMinutes = 0;

  const tempRows: Array<Omit<CheckpointPlaybackState, "status">> = [];

  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i];
    let segDelayMin = 0;
    if (i > 0) {
      const segMiles = Math.max(0, cp.distance_miles - cps[i - 1].distance_miles);
      const baseRate = DELAY_MIN_PER_MILE[cp.risk_level] ?? 0;
      const loadPenalty = cp.load_override_applied ? 0.12 : 0;
      segDelayMin = Math.round(segMiles * (baseRate + loadPenalty));
      cumulativeDelayMinutes += segDelayMin;
    }

    const adjustedElapsedSeconds = cp.elapsed_seconds + cumulativeDelayMinutes * 60;
    const adjustedEtaUtc = Number.isFinite(baseMs)
      ? new Date(baseMs + adjustedElapsedSeconds * 1000).toISOString()
      : cp.eta_utc;

    tempRows.push({
      index: cp.index,
      segmentDelayMinutes: segDelayMin,
      cumulativeDelayMinutes,
      adjustedElapsedSeconds,
      adjustedEtaUtc,
    });
  }

  const byIndex: Record<number, CheckpointPlaybackState> = {};
  let foundCurrent = false;

  for (let i = 0; i < cps.length; i++) {
    const row = tempRows[i];
    let status: CheckpointProgressStatus;
    if (!active) {
      status = "upcoming";
    } else if (simElapsedSeconds >= row.adjustedElapsedSeconds) {
      status = "reached";
      reachedCount++;
      activeDelayMinutes = row.cumulativeDelayMinutes;
    } else if (!foundCurrent) {
      status = "current";
      foundCurrent = true;
      currentCheckpointIndex = row.index;
      currentCheckpointLabel = cps[i].label;
      activeDelayMinutes = row.cumulativeDelayMinutes;
    } else {
      status = "upcoming";
    }

    byIndex[row.index] = { ...row, status };
  }

  const arrived = active && reachedCount === cps.length;
  if (arrived) {
    currentCheckpointIndex = cps[cps.length - 1].index;
    currentCheckpointLabel = cps[cps.length - 1].label;
    activeDelayMinutes = tempRows[tempRows.length - 1].cumulativeDelayMinutes;
  }

  return {
    active,
    hourOffset,
    reachedCount,
    totalCount: cps.length,
    currentCheckpointIndex,
    currentCheckpointLabel,
    arrived,
    totalDelayMinutes: activeDelayMinutes,
    projectedTotalDelayMinutes: tempRows[tempRows.length - 1].cumulativeDelayMinutes,
    adjustedArrivalUtc: tempRows[tempRows.length - 1].adjustedEtaUtc,
    byIndex,
  };
}
