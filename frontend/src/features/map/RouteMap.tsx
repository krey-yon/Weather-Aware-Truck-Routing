import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import maplibregl from "maplibre-gl";
import { ChevronDown, ChevronUp, Minus, Pause, Play, Plus } from "lucide-react";
import {
  asRouteId,
  RISK_LEGEND_ITEMS,
  type Checkpoint,
  type HeatmapFrame,
  type RouteId,
  type RouteOption,
} from "../../domain";
import { CheckpointCard } from "./CheckpointCard";
import { FallbackCorridorMap } from "./FallbackCorridorMap";
import { ForecastHourSelect } from "./ForecastHourSelect";

// Free zero-key Carto Voyager GL basemap with rich blue water & soft land tones matching reference UI
const OVERLAY_LEGEND = [
  { label: "Light", color: "#7DD3FC" },
  { label: "Moderate", color: "#3B6EF6" },
  { label: "Heavy", color: "#A855F7" },
  { label: "Peak", color: "#C93B3B" },
];

const VOYAGER_STYLE =
  "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json";

const FLOW_DASH_SEQUENCE: number[][] = [
  [0, 4, 3],
  [0.5, 4, 2.5],
  [1, 4, 2],
  [1.5, 4, 1.5],
  [2, 4, 1],
  [2.5, 4, 0.5],
  [3, 4, 0],
  [0, 0.5, 3, 3.5],
  [0, 1, 3, 3],
  [0, 1.5, 3, 2.5],
  [0, 2, 3, 2],
  [0, 2.5, 3, 1.5],
  [0, 3, 3, 1],
  [0, 3.5, 3, 0.5],
];

export function isWebGLAvailable(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("map") === "2d") {
      return false;
    }
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2") ||
      canvas.getContext("webgl") ||
      canvas.getContext("experimental-webgl");
    return Boolean(gl);
  } catch {
    return false;
  }
}

interface RouteMapProps {
  routes: RouteOption[];
  selectedRouteId: RouteId | "";
  selectedCheckpoint: Checkpoint | null;
  originName: string;
  destinationName: string;
  heatmapFrames: HeatmapFrame[];
  hourOffset: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onHourChange: (hour: number) => void;
  onSelectRoute: (routeId: RouteId) => void;
  onSelectCheckpoint: (checkpoint: Checkpoint) => void;
  onCloseCheckpoint?: () => void;
}

function buildHeatmapGeoJson(frame?: HeatmapFrame) {
  if (!frame) {
    return { type: "FeatureCollection" as const, features: [] };
  }
  return {
    type: "FeatureCollection" as const,
    features: frame.points.map((pt) => ({
      type: "Feature" as const,
      properties: {
        intensity: pt[2],
        risk_score: pt[3],
        wind_mph: pt[4],
        snow_in_hr: pt[5],
        rain_in_hr: pt[6],
      },
      geometry: {
        type: "Point" as const,
        coordinates: [pt[0], pt[1]],
      },
    })),
  };
}

function buildCheckpointsGeoJson(routes: RouteOption[], selectedRouteId: RouteId | "") {
  const features: Array<{
    type: "Feature";
    properties: Record<string, unknown>;
    geometry: { type: "Point"; coordinates: [number, number] };
  }> = [];

  for (const route of routes) {
    const isSelected = route.id === selectedRouteId;
    for (const cp of route.checkpoints) {
      features.push({
        type: "Feature",
        properties: {
          route_id: route.id,
          is_selected: isSelected ? 1 : 0,
          index: cp.index,
          risk_color: cp.risk_color,
        },
        geometry: {
          type: "Point",
          coordinates: [cp.lng, cp.lat],
        },
      });
    }
  }
  return { type: "FeatureCollection" as const, features };
}

export function RouteMap({
  routes,
  selectedRouteId,
  selectedCheckpoint,
  originName,
  destinationName,
  heatmapFrames,
  hourOffset,
  isPlaying,
  onTogglePlay,
  onHourChange,
  onSelectRoute,
  onSelectCheckpoint,
  onCloseCheckpoint,
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [popupContent, setPopupContent] = useState<HTMLElement | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [legendOpen, setLegendOpen] = useState(() => window.innerWidth > 480);
  const [webglFallback, setWebglFallback] = useState<boolean>(() => !isWebGLAvailable());
  const [fallbackReason, setFallbackReason] = useState<string>("");

  const selectedRoute = useMemo(
    () => routes.find((r) => r.id === selectedRouteId) ?? routes[0],
    [routes, selectedRouteId],
  );

  const activeFrame = heatmapFrames[hourOffset] ?? heatmapFrames[0];
  const showNoTravel = routes.some((route) => route.summary.has_no_travel);

  const callbacksRef = useRef({ onSelectRoute, onSelectCheckpoint, onCloseCheckpoint });
  callbacksRef.current = { onSelectRoute, onSelectCheckpoint, onCloseCheckpoint };

  const routesRef = useRef(routes);
  routesRef.current = routes;

  useEffect(() => {
    if (webglFallback || !containerRef.current) return;
    if (!isWebGLAvailable()) {
      setWebglFallback(true);
      return;
    }

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: VOYAGER_STYLE,
        center: [-76.7, 41.6],
        zoom: 5.9,
        attributionControl: { compact: true },
      });
    } catch (err) {
      console.warn("MapLibre WebGL initialization failed; switching to 2D fallback:", err);
      setFallbackReason("WebGL unavailable in this browser");
      setWebglFallback(true);
      return;
    }

    let baseMapReady = false;
    map.on("error", (ev) => {
      const msg = String((ev as { error?: Error })?.error?.message ?? "");
      if (msg.toLowerCase().includes("webgl")) {
        setFallbackReason("WebGL context error");
        setWebglFallback(true);
      } else if (!baseMapReady && msg) {
        setFallbackReason("Basemap unavailable");
        setWebglFallback(true);
      }
    });

    const canvas = map.getCanvas();
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setFallbackReason("WebGL context lost");
      setWebglFallback(true);
    };
    canvas.addEventListener("webglcontextlost", handleContextLost);

    map.on("style.load", () => {
      baseMapReady = true;
    });

    map.on("load", () => {
      try {
        map.addSource("weather-heatmap-src", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });

        map.addLayer({
          id: "weather-heatmap-layer",
          type: "heatmap",
          source: "weather-heatmap-src",
          paint: {
            "heatmap-weight": [
              "interpolate",
              ["linear"],
              ["get", "intensity"],
              0,
              0.12,
              1,
              1.0,
            ],
            "heatmap-intensity": [
              "interpolate",
              ["linear"],
              ["zoom"],
              4,
              0.85,
              8,
              1.25,
            ],
            "heatmap-radius": [
              "interpolate",
              ["linear"],
              ["zoom"],
              4,
              52,
              7,
              88,
              9,
              116,
            ],
            "heatmap-opacity": 0.62,
            "heatmap-color": [
              "interpolate",
              ["linear"],
              ["heatmap-density"],
              0,
              "rgba(125, 211, 252, 0)",
              0.12,
              "rgba(125, 211, 252, 0.44)",
              0.32,
              "rgba(59, 110, 246, 0.56)",
              0.55,
              "rgba(168, 85, 247, 0.64)",
              0.78,
              "rgba(236, 72, 153, 0.72)",
              1.0,
              "rgba(201, 59, 59, 0.82)",
            ],
          },
        });

        map.addSource("selected-route-src", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });

        map.addLayer({
          id: "selected-route-glow",
          type: "line",
          source: "selected-route-src",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": "#1D5FD1",
            "line-width": 15,
            "line-blur": 7,
            "line-opacity": 0.36,
          },
        });

        for (let i = 0; i < 3; i++) {
          const srcId = `route-src-${i}`;
          const casingId = `route-casing-${i}`;
          const lineId = `route-line-${i}`;

          map.addSource(srcId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });

          map.addLayer({
            id: casingId,
            type: "line",
            source: srcId,
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": "#ffffff",
              "line-width": 8,
              "line-opacity": 0.94,
            },
          });

          map.addLayer({
            id: lineId,
            type: "line",
            source: srcId,
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": ["coalesce", ["get", "color"], "#3B6EF6"],
              "line-width": 5,
              "line-opacity": 0.96,
            },
          });

          const handleRouteClick = () => {
            const targetRoute = routesRef.current[i];
            if (targetRoute) {
              callbacksRef.current.onSelectRoute(targetRoute.id);
            }
          };

          map.on("click", lineId, handleRouteClick);
          map.on("mouseenter", lineId, () => {
            map.getCanvas().style.cursor = "pointer";
          });
          map.on("mouseleave", lineId, () => {
            map.getCanvas().style.cursor = "";
          });
        }

        map.addLayer({
          id: "selected-route-flow",
          type: "line",
          source: "selected-route-src",
          layout: { "line-cap": "butt", "line-join": "round" },
          paint: {
            "line-color": "rgba(255, 255, 255, 0.76)",
            "line-width": 2.2,
            "line-dasharray": FLOW_DASH_SEQUENCE[0],
          },
        });

        map.addSource("checkpoints-src", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });

        map.addLayer({
          id: "checkpoints-circle",
          type: "circle",
          source: "checkpoints-src",
          paint: {
            "circle-radius": [
              "case",
              ["==", ["get", "is_selected"], 1],
              5.2,
              3.8,
            ],
            "circle-color": "#ffffff",
            "circle-stroke-width": [
              "case",
              ["==", ["get", "is_selected"], 1],
              2.6,
              2.0,
            ],
            "circle-stroke-color": ["coalesce", ["get", "risk_color"], "#1D5FD1"],
          },
        });

        map.on("click", "checkpoints-circle", (e) => {
          const feat = e.features?.[0];
          if (!feat || feat.geometry.type !== "Point") return;
          const props = feat.properties as Record<string, unknown>;
          const rawRouteId = String(props.route_id ?? "");
          const routeId = rawRouteId ? asRouteId(rawRouteId) : null;
          const idx = Number(props.index);
          const curRoute =
            (routeId ? routesRef.current.find((r) => r.id === routeId) : undefined) ??
            routesRef.current[0];
          const cp = curRoute?.checkpoints.find((c) => c.index === idx);
          if (curRoute && routeId) {
            callbacksRef.current.onSelectRoute(curRoute.id);
          }
          if (cp) {
            callbacksRef.current.onSelectCheckpoint(cp);
          }
        });

        map.on("mouseenter", "checkpoints-circle", () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", "checkpoints-circle", () => {
          map.getCanvas().style.cursor = "";
        });

        setMapReady(true);
      } catch (err) {
        console.warn("MapLibre layer setup error; switching to 2D fallback:", err);
        setFallbackReason("Map rendering unavailable");
        setWebglFallback(true);
      }
    });

    mapRef.current = map;
    return () => {
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      try {
        map.remove();
      } catch {
        // Ignore teardown errors if WebGL context already failed
      }
      mapRef.current = null;
      setMapReady(false);
    };
  }, [webglFallback]);

  // Update heatmap source in place when scrubbing forecast hours
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || webglFallback) return;
    try {
      const src = map.getSource("weather-heatmap-src") as
        | maplibregl.GeoJSONSource
        | undefined;
      if (src) {
        src.setData(buildHeatmapGeoJson(activeFrame));
      }
    } catch {
      // Ignore transient map teardown state
    }
  }, [activeFrame, mapReady, webglFallback]);

  // Update routes, selection emphasis, route pills (R1/R2/R3), and origin/destination labels
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || webglFallback) return;

    try {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];

      const candidateFracs = [0.5, 0.36, 0.64, 0.24, 0.76];
      const placedPixels: Array<{ x: number; y: number }> = [];
      let selectedLayerIndex = -1;

      for (let i = 0; i < 3; i++) {
        const route = routes[i];
        const src = map.getSource(`route-src-${i}`) as
          | maplibregl.GeoJSONSource
          | undefined;
        if (!src) continue;
        if (!route) {
          src.setData({ type: "FeatureCollection", features: [] });
          continue;
        }

        src.setData(route.segments_geojson);
        const isSelected = route.id === selectedRoute?.id;
        if (isSelected) {
          selectedLayerIndex = i;
        }
        map.setPaintProperty(`route-casing-${i}`, "line-width", isSelected ? 10.0 : 6.5);
        map.setPaintProperty(`route-casing-${i}`, "line-opacity", isSelected ? 0.98 : 0.8);
        map.setPaintProperty(`route-line-${i}`, "line-width", isSelected ? 6.0 : 3.8);
        map.setPaintProperty(`route-line-${i}`, "line-opacity", isSelected ? 1.0 : 0.68);

        const coords = route.geometry.coordinates;
        if (coords.length > 0) {
          let bestCoord = coords[Math.floor(coords.length * 0.5)];
          let bestPix = map.project(bestCoord);
          let bestDist = -1;
          for (const frac of candidateFracs) {
            const pt = coords[Math.min(coords.length - 1, Math.floor(coords.length * frac))];
            const px = map.project(pt);
            const minDist =
              placedPixels.length === 0
                ? 9999
                : Math.min(...placedPixels.map((p) => Math.hypot(px.x - p.x, px.y - p.y)));
            if (minDist > bestDist) {
              bestDist = minDist;
              bestCoord = pt;
              bestPix = px;
            }
          }
          let offset: [number, number] = [0, 0];
          if (bestDist < 42 && placedPixels.length > 0) {
            offset = i % 2 === 1 ? [-24, -16] : [24, 16];
          }
          placedPixels.push({ x: bestPix.x + offset[0], y: bestPix.y + offset[1] });

          const badgeEl = document.createElement("button");
          badgeEl.type = "button";
          badgeEl.ariaLabel = `Select ${route.code} ${route.role_title}`;
          badgeEl.textContent = route.code;
          badgeEl.style.cssText = `
            background:${route.badge_color};
            color:#fff;
            font-size:11px;
            font-weight:700;
            padding:2px 8px;
            border-radius:6px;
            border:2px solid #ffffff;
            z-index:${isSelected ? 5 : 3 - i};
            box-shadow:${
              isSelected
                ? "0 0 0 4px rgba(29,95,209,0.22), 0 3px 10px rgba(15,23,42,0.32)"
                : "0 2px 6px rgba(15,23,42,0.28)"
            };
            cursor:pointer;
            transform:${isSelected ? "scale(1.06)" : "scale(0.96)"};
          `;
          badgeEl.onclick = () => callbacksRef.current.onSelectRoute(route.id);
          const marker = new maplibregl.Marker({ element: badgeEl, offset })
            .setLngLat(bestCoord)
            .addTo(map);
          markersRef.current.push(marker);
        }
      }

      const selectedRouteSrc = map.getSource("selected-route-src") as
        | maplibregl.GeoJSONSource
        | undefined;
      if (selectedRouteSrc) {
        selectedRouteSrc.setData(
          selectedRoute
            ? {
                type: "FeatureCollection",
                features: [
                  {
                    type: "Feature",
                    properties: {},
                    geometry: selectedRoute.geometry,
                  },
                ],
              }
            : { type: "FeatureCollection", features: [] },
        );
      }

      if (map.getLayer("selected-route-glow")) {
        map.setPaintProperty(
          "selected-route-glow",
          "line-color",
          selectedRoute?.badge_color ?? "#1D5FD1",
        );
      }

      if (
        selectedLayerIndex >= 0 &&
        map.getLayer("selected-route-flow") &&
        map.getLayer(`route-casing-${selectedLayerIndex}`) &&
        map.getLayer(`route-line-${selectedLayerIndex}`)
      ) {
        map.moveLayer(`route-casing-${selectedLayerIndex}`, "selected-route-flow");
        map.moveLayer(`route-line-${selectedLayerIndex}`, "selected-route-flow");
      }

      const cpSrc = map.getSource("checkpoints-src") as
        | maplibregl.GeoJSONSource
        | undefined;
      if (cpSrc) {
        cpSrc.setData(
          selectedRoute
            ? buildCheckpointsGeoJson(routes, selectedRoute.id)
            : { type: "FeatureCollection", features: [] },
        );
      }

      const refRoute = selectedRoute ?? routes[0];
      if (refRoute && refRoute.geometry.coordinates.length >= 2) {
        const startCoord = refRoute.geometry.coordinates[0];
        const endCoord =
          refRoute.geometry.coordinates[refRoute.geometry.coordinates.length - 1];

        const makeEndpoint = (
          title: string,
          coord: [number, number],
          kind: "origin" | "destination",
        ) => {
          const wrap = document.createElement("div");
          wrap.style.cssText =
            "display:flex;flex-direction:column;align-items:center;pointer-events:none;";
          const pill = document.createElement("div");
          pill.textContent = title;
          pill.style.cssText =
            "background:#1E293B;color:#FFFFFF;font-size:12px;font-weight:600;padding:4px 10px;border-radius:7px;box-shadow:0 3px 10px rgba(15,23,42,0.28);white-space:nowrap;margin-bottom:4px;";
          wrap.appendChild(pill);

          if (kind === "origin") {
            const dotWrap = document.createElement("div");
            dotWrap.className = "rw-origin-dot-wrap";
            dotWrap.dataset.marker = "origin-dot";

            const pulse = document.createElement("div");
            pulse.className = "rw-origin-pulse";

            const dot = document.createElement("div");
            dot.style.cssText =
              "position:relative;width:14px;height:14px;border-radius:999px;background:#1D5FD1;border:3px solid #FFFFFF;box-shadow:0 1px 5px rgba(15,23,42,0.35);";

            dotWrap.appendChild(pulse);
            dotWrap.appendChild(dot);
            wrap.appendChild(dotWrap);
          } else {
            const pin = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            pin.setAttribute("viewBox", "0 0 24 28");
            pin.setAttribute("width", "24");
            pin.setAttribute("height", "28");
            pin.setAttribute("aria-hidden", "true");
            pin.setAttribute("class", "rw-dest-pin");
            pin.dataset.marker = "destination-pin";
            pin.innerHTML =
              '<path d="M12 1.5C6.48 1.5 2 5.98 2 11.5c0 7.12 8.72 14.3 9.72 15.1.16.13.4.13.56 0C13.28 25.8 22 18.62 22 11.5 22 5.98 17.52 1.5 12 1.5Z" fill="#1D5FD1" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="11.2" r="3.6" fill="#FFFFFF"/>';
            wrap.appendChild(pin);
          }

          const marker = new maplibregl.Marker({ element: wrap, anchor: "bottom" })
            .setLngLat(coord)
            .addTo(map);
          markersRef.current.push(marker);
        };

        makeEndpoint(originName, startCoord, "origin");
        makeEndpoint(destinationName, endCoord, "destination");
      }
    } catch {
      // Ignore transient map teardown state
    }
  }, [routes, selectedRoute, originName, destinationName, mapReady, webglFallback]);

  // Animate subtle directional flow along the selected route
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || webglFallback || !selectedRoute) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;

    let step = 0;
    let lastTick = 0;
    let rafId = 0;

    const animateFlow = (ts: number) => {
      if (ts - lastTick >= 55) {
        lastTick = ts;
        step = (step + 1) % FLOW_DASH_SEQUENCE.length;
        try {
          if (map.getLayer("selected-route-flow")) {
            map.setPaintProperty(
              "selected-route-flow",
              "line-dasharray",
              FLOW_DASH_SEQUENCE[step],
            );
          }
        } catch {
          // Ignore transient map teardown state
        }
      }
      rafId = window.requestAnimationFrame(animateFlow);
    };

    rafId = window.requestAnimationFrame(animateFlow);
    return () => window.cancelAnimationFrame(rafId);
  }, [mapReady, webglFallback, selectedRoute?.id]);

  // Fit bounds when the route set changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || webglFallback || routes.length === 0) return;

    try {
      const bounds = new maplibregl.LngLatBounds();
      let count = 0;
      for (const r of routes) {
        for (const pt of r.geometry.coordinates) {
          bounds.extend(pt);
          count++;
        }
      }
      if (count > 0) {
        const containerW = map.getContainer().clientWidth || 640;
        const compactViewport = containerW < 640;
        map.fitBounds(bounds, {
          padding: {
            top: compactViewport ? 44 : 104,
            bottom: compactViewport ? 68 : 116,
            left: Math.min(110, containerW * (compactViewport ? 0.1 : 0.16)),
            right: Math.min(95, containerW * (compactViewport ? 0.1 : 0.14)),
          },
          duration: 500,
        });
      }
    } catch {
      // Ignore transient map teardown state
    }
  }, [routes, mapReady, webglFallback]);

  const closeCheckpoint = () => callbacksRef.current.onCloseCheckpoint?.();

  useEffect(() => {
    if (!selectedCheckpoint) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        callbacksRef.current.onCloseCheckpoint?.();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selectedCheckpoint]);

  useEffect(() => {
    const map = mapRef.current;
    if (!selectedCheckpoint || !map || !mapReady || webglFallback) return;

    const content = document.createElement("div");
    const center: [number, number] = [selectedCheckpoint.lng, selectedCheckpoint.lat];
    const onClose = () => callbacksRef.current.onCloseCheckpoint?.();
    const popup = new maplibregl.Popup({
      anchor: "bottom",
      offset: 12,
      className: "checkpoint-map-popup",
      closeButton: false,
      closeOnClick: false,
      focusAfterOpen: false,
      maxWidth: "none",
    }).setLngLat(center).setDOMContent(content);
    const position = (duration: number) => {
      const { clientHeight, clientWidth } = map.getContainer();
      const compact = clientHeight < 400;
      content.style.setProperty("--checkpoint-width", `${Math.max(0, clientWidth - 24)}px`);
      content.style.setProperty("--checkpoint-height", `${Math.floor(clientHeight * (compact ? 0.83 : 0.62))}px`);
      map.easeTo({
        center,
        offset: [0, Math.round(clientHeight * (compact ? 0.42 : 0.27))],
        duration,
      });
    };

    const onMapClick = ({ point }: maplibregl.MapMouseEvent) => {
      if (map.queryRenderedFeatures(point, { layers: ["checkpoints-circle"] }).length === 0) {
        popup.remove();
      }
    };
    popup.on("close", onClose);
    popup.addTo(map);
    setPopupContent(content);
    position(350);
    const onResize = () => position(0);
    map.on("resize", onResize);
    map.on("click", onMapClick);

    return () => {
      map.off("resize", onResize);
      map.off("click", onMapClick);
      popup.off("close", onClose);
      popup.remove();
    };
  }, [selectedCheckpoint, mapReady, webglFallback]);

  return (
    <div className="dashboard-panel corridor-map relative flex flex-col overflow-hidden bg-[#DCEAF7] sm:block">
      <div role="status" aria-live="polite" className="sr-only">
        {selectedCheckpoint
          ? `Inspecting checkpoint ${selectedCheckpoint.index}: ${selectedCheckpoint.label}, ${selectedCheckpoint.risk_label} risk`
          : ""}
      </div>

      {/* Top Forecast slider bar: docked above map on <640px mobile, floating overlay on >=640px */}
      <div className="forecast-bar relative z-20 shrink-0 sm:absolute">
        <span className="forecast-title">Forecast (0–48h)</span>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? "Pause forecast playback" : "Play forecast playback"}
          className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 focus:outline-none"
        >
          <span className="t-icon-swap" data-state={isPlaying ? "b" : "a"} aria-hidden="true">
            <span className="t-icon" data-icon="a">
              <Play className="h-3.5 w-3.5 translate-x-px" />
            </span>
            <span className="t-icon" data-icon="b">
              <Pause className="h-3.5 w-3.5" />
            </span>
          </span>
        </button>

        <div className="forecast-range">
          <button
            type="button"
            onClick={() => onHourChange(0)}
            title="Jump to departure (+0h)"
            className="text-xs font-medium text-slate-600 tabular-nums hover:text-[#1D5FD1] focus:outline-none"
          >
            0h
          </button>
          <input
            type="range"
            min={0}
            max={48}
            step={1}
            value={hourOffset}
            aria-label="Forecast hour offset (0 to 48 hours)"
            onChange={(e) => onHourChange(Number(e.target.value))}
            className="rw-slider w-full cursor-pointer focus:outline-none"
            style={{ "--forecast-progress": `${hourOffset / 48 * 100}%` } as CSSProperties}
          />
          <span className="text-xs font-medium text-slate-600 tabular-nums">48h</span>
        </div>

        <ForecastHourSelect
          heatmapFrames={heatmapFrames}
          hourOffset={hourOffset}
          onChange={onHourChange}
        />
      </div>

      <div className="relative min-h-[310px] flex-1 sm:static">
        <div className="absolute inset-0">
          {webglFallback ? (
            <FallbackCorridorMap
              routes={routes}
              selectedRouteId={selectedRoute?.id ?? ""}
              selectedCheckpoint={selectedCheckpoint}
              originName={originName}
              destinationName={destinationName}
              activeFrame={activeFrame}
              reasonMessage={fallbackReason}
              onSelectRoute={onSelectRoute}
              onSelectCheckpoint={onSelectCheckpoint}
              onCloseCheckpoint={onCloseCheckpoint}
            />
          ) : (
            <div ref={containerRef} className="h-full w-full" />
          )}
          {!webglFallback && selectedCheckpoint && popupContent &&
            createPortal(
              <CheckpointCard
                checkpoint={selectedCheckpoint}
                routeCode={selectedRoute?.code}
                onClose={closeCheckpoint}
              />,
              popupContent,
            )}
        </div>

        {/* Left floating zoom controls (WebGL mode only) */}
        {!webglFallback && (
          <div className="absolute top-3 left-3 z-10 flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white/95 shadow-md sm:top-[74px]">
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => mapRef.current?.zoomIn()}
              className="flex h-8 w-8 items-center justify-center border-b border-slate-200 text-slate-700 hover:bg-slate-50 focus:outline-none"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => mapRef.current?.zoomOut()}
              className="flex h-8 w-8 items-center justify-center text-slate-700 hover:bg-slate-50 focus:outline-none"
            >
              <Minus className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="map-legend absolute z-10">
        <div className={legendOpen ? "map-legend-grid" : undefined}>
          <button
            type="button"
            onClick={() => setLegendOpen((prev) => !prev)}
            aria-expanded={legendOpen}
            aria-label="Route Weather (Next 48h)"
            className="map-legend-toggle focus:outline-none"
          >
            <span>{legendOpen ? "Forecast map" : "Map legend"}</span>
            {legendOpen ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
          </button>
          {legendOpen && (
            <>
              <p className="map-legend-risk font-bold">Route risk at truck ETA</p>
              <div>
                <span className="sr-only">Map overlay · forecast</span>
                <ul className="map-legend-list">
                  {OVERLAY_LEGEND.map(({ label, color }) => (
                    <li key={label}>
                      <span className="map-legend-swatch" style={{ backgroundColor: color }} aria-hidden="true" />
                      {label}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="map-legend-risk">
                <span className="sr-only">Route lines · risk at truck ETA. Scores @ truck ETA.</span>
                <ul className="map-legend-list">
                  {[...RISK_LEGEND_ITEMS].reverse().filter((item) => showNoTravel || item.slug !== "no_travel").map((item) => (
                    <li key={item.slug}>
                      <span className="map-legend-dot" data-risk={item.slug} style={{ "--risk-color": item.color } as CSSProperties} aria-hidden="true" />
                      <span><strong>{item.label}</strong> <span className="map-legend-description text-slate-600">· {item.description}</span></span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}
