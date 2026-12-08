import { useMemo } from "react";
import { Info } from "lucide-react";
import {
  type Checkpoint,
  type HeatmapFrame,
  type RouteId,
  type RouteOption,
} from "../../domain";
import { CheckpointCard } from "./CheckpointCard";

interface FallbackCorridorMapProps {
  routes: RouteOption[];
  selectedRouteId: RouteId | "";
  selectedCheckpoint: Checkpoint | null;
  originName: string;
  destinationName: string;
  activeFrame?: HeatmapFrame;
  reasonMessage?: string;
  onSelectRoute: (routeId: RouteId) => void;
  onSelectCheckpoint: (checkpoint: Checkpoint) => void;
  onCloseCheckpoint?: () => void;
}

const VIEW_W = 800;
const VIEW_H = 620;

function scoreToHeatColor(score: number): string {
  switch (score) {
    case 4:
      return "#475569";
    case 3:
      return "#C93B3B";
    case 2:
      return "#9333EA";
    case 1:
      return "#3B6EF6";
    default:
      return "#7DD3FC";
  }
}

export function FallbackCorridorMap({
  routes,
  selectedRouteId,
  selectedCheckpoint,
  originName,
  destinationName,
  activeFrame,
  reasonMessage,
  onSelectRoute,
  onSelectCheckpoint,
  onCloseCheckpoint,
}: FallbackCorridorMapProps) {
  const selectedRoute = useMemo(
    () => routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null,
    [routes, selectedRouteId],
  );

  const projector = useMemo(() => {
    const allCoords: Array<[number, number]> = [];
    for (const r of routes) {
      for (const pt of r.geometry.coordinates) {
        allCoords.push(pt);
      }
    }
    if (allCoords.length === 0) {
      return {
        toXY: (lng: number, lat: number) => ({
          x: VIEW_W / 2 + lng * 0,
          y: VIEW_H / 2 + lat * 0,
        }),
      };
    }

    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lng, lat] of allCoords) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }

    const padLeft = 115;
    const padRight = 85;
    const padTop = 110;
    const padBottom = 185;
    const drawW = VIEW_W - padLeft - padRight;
    const drawH = VIEW_H - padTop - padBottom;

    // Preserve geographic aspect ratio using mid-latitude cosine adjustment
    const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
    const cosLat = Math.max(0.3, Math.cos(midLatRad));
    const spanLng = Math.max(0.2, (maxLng - minLng) * cosLat);
    const spanLat = Math.max(0.2, maxLat - minLat);

    const scale = Math.min(drawW / spanLng, drawH / spanLat);
    const usedW = spanLng * scale;
    const usedH = spanLat * scale;
    const offsetX = padLeft + (drawW - usedW) / 2;
    const offsetY = padTop + (drawH - usedH) / 2;

    return {
      toXY: (lng: number, lat: number) => ({
        x: offsetX + (lng - minLng) * cosLat * scale,
        y: offsetY + (maxLat - lat) * scale,
      }),
    };
  }, [routes]);

  const refRoute = selectedRoute ?? routes[0];
  const startCoord = refRoute?.geometry.coordinates[0];
  const endCoord =
    refRoute?.geometry.coordinates[refRoute.geometry.coordinates.length - 1];
  const startXY = startCoord ? projector.toXY(startCoord[0], startCoord[1]) : null;
  const endXY = endCoord ? projector.toXY(endCoord[0], endCoord[1]) : null;

  return (
    <div className="relative h-full w-full overflow-hidden bg-gradient-to-br from-[#E6F0FA] via-[#EEF4FA] to-[#DCE8F5]">
      <div
        role="note"
        aria-label={`2D corridor view · ${reasonMessage ?? "WebGL unavailable"}`}
        className="fallback-note absolute z-10 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white/95 px-1.5 py-1 font-medium text-slate-600"
        title={reasonMessage ?? "WebGL unavailable"}
      >
        <Info size={12} className="shrink-0 text-[#1D5FD1]" aria-hidden="true" />
        <span>2D corridor view</span>
      </div>

      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`2D weather corridor map from ${originName} to ${destinationName}`}
        className="h-full w-full select-none"
      >
        <defs>
          <filter id="rw-heat-blur" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="24" />
          </filter>
          <pattern
            id="rw-grid"
            width="40"
            height="40"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 40 0 L 0 0 0 40"
              fill="none"
              stroke="#CBD5E1"
              strokeWidth="0.6"
              strokeOpacity="0.45"
            />
          </pattern>
        </defs>

        <rect width={VIEW_W} height={VIEW_H} fill="url(#rw-grid)" />

        {/* Soft blurred weather heatmap from activeFrame */}
        <g filter="url(#rw-heat-blur)" opacity="0.58">
          {activeFrame?.points.map((pt, idx) => {
            const intensity = pt[2];
            const score = pt[3];
            if (intensity <= 0.01 || score < 0) return null;
            const { x, y } = projector.toXY(pt[0], pt[1]);
            return (
              <circle
                key={`heat-${idx}`}
                cx={x}
                cy={y}
                r={26 + intensity * 24}
                fill={scoreToHeatColor(score)}
                fillOpacity={0.32 + intensity * 0.42}
              />
            );
          })}
        </g>

        {/* Unselected routes first, selected route on top */}
        {[...routes]
          .sort((a, b) =>
            a.id === selectedRoute?.id ? 1 : b.id === selectedRoute?.id ? -1 : 0,
          )
          .map((route) => {
            const isSelected = route.id === selectedRoute?.id;
            const fullPts = isSelected
              ? route.geometry.coordinates
                  .map((c) => {
                    const p = projector.toXY(c[0], c[1]);
                    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                  })
                  .join(" ")
              : "";
            return (
              <g
                key={route.id}
                className="cursor-pointer"
                onClick={() => onSelectRoute(route.id)}
              >
                {isSelected && fullPts && (
                  <polyline
                    points={fullPts}
                    fill="none"
                    stroke={route.badge_color}
                    strokeWidth={14}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeOpacity={0.22}
                  />
                )}
                {route.segments_geojson.features.map((feat, fIdx) => {
                  const pts = feat.geometry.coordinates
                    .map((c) => {
                      const p = projector.toXY(c[0], c[1]);
                      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                    })
                    .join(" ");
                  if (!pts) return null;
                  return (
                    <g key={`${route.id}-seg-${fIdx}`}>
                      <polyline
                        points={pts}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth={isSelected ? 10 : 6.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeOpacity={isSelected ? 0.98 : 0.8}
                      />
                      <polyline
                        points={pts}
                        fill="none"
                        stroke={feat.properties.color || "#3B6EF6"}
                        strokeWidth={isSelected ? 6 : 3.6}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeOpacity={isSelected ? 1 : 0.68}
                      />
                    </g>
                  );
                })}
                {isSelected && fullPts && (
                  <polyline
                    points={fullPts}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth={2}
                    strokeLinecap="butt"
                    strokeLinejoin="round"
                    strokeOpacity={0.75}
                    strokeDasharray="6 14"
                    className="rw-svg-route-flow"
                  />
                )}
              </g>
            );
          })}

        {/* Checkpoint dots */}
        {routes.map((route) => {
          const isSelected = route.id === selectedRoute?.id;
          return route.checkpoints.map((cp) => {
            const { x, y } = projector.toXY(cp.lng, cp.lat);
            const isFocused =
              isSelected && selectedCheckpoint?.index === cp.index;
            return (
              <circle
                key={`${route.id}-dot-${cp.index}`}
                cx={x}
                cy={y}
                r={isFocused ? 7 : isSelected ? 5 : 3.6}
                fill="#FFFFFF"
                stroke={cp.risk_color}
                strokeWidth={isFocused ? 3 : isSelected ? 2.5 : 2}
                tabIndex={0}
                role="button"
                aria-label={`${route.code} checkpoint ${cp.index}: ${cp.label}, ${cp.risk_label}`}
                className="cursor-pointer focus:outline-none"
                onClick={() => {
                  onSelectRoute(route.id);
                  onSelectCheckpoint(cp);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectRoute(route.id);
                    onSelectCheckpoint(cp);
                  }
                }}
              />
            );
          });
        })}

        {/* Route code pills (R1, R2, R3) with collision-aware placement */}
        {(() => {
          const placed: Array<{ x: number; y: number }> = [];
          const candidateFracs = [0.5, 0.36, 0.64, 0.24, 0.76];
          return routes.map((route, idx) => {
            const coords = route.geometry.coordinates;
            if (!coords.length) return null;
            let bestPt = projector.toXY(coords[0][0], coords[0][1]);
            let bestScore = -1;
            for (const frac of candidateFracs) {
              const raw = coords[Math.min(coords.length - 1, Math.floor(coords.length * frac))];
              const cand = projector.toXY(raw[0], raw[1]);
              const minDist =
                placed.length === 0
                  ? 9999
                  : Math.min(...placed.map((p) => Math.hypot(cand.x - p.x, cand.y - p.y)));
              if (minDist > bestScore) {
                bestScore = minDist;
                bestPt = cand;
              }
            }
            if (bestScore < 36 && placed.length > 0) {
              bestPt = {
                x: bestPt.x + (idx % 2 === 0 ? -24 : 24),
                y: bestPt.y + (idx % 2 === 0 ? -16 : 16),
              };
            }
            placed.push(bestPt);
            const { x, y } = bestPt;
            return (
              <g
                key={`pill-${route.id}`}
                transform={`translate(${x}, ${y})`}
                tabIndex={0}
                role="button"
                aria-label={`Select ${route.code} ${route.role_title}`}
                className="cursor-pointer focus:outline-none"
                onClick={() => onSelectRoute(route.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectRoute(route.id);
                  }
                }}
              >
                <rect
                  x={-16}
                  y={-11}
                  width={32}
                  height={22}
                  rx={6}
                  fill={route.badge_color}
                  stroke="#FFFFFF"
                  strokeWidth={2}
                />
                <text
                  x={0}
                  y={4}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize={11}
                  fontWeight={700}
                >
                  {route.code}
                </text>
              </g>
            );
          });
        })()}

        {/* Origin & Destination endpoint pills */}
        {startXY && (
          <g transform={`translate(${startXY.x}, ${startXY.y})`} data-marker="origin-dot">
            <circle r={10} fill="rgba(29, 95, 209, 0.35)" className="rw-svg-origin-pulse" />
            <circle r={7} fill="#1D5FD1" stroke="#FFFFFF" strokeWidth={2.5} />
            <g transform="translate(0, -18)">
              <rect
                x={-Math.max(54, originName.length * 4.1)}
                y={-18}
                width={Math.max(108, originName.length * 8.2)}
                height={24}
                rx={7}
                fill="#1E293B"
              />
              <text
                x={0}
                y={-2}
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize={12}
                fontWeight={600}
              >
                {originName}
              </text>
            </g>
          </g>
        )}

        {endXY && (
          <g transform={`translate(${endXY.x}, ${endXY.y})`}>
            <g transform="translate(-12, -27)" data-marker="destination-pin">
              <path
                d="M12 1.5C6.48 1.5 2 5.98 2 11.5c0 7.12 8.72 14.3 9.72 15.1.16.13.4.13.56 0C13.28 25.8 22 18.62 22 11.5 22 5.98 17.52 1.5 12 1.5Z"
                fill="#1D5FD1"
                stroke="#FFFFFF"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <circle cx={12} cy={11.2} r={3.6} fill="#FFFFFF" />
            </g>
            <g transform="translate(0, -34)">
              <rect
                x={-Math.max(54, destinationName.length * 4.1)}
                y={-18}
                width={Math.max(108, destinationName.length * 8.2)}
                height={24}
                rx={7}
                fill="#1E293B"
              />
              <text
                x={0}
                y={-2}
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize={12}
                fontWeight={600}
              >
                {destinationName}
              </text>
            </g>
          </g>
        )}
      </svg>

      {selectedCheckpoint && (
        <div className="checkpoint-card-docked">
          <CheckpointCard
            checkpoint={selectedCheckpoint}
            routeCode={selectedRoute?.code}
            onClose={onCloseCheckpoint}
          />
        </div>
      )}
    </div>
  );
}
