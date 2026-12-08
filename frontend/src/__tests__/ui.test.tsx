import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError, analyzeRoutes, routeAnalysisQueryKey, searchLocations } from "../api";
import {
  asRouteId,
  buildUrlTripSearch,
  classifyLocation,
  computeRoutePlayback,
  etLocalInputToUtcIso,
  formatDispatchBrief,
  formatEtTimeOnly,
  getCheckpointRiskGuidance,
  getDefaultLiveDepartureUtc,
  parseUrlTripState,
  resolveModeForLocations,
  SPOTTER_PRESET_LANES,
  toEtLocalInputValue,
  validateLiveDepartureWindow,
  type RouteOption,
} from "../domain";
import { useForecastPlayer } from "../hooks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ControlBar, TopBar } from "../features/controls";
import { ForecastHourSelect, MapErrorBoundary, RouteMap } from "../features/map";
import { CheckpointCard } from "../features/map/CheckpointCard";
import { CheckpointDetailPanel, RouteComparisonTable } from "../features/results";

function renderWithQueryClient(ui: ReactNode, client?: QueryClient) {
  const testClient =
    client ??
    new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          gcTime: 0,
        },
      },
    });
  return {
    client: testClient,
    ...render(<QueryClientProvider client={testClient}>{ui}</QueryClientProvider>),
  };
}

const MOCK_ROUTES: RouteOption[] = [
  {
    id: asRouteId("r1"),
    code: "R1",
    is_recommended: true,
    is_fastest: false,
    role_title: "Recommended",
    role_subtitle: "Best safety tradeoff",
    badge_color: "#1D5FD1",
    distance_miles: 374,
    duration_seconds: 6 * 3600 + 52 * 60,
    geometry: {
      type: "LineString",
      coordinates: [
        [-74.74, 40.21],
        [-78.87, 42.88],
      ],
    },
    segments_geojson: { type: "FeatureCollection", features: [] },
    summary: {
      no_travel_miles: 0,
      severe_miles: 0,
      high_miles: 12,
      moderate_miles: 100,
      low_miles: 262,
      average_risk: 0.4,
      max_risk_score: 2,
      max_risk_level: "high",
      has_no_travel: false,
      duration_seconds: 6 * 3600 + 52 * 60,
      worst_stretch: {
        checkpoint_index: 2,
        risk_level: "high",
        risk_label: "High",
        risk_color: "#9333EA",
        start_label: "I-81 / MP 194",
        end_label: "I-81 / MP 194",
        start_mile: 116,
        end_mile: 116,
        start_eta_utc: "2026-12-08T14:52:00Z",
        end_eta_utc: "2026-12-08T14:52:00Z",
        reasons: ["Snow 1.2 in/hr (High)"],
      },
    },
    checkpoints: [
      {
        index: 1,
        label: "Trenton, NJ (Start)",
        lng: -74.74,
        lat: 40.21,
        distance_miles: 0,
        eta_utc: "2026-12-08T11:00:00Z",
        elapsed_seconds: 0,
        wind_mph: 12,
        wind_dir: "NW",
        rain_in_hr: 0,
        snow_in_hr: 0,
        temp_f: 33,
        risk_level: "low",
        risk_label: "Low",
        risk_score: 0,
        risk_color: "#7DD3FC",
        load_override_applied: false,
        reasons: ["Conditions within normal limits"],
      },
      {
        index: 2,
        label: "I-81 / MP 194",
        lng: -75.78,
        lat: 41.72,
        distance_miles: 116,
        eta_utc: "2026-12-08T14:52:00Z",
        elapsed_seconds: 13920,
        wind_mph: 20,
        wind_dir: "W",
        rain_in_hr: 0,
        snow_in_hr: 1.2,
        temp_f: 26,
        risk_level: "high",
        risk_label: "High",
        risk_score: 2,
        risk_color: "#9333EA",
        load_override_applied: false,
        reasons: ["Snow 1.2 in/hr (High)"],
      },
    ],
  },
  {
    id: asRouteId("r3"),
    code: "R3",
    is_recommended: false,
    is_fastest: true,
    role_title: "Fastest",
    role_subtitle: "Shortest time, higher risk",
    badge_color: "#7C3AED",
    distance_miles: 412,
    duration_seconds: 6 * 3600 + 32 * 60,
    geometry: {
      type: "LineString",
      coordinates: [
        [-74.74, 40.21],
        [-78.87, 42.88],
      ],
    },
    segments_geojson: { type: "FeatureCollection", features: [] },
    summary: {
      no_travel_miles: 0,
      severe_miles: 38,
      high_miles: 64,
      moderate_miles: 120,
      low_miles: 190,
      average_risk: 1.2,
      max_risk_score: 3,
      max_risk_level: "severe",
      has_no_travel: false,
      duration_seconds: 6 * 3600 + 32 * 60,
    },
    checkpoints: [
      {
        index: 1,
        label: "Trenton, NJ (Start)",
        lng: -74.74,
        lat: 40.21,
        distance_miles: 0,
        eta_utc: "2026-12-08T11:00:00Z",
        elapsed_seconds: 0,
        wind_mph: 14,
        wind_dir: "NW",
        rain_in_hr: 0,
        snow_in_hr: 0,
        temp_f: 33,
        risk_level: "low",
        risk_label: "Low",
        risk_score: 0,
        risk_color: "#7DD3FC",
        load_override_applied: false,
        reasons: ["Conditions within normal limits"],
      },
    ],
  },
];

describe("Route Weather UI components", () => {
  it("renders unified recommendation verdict and RouteComparisonTable without jargon", () => {
    const onSelectRoute = vi.fn();
    const onInspectWorst = vi.fn();
    render(
      <RouteComparisonTable
        routes={MOCK_ROUTES}
        selectedRouteId={asRouteId("r1")}
        originName="Trenton, NJ"
        destinationName="Buffalo, NY"
        recommendation={{
          recommended_code: "R1",
          fastest_code: "R3",
          severity_status: "recommended",
          headline: "20 min longer · avoids 38 severe miles",
          subheadline: "Recommended route vs. fastest (6h 52m vs. 6h 32m).",
        }}
        routesRequested={3}
        routesReturned={2}
        loading={true}
        inspectLabel="Jump to R3's worst stretch"
        onInspectWorst={onInspectWorst}
        onSelectRoute={onSelectRoute}
      />,
    );

    expect(screen.getByText(/20 min longer · avoids 38 severe miles/i)).toBeInTheDocument();
    expect(screen.getByText(/6h 52m vs 6h 32m/i)).toBeInTheDocument();
    expect(screen.getByText("R1")).toBeInTheDocument();
    expect(screen.getByText("R3")).toBeInTheDocument();
    expect(screen.getByText(/Safer corridor/i)).toBeInTheDocument();
    expect(screen.getByText(/Pick R1/i)).toBeInTheDocument();
    expect(screen.getByText(/Only 2 routes found/i)).toBeInTheDocument();
    expect(screen.getByText(/Updating routes\.\.\./i)).toBeInTheDocument();
    // Verify all 5 transposed metric rows render cleanly
    expect(screen.getByText("Drive time")).toBeInTheDocument();
    expect(screen.getByText("Arrival ET")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Distance" })).toBeInTheDocument();
    expect(screen.getByText("Severe miles")).toBeInTheDocument();
    expect(screen.getByText("High miles")).toBeInTheDocument();
    expect(screen.getByText("Load rule")).toBeInTheDocument();
    expect(screen.getAllByText("Clear")).toHaveLength(2);
    expect(screen.getByText(/Go now · Pick R1/i)).toBeInTheDocument();

    // Verify technical jargon removed
    expect(screen.queryByText(/Est\. from 25-mi samples/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/OSRM/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Avg risk/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Provider returned/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Inspect worst stretch/i }));
    expect(onInspectWorst).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Fastest"));
    expect(onSelectRoute).toHaveBeenCalledWith("r3");

    // Selected R1 column carries data-selected="true" and animated route-truck SVG renders in corner cell
    expect(screen.getByRole("columnheader", { name: /Recommended/i })).toHaveAttribute(
      "data-selected",
      "true",
    );
    expect(
      screen.getByRole("columnheader", { name: "Comparison metrics" }).querySelector(
        ".rw-route-truck-svg",
      ),
    ).not.toBeNull();

    // Sort by Arrival ET ascending -> R3 (6h 32m) moves before R1 (6h 52m) and Reset button appears
    fireEvent.click(screen.getByRole("button", { name: /Arrival/i }));
    const colHeaders = screen.getAllByRole("columnheader");
    expect(colHeaders[1]).toHaveTextContent("R3");
    expect(screen.getByRole("button", { name: /^Reset$/i })).toBeInTheDocument();
  });

  it("fires checkpoint interval switch in ControlBar", () => {
    const onIntervalChange = vi.fn();
    renderWithQueryClient(
      <ControlBar
        origin={{ name: "Trenton, NJ" }}
        destination={{ name: "Buffalo, NY" }}
        departureUtc="2026-12-08T11:00:00Z"
        loadWeightLbs={42000}
        intervalMiles={25}
        loading={false}
        onOriginChange={vi.fn()}
        onDestinationChange={vi.fn()}
        onSwapLocations={vi.fn()}
        onDepartureChange={vi.fn()}
        onLoadWeightChange={vi.fn()}
        onIntervalChange={onIntervalChange}
        onSubmit={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "10 mi" }));
    expect(onIntervalChange).toHaveBeenCalledWith(10);
  });

  it("renders checkpoint details and supports click, keyboard, and Jump to worst stretch", () => {
    const onSelectCheckpoint = vi.fn();
    const { container } = render(
      <CheckpointDetailPanel
        route={MOCK_ROUTES[0]}
        originName="Trenton, NJ"
        destinationName="Buffalo, NY"
        intervalMiles={25}
        selectedCheckpointIndex={null}
        onSelectCheckpoint={onSelectCheckpoint}
      />,
    );

    expect(screen.getByText(/2 checkpoints/i)).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Weather at truck ETA" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Data" })).not.toBeInTheDocument();
    expect(container.querySelectorAll(".checkpoint-rail").length).toBeGreaterThanOrEqual(2);
    expect(container.querySelectorAll(".checkpoint-node").length).toBe(2);
    fireEvent.click(screen.getByLabelText("Checkpoint options"));
    const rowText = screen.getAllByText(/I-81 \/ MP 194/i).find((text) => text.closest("tr"))!;
    fireEvent.click(rowText);
    expect(onSelectCheckpoint).toHaveBeenCalledWith(MOCK_ROUTES[0].checkpoints[1]);

    const rowEl = rowText.closest("tr");
    expect(rowEl).not.toBeNull();
    fireEvent.keyDown(rowEl!, { key: "Enter" });
    expect(onSelectCheckpoint).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: /Jump to worst stretch/i }));
    expect(onSelectCheckpoint).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByLabelText("Checkpoint options"));

    // Filter to Hazards only -> Trenton (Start) is hidden while I-81 / MP 194 remains
    fireEvent.click(screen.getByRole("button", { name: /Hazards \(1\)/i }));
    expect(screen.queryByText(/Trenton, NJ \(Start\)/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/I-81 \/ MP 194/i).length).toBeGreaterThanOrEqual(1);
  });

  it("renders 2D corridor fallback cleanly when WebGL is unavailable", () => {
    const onSelectRoute = vi.fn();
    const { container } = render(
      <RouteMap
        routes={MOCK_ROUTES}
        selectedRouteId={asRouteId("r1")}
        selectedCheckpoint={MOCK_ROUTES[0].checkpoints[1]}
        originName="Trenton, NJ"
        destinationName="Buffalo, NY"
        heatmapFrames={[
          {
            hour_offset: 6,
            timestamp_utc: "2026-12-08T17:00:00Z",
            points: [[-75.78, 41.72, 0.62, 2, 20, 1.2, 0]],
          },
        ]}
        hourOffset={0}
        isPlaying={false}
        onTogglePlay={vi.fn()}
        onHourChange={vi.fn()}
        onSelectRoute={onSelectRoute}
        onSelectCheckpoint={vi.fn()}
      />,
    );

    expect(screen.getByText(/2D corridor view/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Route Weather \(Next 48h\)/i })).toBeInTheDocument();
    expect(screen.getByText(/Scores @ truck ETA/i)).toBeInTheDocument();
    expect(container.querySelector('[data-marker="origin-dot"]')).toBeInTheDocument();
    expect(container.querySelector('[data-marker="destination-pin"]')).toBeInTheDocument();
    expect(container.querySelector(".rw-svg-origin-pulse")).toBeInTheDocument();
    expect(container.querySelector(".rw-svg-route-flow")).toBeInTheDocument();
    // Clicking R3 route pill inside SVG selects R3
    fireEvent.click(screen.getByText("R3"));
    expect(onSelectRoute).toHaveBeenCalledWith("r3");
  });

  it("isolates unexpected map errors in MapErrorBoundary without crashing siblings", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    function BrokenMap(): never {
      throw new Error("Simulated MapLibre crash");
    }

    render(
      <div>
        <MapErrorBoundary>
          <BrokenMap />
        </MapErrorBoundary>
        <div>Route comparison still visible</div>
      </div>,
    );

    expect(screen.getByText(/Map renderer unavailable/i)).toBeInTheDocument();
    expect(screen.getByText(/Route comparison still visible/i)).toBeInTheDocument();
    consoleSpy.mockRestore();
  });

  it("validates empty origin and oversized payload instead of silently disabling or clamping", () => {
    const onSubmit = vi.fn();
    renderWithQueryClient(
      <ControlBar
        origin={{ name: "" }}
        destination={{ name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 }}
        departureUtc="2026-12-08T11:00:00Z"
        loadWeightLbs={42000}
        intervalMiles={25}
        loading={false}
        onOriginChange={vi.fn()}
        onDestinationChange={vi.fn()}
        onSwapLocations={vi.fn()}
        onDepartureChange={vi.fn()}
        onLoadWeightChange={vi.fn()}
        onIntervalChange={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    const calcBtn = screen.getByRole("button", { name: /Calculate Routes/i });
    expect(calcBtn).not.toBeDisabled();
    fireEvent.click(calcBtn);
    expect(screen.getByText(/Enter an origin/i)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    const payloadInput = screen.getByLabelText(/Payload/i) as HTMLInputElement;
    fireEvent.focus(payloadInput);
    fireEvent.change(payloadInput, { target: { value: "abc" } });
    expect(payloadInput.value).toBe("abc");
    expect(screen.getByText(/Enter a valid whole number in pounds/i)).toBeInTheDocument();
    fireEvent.change(payloadInput, { target: { value: "999999" } });
    expect(screen.getByText(/Max 200,000 lb/i)).toBeInTheDocument();
  });

  it("shows Outdated banner and dual-clock legend without removed forecast step buttons or parentheses", () => {
    const { container } = render(
      <div>
        <RouteComparisonTable
          routes={MOCK_ROUTES}
          selectedRouteId={asRouteId("r3")}
          originName="Trenton, NJ"
          destinationName="Buffalo, NY"
          isStale={true}
          loading={false}
          onSelectRoute={vi.fn()}
        />
        <RouteMap
          routes={MOCK_ROUTES}
          selectedRouteId={asRouteId("r1")}
          selectedCheckpoint={null}
          originName="Trenton, NJ"
          destinationName="Buffalo, NY"
          heatmapFrames={[]}
          hourOffset={6}
          isPlaying={false}
          onTogglePlay={vi.fn()}
          onHourChange={vi.fn()}
          onSelectRoute={vi.fn()}
          onSelectCheckpoint={vi.fn()}
        />
      </div>,
    );

    expect(screen.getByText(/Inputs changed — click Calculate Routes to update/i)).toBeInTheDocument();
    expect(screen.getByText(/Route lines · risk at truck ETA/i)).toBeInTheDocument();
    expect(screen.getByText(/Map overlay · forecast/i)).toBeInTheDocument();
    expect(screen.getByText("Forecast map")).toBeInTheDocument();

    const legendGrid = container.querySelector(".map-legend-grid");
    expect(legendGrid).not.toBeNull();
    expect(legendGrid?.textContent).not.toMatch(/[()]/);

    expect(screen.queryByRole("button", { name: /Step forecast forward 1 hour/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Step forecast backward 1 hour/i })).not.toBeInTheDocument();

    const legendBtn = screen.getByRole("button", { name: /Route Weather \(Next 48h\)/i });
    expect(screen.getByText(/· minimal weather impact/i)).toBeInTheDocument();
    fireEvent.click(legendBtn);
    expect(screen.queryByText(/· minimal weather impact/i)).not.toBeInTheDocument();
  });

  describe("LocationCombobox strict verified selection", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("rejects unverified free-text location on submit", () => {
      const onSubmit = vi.fn();
      renderWithQueryClient(
        <ControlBar
          origin={{ name: "xyznotaplace" }}
          destination={{ name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 }}
          departureUtc="2026-12-08T11:00:00Z"
          loadWeightLbs={42000}
          intervalMiles={25}
          loading={false}
          onOriginChange={vi.fn()}
          onDestinationChange={vi.fn()}
          onSwapLocations={vi.fn()}
          onDepartureChange={vi.fn()}
          onLoadWeightChange={vi.fn()}
          onIntervalChange={vi.fn()}
          onSubmit={onSubmit}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: /Calculate Routes/i }));
      expect(
        screen.getByText(/Select an origin from the dropdown suggestions/i),
      ).toBeInTheDocument();
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("does not show Popular Freight Hubs on empty focus and opens dynamic suggestions when typing", () => {
      const onOriginChange = vi.fn();
      renderWithQueryClient(
        <ControlBar
          origin={{ name: "" }}
          destination={{ name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 }}
          departureUtc="2026-12-08T11:00:00Z"
          loadWeightLbs={42000}
          intervalMiles={25}
          loading={false}
          onOriginChange={onOriginChange}
          onDestinationChange={vi.fn()}
          onSwapLocations={vi.fn()}
          onDepartureChange={vi.fn()}
          onLoadWeightChange={vi.fn()}
          onIntervalChange={vi.fn()}
          onSubmit={vi.fn()}
        />,
      );

      const originInput = screen.getByRole("combobox", { name: /Origin/i });
      fireEvent.focus(originInput);

      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      expect(screen.queryByText(/Popular freight hubs/i)).not.toBeInTheDocument();

      fireEvent.change(originInput, { target: { value: "C" } });

      expect(screen.getByRole("listbox", { name: /Origin suggestions/i })).toBeInTheDocument();
      expect(screen.queryByText(/Popular freight hubs/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/navigate · Enter select/i)).not.toBeInTheDocument();

      const chicagoOption = screen.getByRole("option", { name: /Chicago, IL/i });
      fireEvent.click(chicagoOption);

      expect(onOriginChange).toHaveBeenCalledWith({
        name: "Chicago, IL",
        label: "Chicago, IL",
        lng: -87.6298,
        lat: 41.8781,
      });
    });

    it("fetches suggestions and supports keyboard ArrowDown + Enter selection", async () => {
      const onOriginChange = vi.fn();
      vi.spyOn(globalThis, "fetch").mockResolvedValue({
        ok: true,
        json: async () => ({
          results: [
            {
              name: "Denver, CO",
              label: "Denver, CO",
              subtitle: "Denver County, Colorado, US",
              place_type: "City",
              lng: -104.9903,
              lat: 39.7392,
            },
          ],
        }),
      } as Response);

      renderWithQueryClient(
        <ControlBar
          origin={{ name: "" }}
          destination={{ name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 }}
          departureUtc="2026-12-08T11:00:00Z"
          loadWeightLbs={42000}
          intervalMiles={25}
          loading={false}
          onOriginChange={onOriginChange}
          onDestinationChange={vi.fn()}
          onSwapLocations={vi.fn()}
          onDepartureChange={vi.fn()}
          onLoadWeightChange={vi.fn()}
          onIntervalChange={vi.fn()}
          onSubmit={vi.fn()}
        />,
      );

      const originInput = screen.getByRole("combobox", { name: /Origin/i });
      fireEvent.focus(originInput);
      fireEvent.change(originInput, { target: { value: "Denver" } });

      await waitFor(() => {
        expect(screen.getByText(/Denver County, Colorado, US/i)).toBeInTheDocument();
      });

      fireEvent.keyDown(originInput, { key: "ArrowDown" });
      fireEvent.keyDown(originInput, { key: "Enter" });

      expect(onOriginChange).toHaveBeenLastCalledWith({
        name: "Denver, CO",
        label: "Denver, CO",
        lng: -104.9903,
        lat: 39.7392,
      });
    });
  });

  describe("Agentation UI refinements", () => {
    it("caps CheckpointDetailPanel to 10 rows by default, toggles full list, and auto-expands on deep selection", () => {
      const fifteenCheckpoints = Array.from({ length: 15 }, (_, idx) => ({
        index: idx + 1,
        label: `MP ${(idx + 1) * 25}`,
        lng: -75 - idx * 0.1,
        lat: 40.5 + idx * 0.1,
        distance_miles: idx * 25,
        eta_utc: "2026-12-08T12:00:00Z",
        elapsed_seconds: idx * 1800,
        wind_mph: 15,
        wind_dir: "NW",
        rain_in_hr: 0,
        snow_in_hr: 0,
        temp_f: 32,
        risk_level: "low" as const,
        risk_label: "Low",
        risk_score: 0,
        risk_color: "#7DD3FC",
        load_override_applied: false,
        reasons: ["Conditions within normal limits"],
      }));

      const routeWith15: RouteOption = {
        ...MOCK_ROUTES[0],
        checkpoints: fifteenCheckpoints,
      };

      const { rerender } = render(
        <CheckpointDetailPanel
          route={routeWith15}
          originName="Trenton, NJ"
          destinationName="Buffalo, NY"
          intervalMiles={25}
          selectedCheckpointIndex={null}
          onSelectCheckpoint={vi.fn()}
        />,
      );

      expect(screen.queryByText(/Showing 10 of 15 checkpoints/i)).not.toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: /Inspect checkpoint/i })).toHaveLength(10);

      fireEvent.click(screen.getByRole("button", { name: /View all/i }));
      expect(screen.getAllByRole("button", { name: /Inspect checkpoint/i })).toHaveLength(15);
      expect(screen.getByRole("button", { name: /Show 10/i })).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Show 10/i }));
      expect(screen.getAllByRole("button", { name: /Inspect checkpoint/i })).toHaveLength(10);

      rerender(
        <CheckpointDetailPanel
          route={routeWith15}
          originName="Trenton, NJ"
          destinationName="Buffalo, NY"
          intervalMiles={25}
          selectedCheckpointIndex={14}
          onSelectCheckpoint={vi.fn()}
        />,
      );

      expect(screen.getAllByRole("button", { name: /Inspect checkpoint/i })).toHaveLength(15);
      expect(screen.getByRole("button", { name: /Inspect checkpoint 14/i })).toBeInTheDocument();
    });

    it("renders TopBar as a draggable corner Floating Action Button without header logo/title", () => {
      const onSelectMode = vi.fn();
      const onSelectLane = vi.fn();
      const { container } = render(
        <TopBar mode="demo" onSelectMode={onSelectMode} onSelectLane={onSelectLane} />,
      );

      expect(screen.queryByRole("heading", { name: /Route Weather/i })).not.toBeInTheDocument();

      const fabContainer = container.firstElementChild as HTMLElement;
      expect(fabContainer.className).toContain("bottom-4");
      expect(fabContainer.className).toContain("right-4");

      const fabTrigger = screen.getByRole("button", { name: /Demo replay/i });
      fireEvent.click(fabTrigger);

      const menu = screen.getByRole("menu");
      expect(menu).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Live API/i }));
      expect(onSelectMode).toHaveBeenCalledWith("live");

      fireEvent.click(fabTrigger);
      fireEvent.click(screen.getByRole("menuitem", { name: /Champaign, IL → Chicago, IL/i }));
      expect(onSelectLane).toHaveBeenCalledTimes(1);

      // Simulate pointer drag > 5px: repositions FAB and swallows post-drag click
      fireEvent.pointerDown(fabTrigger, { clientX: 100, clientY: 100, button: 0 });
      fireEvent.pointerMove(window, { clientX: 220, clientY: 240 });
      fireEvent.pointerUp(window);
      fireEvent.click(fabTrigger);

      expect(fabContainer.style.left).toBe("120px");
      expect(fabContainer.style.top).toBe("140px");
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();

      // Clicking after drag opens menu normally
      fireEvent.click(fabTrigger);
      expect(screen.getByRole("menu")).toBeInTheDocument();
    });
  });

  describe("TanStack Query caching, prefetching & skeletons", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("renders layout-matched skeleton loaders while new data is loading", () => {
      const { container } = render(
        <div>
          <RouteComparisonTable
            routes={[]}
            selectedRouteId=""
            originName="Denver, CO"
            destinationName="Salt Lake City, UT"
            loading={true}
            onSelectRoute={vi.fn()}
          />
          <CheckpointDetailPanel
            route={null}
            originName="Denver, CO"
            destinationName="Salt Lake City, UT"
            intervalMiles={25}
            loading={true}
            selectedCheckpointIndex={null}
            onSelectCheckpoint={vi.fn()}
          />
        </div>,
      );

      expect(screen.getByRole("status", { name: /Loading routes/i })).toBeInTheDocument();
      expect(screen.getByRole("status", { name: /Loading checkpoints/i })).toBeInTheDocument();
      const checkpointSkeleton = screen.getByRole("status", { name: /Loading checkpoints/i });
      expect(checkpointSkeleton.querySelectorAll("tbody tr")).toHaveLength(10);
      expect(container.querySelectorAll(".rw-skeleton").length).toBeGreaterThan(20);
    });

    it("caches geocode lookups via TanStack Query and avoids repeat fetches", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
        ok: true,
        json: async () => ({
          results: [
            {
              name: "Aurora, CO",
              label: "Aurora, CO",
              subtitle: "Arapahoe County, Colorado, US",
              place_type: "City",
              lng: -104.8319,
              lat: 39.7294,
            },
          ],
        }),
      } as Response);

      const sharedClient = new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            staleTime: 60_000,
            gcTime: 60_000,
          },
        },
      });

      renderWithQueryClient(
        <ControlBar
          origin={{ name: "" }}
          destination={{ name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 }}
          departureUtc="2026-12-08T11:00:00Z"
          loadWeightLbs={42000}
          intervalMiles={25}
          loading={false}
          onOriginChange={vi.fn()}
          onDestinationChange={vi.fn()}
          onSwapLocations={vi.fn()}
          onDepartureChange={vi.fn()}
          onLoadWeightChange={vi.fn()}
          onIntervalChange={vi.fn()}
          onSubmit={vi.fn()}
        />,
        sharedClient,
      );

      const originInput = screen.getByRole("combobox", { name: /Origin/i });
      fireEvent.focus(originInput);
      fireEvent.change(originInput, { target: { value: "Aurora" } });

      await waitFor(() => {
        expect(screen.getByText(/Arapahoe County, Colorado, US/i)).toBeInTheDocument();
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: /Clear Origin/i }));
      fireEvent.change(originInput, { target: { value: "Aurora" } });

      await waitFor(() => {
        expect(screen.getByText(/Arapahoe County, Colorado, US/i)).toBeInTheDocument();
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it("triggers prefetch handlers on interval hover and preset lane hover", () => {
      const onPrefetchInterval = vi.fn();
      const onPrefetchSwap = vi.fn();
      const onPrefetchLane = vi.fn();

      renderWithQueryClient(
        <div>
          <TopBar
            mode="demo"
            onSelectMode={vi.fn()}
            onSelectLane={vi.fn()}
            onPrefetchLane={onPrefetchLane}
          />
          <ControlBar
            origin={{ name: "Trenton, NJ", lng: -74.7429, lat: 40.2171 }}
            destination={{ name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 }}
            departureUtc="2026-12-08T11:00:00Z"
            loadWeightLbs={42000}
            intervalMiles={25}
            loading={false}
            onOriginChange={vi.fn()}
            onDestinationChange={vi.fn()}
            onSwapLocations={vi.fn()}
            onDepartureChange={vi.fn()}
            onLoadWeightChange={vi.fn()}
            onIntervalChange={vi.fn()}
            onPrefetchInterval={onPrefetchInterval}
            onPrefetchSwap={onPrefetchSwap}
            onSubmit={vi.fn()}
          />
        </div>,
      );

      fireEvent.mouseEnter(screen.getByRole("button", { name: "10 mi" }));
      expect(onPrefetchInterval).toHaveBeenCalledWith(10);

      fireEvent.mouseEnter(screen.getByRole("button", { name: /Swap origin and destination/i }));
      expect(onPrefetchSwap).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: /Demo replay/i }));
      fireEvent.mouseEnter(
        screen.getByRole("menuitem", { name: /Champaign, IL → Chicago, IL/i }),
      );
      expect(onPrefetchLane).toHaveBeenCalledWith(
        expect.objectContaining({ id: SPOTTER_PRESET_LANES[2].id }),
      );
    });

    it("normalizes ISO departure timestamps in routeAnalysisQueryKey for exact prefetch hits", () => {
      const k1 = routeAnalysisQueryKey({
        origin: { name: "Trenton, NJ", lat: 40.2171, lng: -74.7429 },
        destination: { name: "Buffalo, NY", lat: 42.8864, lng: -78.8784 },
        departure_time: "2026-12-08T11:00:00.000Z",
        load_weight_lbs: 42000,
        interval_miles: 10,
        mode: "demo",
      });
      const k2 = routeAnalysisQueryKey({
        origin: { name: "Trenton, NJ", lat: 40.2171, lng: -74.7429 },
        destination: { name: "Buffalo, NY", lat: 42.8864, lng: -78.8784 },
        departure_time: "2026-12-08T11:00:00+00:00",
        load_weight_lbs: 42000,
        interval_miles: 10,
        mode: "demo",
      });
      expect(k1).toEqual(k2);
    });
  });

  describe("API contract boundary (lib/api.ts)", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("parses structured error envelopes into ApiError", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              error: {
                code: "UPSTREAM_UNAVAILABLE",
                message: "Live routing service did not respond.",
                hint: "Switch to Demo mode or retry shortly.",
                details: { provider: "osrm" },
              },
            }),
            { status: 502, headers: { "Content-Type": "application/json" } },
          ),
        ),
      );

      let caught: unknown;
      try {
        await analyzeRoutes({
          origin: { name: "Chicago, IL", lat: 41.8781, lng: -87.6298 },
          destination: { name: "Dallas, TX", lat: 32.7767, lng: -96.797 },
          departure_time: "2026-12-08T11:00:00Z",
          load_weight_lbs: 40000,
          interval_miles: 50,
          mode: "live",
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(ApiError);
      const apiErr = caught as ApiError;
      expect(apiErr.status).toBe(502);
      expect(apiErr.code).toBe("UPSTREAM_UNAVAILABLE");
      expect(apiErr.message).toBe("Live routing service did not respond.");
      expect(apiErr.hint).toBe("Switch to Demo mode or retry shortly.");
      expect(apiErr.details).toEqual({ provider: "osrm" });
    });

    it("rejects malformed route analysis 200 payloads with INVALID_RESPONSE", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        ),
      );

      await expect(
        analyzeRoutes({
          origin: { name: "Chicago, IL", lat: 41.8781, lng: -87.6298 },
          destination: { name: "Dallas, TX", lat: 32.7767, lng: -96.797 },
          departure_time: "2026-12-08T11:00:00Z",
          load_weight_lbs: 40000,
          interval_miles: 50,
          mode: "demo",
        }),
      ).rejects.toMatchObject({ code: "INVALID_RESPONSE", status: 200 });
    });

    it("requests paginated /api/locations/ and filters invalid coordinates", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            results: [
              { label: "Chicago, IL, US", name: "Chicago", lng: -87.6298, lat: 41.8781 },
              { label: "Corrupt", name: "Corrupt", lng: 999, lat: 41.8 },
            ],
            pagination: {
              page: 1,
              page_size: 6,
              total_items: 2,
              total_pages: 1,
              has_more: false,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      vi.stubGlobal("fetch", fetchMock);

      const items = await searchLocations("Chicago");
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/locations\/\?q=Chicago&page=1&page_size=6$/),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(items).toHaveLength(1);
      expect(items[0].name).toBe("Chicago");
    });
  });

  describe("Frontend domain layer (src/domain)", () => {
    it("discriminates verified vs unverified locations and resolves corridor modes", () => {
      const verified = classifyLocation({
        name: "Trenton, NJ",
        lng: -74.7429,
        lat: 40.2171,
      });
      expect(verified.status).toBe("verified");
      if (verified.status === "verified") {
        expect(verified.location.lng).toBe(-74.7429);
      }

      const unverified = classifyLocation({ name: "  Chicago  " });
      expect(unverified).toEqual({ status: "unverified", name: "Chicago" });

      expect(
        resolveModeForLocations(
          { name: "Trenton, NJ", lng: -74.7429, lat: 40.2171 },
          { name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 },
          "demo",
        ),
      ).toBe("demo");

      expect(
        resolveModeForLocations(
          { name: "Chicago, IL", lng: -87.6298, lat: 41.8781 },
          { name: "Dallas, TX", lng: -96.797, lat: 32.7767 },
          "demo",
        ),
      ).toBe("live");
    });

    it("provides branded RouteId helpers and Spotter preset lanes", () => {
      const rid = asRouteId("r1");
      expect(rid).toBe("r1");
      expect(SPOTTER_PRESET_LANES.length).toBeGreaterThanOrEqual(4);
      expect(SPOTTER_PRESET_LANES[0].id).toBe("trenton-buffalo-demo");
    });
  });

  describe("QA audit regression fixes (QA-01..QA-27)", () => {
    it("QA-02 & QA-18: rejects negative/decimal/empty payload without silently reverting or stripping", () => {
      const onSubmit = vi.fn();
      const onLoadWeightChange = vi.fn();
      renderWithQueryClient(
        <ControlBar
          origin={{ name: "Trenton, NJ", lng: -74.7429, lat: 40.2171 }}
          destination={{ name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 }}
          departureUtc="2026-12-08T11:00:00Z"
          loadWeightLbs={42000}
          intervalMiles={25}
          loading={false}
          onOriginChange={vi.fn()}
          onDestinationChange={vi.fn()}
          onSwapLocations={vi.fn()}
          onDepartureChange={vi.fn()}
          onLoadWeightChange={onLoadWeightChange}
          onIntervalChange={vi.fn()}
          onSubmit={onSubmit}
        />,
      );

      const input = screen.getByLabelText(/Payload/i) as HTMLInputElement;
      fireEvent.focus(input);

      fireEvent.change(input, { target: { value: "-42000" } });
      expect(input.value).toBe("-42000");
      expect(screen.getByText(/positive whole number/i)).toBeInTheDocument();

      fireEvent.change(input, { target: { value: "42.5" } });
      expect(input.value).toBe("42.5");
      expect(screen.getByText(/no decimals/i)).toBeInTheDocument();

      fireEvent.change(input, { target: { value: "" } });
      fireEvent.blur(input);
      expect(input.value).toBe("");
      expect(screen.getByText(/Enter payload weight/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Calculate Routes/i }));
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("QA-07 & QA-10: blocks same origin/destination and out-of-window live departure", () => {
      const onSubmit = vi.fn();
      renderWithQueryClient(
        <ControlBar
          origin={{ name: "Trenton, NJ", lng: -74.7429, lat: 40.2171 }}
          destination={{ name: "Trenton, NJ", lng: -74.7429, lat: 40.2171 }}
          departureUtc="2026-01-08T11:00:00Z"
          loadWeightLbs={42000}
          intervalMiles={25}
          mode="live"
          loading={false}
          onOriginChange={vi.fn()}
          onDestinationChange={vi.fn()}
          onSwapLocations={vi.fn()}
          onDepartureChange={vi.fn()}
          onLoadWeightChange={vi.fn()}
          onIntervalChange={vi.fn()}
          onSubmit={onSubmit}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: /Calculate Routes/i }));
      expect(screen.getByText(/Origin and destination must be different/i)).toBeInTheDocument();
      expect(screen.getByText(/Live forecasts cover 1 day ago through 14 days ahead/i)).toBeInTheDocument();
      expect(onSubmit).not.toHaveBeenCalled();

      expect(
        validateLiveDepartureWindow("2026-01-08T11:00:00Z", new Date("2026-12-07T12:00:00Z")),
      ).not.toBeNull();
    });

    it("QA-03, QA-05, QA-08 & QA-19: supports keyboard fallback pins, dialog semantics, Escape close", () => {
      const onSelectRoute = vi.fn();
      const onSelectCheckpoint = vi.fn();
      const onCloseCheckpoint = vi.fn();

      render(
        <RouteMap
          routes={MOCK_ROUTES}
          selectedRouteId={asRouteId("r1")}
          selectedCheckpoint={MOCK_ROUTES[0].checkpoints[1]}
          originName="Trenton, NJ"
          destinationName="Buffalo, NY"
          heatmapFrames={[]}
          hourOffset={0}
          isPlaying={false}
          onTogglePlay={vi.fn()}
          onHourChange={vi.fn()}
          onSelectRoute={onSelectRoute}
          onSelectCheckpoint={onSelectCheckpoint}
          onCloseCheckpoint={onCloseCheckpoint}
        />,
      );

      // Keyboard-operable SVG checkpoint button
      const cpBtn = screen.getByRole("button", { name: /R1 checkpoint 2: I-81 \/ MP 194/i });
      fireEvent.keyDown(cpBtn, { key: "Enter" });
      expect(onSelectCheckpoint).toHaveBeenCalled();

      // Dialog semantics + Escape dismissal
      const dialog = screen.getByRole("dialog", { name: /Checkpoint details: I-81 \/ MP 194/i });
      expect(dialog).toBeInTheDocument();
      fireEvent.keyDown(dialog, { key: "Escape" });
      expect(onCloseCheckpoint).toHaveBeenCalledTimes(1);
    });

    it("QA-15 & QA-20: supports preset menu arrow navigation, Escape, and focus exit closure", () => {
      render(
        <div>
          <TopBar
            mode="demo"
            onSelectMode={vi.fn()}
            onSelectLane={vi.fn()}
          />
          <input aria-label="Outside field" />
        </div>,
      );

      const trigger = screen.getByRole("button", { name: /Demo replay/i });
      fireEvent.keyDown(trigger, { key: "ArrowDown" });
      const menu = screen.getByRole("menu");
      expect(menu).toBeInTheDocument();

      const items = menu.querySelectorAll("button");
      expect(items.length).toBeGreaterThanOrEqual(6);
      items[0].focus();
      fireEvent.keyDown(menu, { key: "ArrowDown" });
      expect(document.activeElement).toBe(items[1]);

      // Escape closes menu from anywhere in document and returns focus to trigger
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();

      // Focus leaving menu closes it
      fireEvent.click(trigger);
      expect(screen.getByRole("menu")).toBeInTheDocument();
      const outside = screen.getByLabelText("Outside field");
      fireEvent.blur(screen.getByRole("menu").parentElement!, { relatedTarget: outside });
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    it("QA-16, QA-22, QA-23, QA-24 & QA-27: aria-sort, overnight date, unknown coverage, and disclaimer", () => {
      const partialRoutes: RouteOption[] = [
        {
          ...MOCK_ROUTES[0],
          checkpoints: [
            MOCK_ROUTES[0].checkpoints[0],
            {
              ...MOCK_ROUTES[0].checkpoints[1],
              index: 2,
              label: "Key West, FL",
              eta_utc: "2026-12-11T05:08:00Z", // 00:08 ET next day
              temp_f: 72,
              wind_mph: null,
              rain_in_hr: null,
              snow_in_hr: null,
              risk_level: "unknown",
              risk_label: "Unknown",
              risk_score: null,
              reasons: ["Forecast unavailable at ETA"],
            },
          ],
          summary: {
            ...MOCK_ROUTES[0].summary,
            severe_miles: 0,
            high_miles: 0,
            unknown_miles: 36,
            coverage: 0.78,
            is_incomplete: true,
          },
          truck_warning: "Contains rural BLM segments — verify commercial truck access.",
        },
      ];

      render(
        <div>
          <RouteComparisonTable
            routes={partialRoutes}
            selectedRouteId={asRouteId("r1")}
            originName="Seattle, WA"
            destinationName="Key West, FL"
            departureUtc="2026-12-09T11:00:00Z"
            intervalMiles={50}
            routingDisclaimer="Driving times only — commercial truck restrictions and border delays are not verified."
            hasFormErrors={true}
            loading={false}
            onSelectRoute={vi.fn()}
          />
          <CheckpointDetailPanel
            route={partialRoutes[0]}
            originName="Seattle, WA"
            destinationName="Key West, FL"
            departureUtc="2026-12-09T11:00:00Z"
            intervalMiles={50}
            mode="live"
            hasFormErrors={true}
            selectedCheckpointIndex={null}
            onSelectCheckpoint={vi.fn()}
          />
        </div>,
      );

      const arrivalBtn = screen.getByRole("button", { name: /Arrival/i });
      fireEvent.click(arrivalBtn);
      expect(arrivalBtn.closest("th")).toHaveAttribute("aria-sort", "ascending");
      fireEvent.click(arrivalBtn);
      expect(arrivalBtn.closest("th")).toHaveAttribute("aria-sort", "descending");

      expect(screen.getByText(/36 mi unmeasured/i)).toBeInTheDocument();
      expect(screen.getByText(/78% covered/i)).toBeInTheDocument();
      expect(screen.getByText(/Dec 11 · 00:08 ET/i)).toBeInTheDocument();
      expect(screen.getByText(/Est\. from 50-mi checkpoints/i)).toBeInTheDocument();
      expect(screen.queryByText(/commercial truck restrictions/i)).not.toBeInTheDocument();
      expect(screen.getByText(/Showing last valid trip/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Forecast unavailable/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("Unavailable")).toBeInTheDocument();
    });

    it("QA-13: aligns ET arrival minute rounding with duration seconds", () => {
      // 06:00 ET (11:00:00Z) + 1h52m45s (rounds to 1h53m) -> 07:53 ET, not 07:52 ET
      expect(formatEtTimeOnly("2026-12-08T12:52:45Z")).toBe("07:53");
    });
  });

  describe("transitions.dev recipes (#04, #09, #12, #14)", () => {
    it("applies .t-text-swap to recommendation headline and .t-skel/.t-skeleton-reveal on loading reveal", () => {
      const { container, rerender } = render(
        <div>
          <RouteComparisonTable
            routes={[]}
            selectedRouteId=""
            originName="Trenton, NJ"
            destinationName="Buffalo, NY"
            loading={true}
            onSelectRoute={vi.fn()}
          />
          <CheckpointDetailPanel
            route={null}
            originName="Trenton, NJ"
            destinationName="Buffalo, NY"
            intervalMiles={25}
            loading={true}
            selectedCheckpointIndex={null}
            onSelectCheckpoint={vi.fn()}
          />
        </div>,
      );

      expect(container.querySelectorAll(".t-skel").length).toBeGreaterThan(20);

      rerender(
        <div>
          <RouteComparisonTable
            routes={MOCK_ROUTES}
            selectedRouteId={asRouteId("r1")}
            originName="Trenton, NJ"
            destinationName="Buffalo, NY"
            intervalMiles={25}
            recommendation={{
              recommended_code: "R1",
              fastest_code: "R3",
              severity_status: "recommended",
              headline: "38 min longer · avoids ~144 est. severe miles",
              subheadline: "Sub",
            }}
            loading={false}
            onSelectRoute={vi.fn()}
          />
          <CheckpointDetailPanel
            route={MOCK_ROUTES[0]}
            originName="Trenton, NJ"
            destinationName="Buffalo, NY"
            intervalMiles={25}
            loading={false}
            selectedCheckpointIndex={null}
            onSelectCheckpoint={vi.fn()}
          />
        </div>,
      );

      const headline = screen.getByText(/38 min longer · avoids ~144 est\. severe miles/i);
      expect(headline).toHaveClass("t-text-swap");
      expect(container.querySelectorAll(".t-skeleton-reveal").length).toBe(2);
    });

    it("completes 3-phase TextSwap transition cleanly back to visible idle state on headline update", async () => {
      vi.useFakeTimers();
      try {
        const { rerender } = render(
          <RouteComparisonTable
            routes={MOCK_ROUTES}
            selectedRouteId={asRouteId("r1")}
            originName="Trenton, NJ"
            destinationName="Buffalo, NY"
            intervalMiles={25}
            recommendation={{
              recommended_code: "R1",
              fastest_code: "R3",
              severity_status: "recommended",
              headline: "38 min longer · avoids ~144 est. severe miles",
              subheadline: "Sub",
            }}
            loading={false}
            onSelectRoute={vi.fn()}
          />,
        );

        rerender(
          <RouteComparisonTable
            routes={MOCK_ROUTES}
            selectedRouteId={asRouteId("r1")}
            originName="Trenton, NJ"
            destinationName="Buffalo, NY"
            intervalMiles={50}
            recommendation={{
              recommended_code: "R1",
              fastest_code: "R3",
              severity_status: "recommended",
              headline: "38 min longer · avoids ~131 est. severe miles",
              subheadline: "Sub",
            }}
            loading={false}
            onSelectRoute={vi.fn()}
          />,
        );

        const exiting = screen.getByText(/38 min longer · avoids ~144 est\. severe miles/i);
        expect(exiting).toHaveClass("is-exit");

        await vi.advanceTimersByTimeAsync(220);

        const settled = screen.getByText(/38 min longer · avoids ~131 est\. severe miles/i);
        expect(settled).toHaveClass("t-text-swap");
        expect(settled).not.toHaveClass("is-exit");
        expect(settled).not.toHaveClass("is-enter-start");
      } finally {
        vi.useRealTimers();
      }
    });

    it("applies .t-icon-swap on Forecast Play/Pause and Swap button, and .t-shake on invalid payload/submit", () => {
      const { container, rerender, client } = renderWithQueryClient(
        <div>
          <ControlBar
            origin={{ name: "" }}
            destination={{ name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 }}
            departureUtc="2026-12-08T11:00:00Z"
            loadWeightLbs={42000}
            intervalMiles={25}
            loading={false}
            onOriginChange={vi.fn()}
            onDestinationChange={vi.fn()}
            onSwapLocations={vi.fn()}
            onDepartureChange={vi.fn()}
            onLoadWeightChange={vi.fn()}
            onIntervalChange={vi.fn()}
            onSubmit={vi.fn()}
          />
          <RouteMap
            routes={MOCK_ROUTES}
            selectedRouteId={asRouteId("r1")}
            selectedCheckpoint={null}
            originName="Trenton, NJ"
            destinationName="Buffalo, NY"
            heatmapFrames={[]}
            hourOffset={0}
            isPlaying={false}
            onTogglePlay={vi.fn()}
            onHourChange={vi.fn()}
            onSelectRoute={vi.fn()}
            onSelectCheckpoint={vi.fn()}
          />
        </div>,
      );

      const swapBtn = screen.getByRole("button", { name: /Swap origin and destination/i });
      const swapIconSlot = swapBtn.querySelector(".t-icon-swap");
      expect(swapIconSlot).toHaveAttribute("data-state", "a");
      fireEvent.click(swapBtn);
      expect(swapIconSlot).toHaveAttribute("data-state", "b");

      const playBtn = screen.getByRole("button", { name: /Play forecast playback/i });
      expect(playBtn.querySelector(".t-icon-swap")).toHaveAttribute("data-state", "a");

      rerender(
        <QueryClientProvider client={client}>
          <div>
            <ControlBar
              origin={{ name: "" }}
              destination={{ name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 }}
              departureUtc="2026-12-08T11:00:00Z"
              loadWeightLbs={42000}
              intervalMiles={25}
              loading={false}
              onOriginChange={vi.fn()}
              onDestinationChange={vi.fn()}
              onSwapLocations={vi.fn()}
              onDepartureChange={vi.fn()}
              onLoadWeightChange={vi.fn()}
              onIntervalChange={vi.fn()}
              onSubmit={vi.fn()}
            />
            <RouteMap
              routes={MOCK_ROUTES}
              selectedRouteId={asRouteId("r1")}
              selectedCheckpoint={null}
              originName="Trenton, NJ"
              destinationName="Buffalo, NY"
              heatmapFrames={[]}
              hourOffset={0}
              isPlaying={true}
              onTogglePlay={vi.fn()}
              onHourChange={vi.fn()}
              onSelectRoute={vi.fn()}
              onSelectCheckpoint={vi.fn()}
            />
          </div>
        </QueryClientProvider>,
      );

      const pauseBtn = screen.getByRole("button", { name: /Pause forecast playback/i });
      expect(pauseBtn.querySelector(".t-icon-swap")).toHaveAttribute("data-state", "b");

      const payloadInput = screen.getByLabelText(/Payload/i);
      const payloadShakeWrap = payloadInput.closest(".t-shake")!;
      fireEvent.change(payloadInput, { target: { value: "-42000" } });
      expect(payloadShakeWrap).toHaveClass("is-shaking");
      fireEvent.animationEnd(payloadShakeWrap);
      expect(payloadShakeWrap).not.toHaveClass("is-shaking");

      fireEvent.click(screen.getByRole("button", { name: /Calculate Routes/i }));
      expect(container.querySelectorAll(".t-shake.is-shaking").length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("QA batch regression fixes (RW-01..RW-41)", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("RW-31: converts ET local datetime inputs accurately across DST transitions", () => {
      const springUtc = etLocalInputToUtcIso("2027-03-14T05:00");
      expect(springUtc).toBe("2027-03-14T09:00:00.000Z");
      expect(toEtLocalInputValue(springUtc)).toBe("2027-03-14T05:00");

      const fallUtc = etLocalInputToUtcIso("2027-11-07T03:00");
      expect(fallUtc).toBe("2027-11-07T08:00:00.000Z");
      expect(toEtLocalInputValue(fallUtc)).toBe("2027-11-07T03:00");
    });

    it("RW-22 & RW-09: default Live departure stays inside window and URL state round-trips", () => {
      const now = new Date("2026-12-15T14:22:00.000Z");
      const dep = getDefaultLiveDepartureUtc(now);
      expect(validateLiveDepartureWindow(dep, now)).toBeNull();

      const search = buildUrlTripSearch({
        mode: "live",
        origin: { name: "Chicago, IL", lat: 41.8781, lng: -87.6298 },
        destination: { name: "Dallas, TX", lat: 32.7767, lng: -96.797 },
        departureUtc: dep,
        loadWeightLbs: 40000,
        intervalMiles: 50,
      });
      const parsed = parseUrlTripState(search);
      expect(parsed.mode).toBe("live");
      expect(parsed.origin?.name).toBe("Chicago, IL");
      expect(parsed.destination?.name).toBe("Dallas, TX");
      expect(parsed.loadWeightLbs).toBe(40000);
      expect(parsed.intervalMiles).toBe(50);
    });

    it("RW-18 & RW-41: rejects empty routes[] array and annotates non-JSON HTTP errors", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              origin: { name: "Trenton, NJ" },
              destination: { name: "Buffalo, NY" },
              recommendation: { headline: "0 routes" },
              routes: [],
              heatmap_frames: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        ),
      );

      await expect(
        analyzeRoutes({
          origin: { name: "Trenton, NJ", lat: 40.2171, lng: -74.7429 },
          destination: { name: "Buffalo, NY", lat: 42.8864, lng: -78.8784 },
          departure_time: "2026-12-08T11:00:00Z",
          load_weight_lbs: 42000,
          interval_miles: 25,
          mode: "demo",
        }),
      ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response("<html>502 Bad Gateway</html>", {
            status: 502,
            headers: { "Content-Type": "text/html" },
          }),
        ),
      );

      await expect(
        analyzeRoutes({
          origin: { name: "Trenton, NJ", lat: 40.2171, lng: -74.7429 },
          destination: { name: "Buffalo, NY", lat: 42.8864, lng: -78.8784 },
          departure_time: "2026-12-08T11:00:00Z",
          load_weight_lbs: 42000,
          interval_miles: 25,
          mode: "live",
        }),
      ).rejects.toMatchObject({ status: 502, message: expect.stringContaining("HTTP 502") });
    });

    it("RW-26: useForecastPlayer initializes at hour 0 by default", () => {
      function Probe() {
        const { hourOffset } = useForecastPlayer();
        return <span data-testid="hour-offset">{hourOffset}</span>;
      }
      render(<Probe />);
      expect(screen.getByTestId("hour-offset")).toHaveTextContent("0");
    });

    it("updates checkpoints with reached/current status and cumulative weather delay during forecast playback", () => {
      // At 0h idle, playback is inactive
      const idle = computeRoutePlayback(MOCK_ROUTES[0], "2026-12-08T11:00:00Z", 0, false);
      expect(idle.active).toBe(false);

      // At +2h playing on MOCK_ROUTES[0], cp1 (0s) is reached while cp2 (2h + severe weather delay) is current en-route
      const step2 = computeRoutePlayback(MOCK_ROUTES[0], "2026-12-08T11:00:00Z", 2, true);
      expect(step2.active).toBe(true);
      expect(step2.byIndex[1].status).toBe("reached");
      expect(step2.byIndex[2].status).toBe("current");
      expect(step2.totalDelayMinutes).toBeGreaterThan(0);

      render(
        <CheckpointDetailPanel
          route={MOCK_ROUTES[0]}
          originName="Trenton, NJ"
          destinationName="Buffalo, NY"
          departureUtc="2026-12-08T11:00:00Z"
          intervalMiles={25}
          forecastHourOffset={2}
          isForecastPlaying={true}
          selectedCheckpointIndex={null}
          onSelectCheckpoint={vi.fn()}
        />,
      );

      expect(screen.getByText(/Reached 1\/2/i)).toBeInTheDocument();
      expect(screen.getByText(/\+\d+m delay vs ETA/i)).toBeInTheDocument();
      expect(screen.getByText("Reached")).toBeInTheDocument();
      expect(screen.getByText("En route")).toBeInTheDocument();
    });

    it("renders Option C Driver / Dispatch Guidance across all risk tiers and sub-threshold states", () => {
      const baseCp = MOCK_ROUTES[0].checkpoints[0];

      // Low sub-threshold variants
      expect(getCheckpointRiskGuidance(baseCp)).toMatchObject({
        text: "Normal highway run",
        tone: "low",
      });
      expect(
        getCheckpointRiskGuidance({ ...baseCp, temp_f: 28 }),
      ).toMatchObject({
        text: "Watch bridges (≤32°F)",
        tone: "ice",
      });
      expect(
        getCheckpointRiskGuidance({ ...baseCp, temp_f: 31, snow_in_hr: 0.22 }),
      ).toMatchObject({
        text: "Light snow · slick spots",
        tone: "ice",
      });
      expect(
        getCheckpointRiskGuidance({ ...baseCp, temp_f: 35, snow_in_hr: 0.08 }),
      ).toMatchObject({
        text: "Wet roads · light snow",
        tone: "low",
      });
      expect(
        getCheckpointRiskGuidance({ ...baseCp, temp_f: 38, rain_in_hr: 0.05 }),
      ).toMatchObject({
        text: "Wet pavement",
        tone: "low",
      });
      expect(
        getCheckpointRiskGuidance({ ...baseCp, temp_f: 31, rain_in_hr: 0.04 }),
      ).toMatchObject({
        text: "Black ice alert (≤32°F)",
        tone: "ice",
      });
      expect(
        getCheckpointRiskGuidance({ ...baseCp, temp_f: 42, wind_mph: 19 }),
      ).toMatchObject({
        text: "Minor crosswind",
        tone: "low",
      });

      // Moderate variants
      expect(
        getCheckpointRiskGuidance({
          ...baseCp,
          risk_level: "moderate",
          wind_mph: 29,
          reasons: ["Wind 29 mph (Moderate)"],
        }),
      ).toMatchObject({
        text: "Moderate crosswind",
        tone: "moderate",
      });
      expect(
        getCheckpointRiskGuidance({
          ...baseCp,
          risk_level: "moderate",
          snow_in_hr: 0.58,
          reasons: ["Snow 0.58 in/hr (Moderate)"],
        }),
      ).toMatchObject({
        text: "Steady snow · reduce speed",
        tone: "moderate",
      });

      // High single & compound variants
      expect(
        getCheckpointRiskGuidance({
          ...baseCp,
          risk_level: "high",
          snow_in_hr: 1.35,
          reasons: ["Snow 1.35 in/hr (High)"],
        }),
      ).toMatchObject({
        text: "Low visibility · slow down",
        tone: "high",
      });
      expect(
        getCheckpointRiskGuidance({
          ...baseCp,
          risk_level: "high",
          snow_in_hr: 1.2,
          wind_mph: 36,
          reasons: ["Snow 1.2 in/hr (High)", "Wind 36 mph (High)"],
        }),
      ).toMatchObject({
        text: "Blowing snow · slow down",
        tone: "high",
      });

      // Severe load override vs whiteout + load
      expect(
        getCheckpointRiskGuidance({
          ...baseCp,
          risk_level: "severe",
          wind_mph: 39,
          load_override_applied: true,
          reasons: ["Wind 39 mph + load >40k lb (Severe)"],
        }),
      ).toMatchObject({
        text: "Rollover risk (>40k lb)",
        tone: "severe",
      });
      expect(
        getCheckpointRiskGuidance({
          ...baseCp,
          risk_level: "severe",
          snow_in_hr: 2.15,
          wind_mph: 38,
          load_override_applied: true,
          reasons: ["Snow 2.15 in/hr (Severe)"],
        }),
      ).toMatchObject({
        text: "Whiteout + rollover risk",
        tone: "severe",
      });

      // No Travel variants
      expect(
        getCheckpointRiskGuidance({
          ...baseCp,
          risk_level: "no_travel",
          wind_mph: 48,
          load_override_applied: true,
          reasons: ["Wind 48 mph + load >30k lb (No Travel)"],
        }),
      ).toMatchObject({
        text: "Do not travel · load wind limit",
        tone: "no_travel",
      });
      expect(
        getCheckpointRiskGuidance({
          ...baseCp,
          risk_level: "no_travel",
          wind_mph: 40,
          reasons: ["Extreme road closure (No Travel)"],
        }),
      ).toMatchObject({
        text: "Do not travel · delay departure",
        tone: "no_travel",
      });

      // Unknown
      expect(
        getCheckpointRiskGuidance({
          ...baseCp,
          risk_level: "unknown",
          wind_mph: null,
          rain_in_hr: null,
          snow_in_hr: null,
          temp_f: null,
          reasons: ["Forecast unavailable at ETA"],
        }),
      ).toMatchObject({
        text: "Unverified · check NWS",
        tone: "unknown",
      });

      // Rendered CheckpointDetailPanel shows Option C guidance (including Unknown Check NWS) without "—" placeholders
      const routeWithUnknown: RouteOption = {
        ...MOCK_ROUTES[0],
        checkpoints: [
          MOCK_ROUTES[0].checkpoints[0],
          MOCK_ROUTES[0].checkpoints[1],
          {
            ...MOCK_ROUTES[0].checkpoints[1],
            index: 3,
            label: "Buffalo, NY (Destination)",
            risk_level: "unknown",
            risk_label: "Unknown",
            risk_score: null,
            wind_mph: null,
            rain_in_hr: null,
            snow_in_hr: null,
            temp_f: null,
            reasons: ["Forecast unavailable at ETA"],
          },
        ],
      };

      const { container } = render(
        <CheckpointDetailPanel
          route={routeWithUnknown}
          originName="Trenton, NJ"
          destinationName="Buffalo, NY"
          departureUtc="2026-12-08T11:00:00Z"
          intervalMiles={25}
          selectedCheckpointIndex={null}
          onSelectCheckpoint={vi.fn()}
        />,
      );

      expect(screen.getByRole("columnheader", { name: "Stop number" })).toBeInTheDocument();
      expect(screen.getByText("Normal highway run")).toBeInTheDocument();
      expect(screen.getByText("Low visibility · slow down")).toBeInTheDocument();
      expect(screen.getByText("Unavailable")).toBeInTheDocument();
      expect(screen.getByText("Check NWS")).toBeInTheDocument();
      expect(container.querySelectorAll(".checkpoint-reason")).toHaveLength(3);
      expect(screen.queryByText("—")).not.toBeInTheDocument();
    });

    it("renders Tier 1 dispatch features: verdict, corridor highways, Load rule row, named inspect, and Copy brief", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });

      const routesWithHighways: RouteOption[] = [
        {
          ...MOCK_ROUTES[0],
          corridor_highways: "I-78 / I-80 / I-81",
        },
        {
          ...MOCK_ROUTES[1],
          corridor_highways: "I-95 / I-87 / I-90",
          summary: {
            ...MOCK_ROUTES[1].summary,
            load_override_count: 6,
          },
        },
      ];

      render(
        <div>
          <RouteComparisonTable
            routes={routesWithHighways}
            selectedRouteId={asRouteId("r1")}
            originName="Trenton, NJ"
            destinationName="Buffalo, NY"
            intervalMiles={25}
            loadWeightLbs={42000}
            recommendation={{
              recommended_code: "R1",
              fastest_code: "R3",
              severity_status: "recommended",
              dispatch_verdict: "Go · Caution",
              headline: "20 min longer · avoids 38 severe miles",
              subheadline: "Tradeoff summary",
            }}
            inspectRouteCode="R3"
            inspectLabel="Jump to R3's worst stretch"
            recommendedWorstCode="R1"
            recommendedWorstLabel="Jump to R1's worst stretch"
            loading={false}
            onInspectWorst={vi.fn()}
            onInspectRecommendedWorst={vi.fn()}
            onSelectRoute={vi.fn()}
          />
          <CheckpointDetailPanel
            route={routesWithHighways[0]}
            originName="Trenton, NJ"
            destinationName="Buffalo, NY"
            intervalMiles={25}
            selectedCheckpointIndex={null}
            onSelectCheckpoint={vi.fn()}
          />
        </div>,
      );

      expect(screen.getByText(/Go · Caution · Pick R1/i)).toBeInTheDocument();
      expect(screen.getByText("I-78 / I-80 / I-81")).toBeInTheDocument();
      expect(screen.getByText("I-95 / I-87 / I-90")).toBeInTheDocument();
      expect(screen.getByText(/via I-78 \/ I-80 \/ I-81/i)).toBeInTheDocument();
      expect(screen.getByText("6 stops")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Inspect worst stretch on R3/i })).toHaveTextContent(
        "Inspect R3 worst",
      );
      expect(screen.getByRole("button", { name: /Inspect worst stretch on R1/i })).toHaveTextContent(
        "Inspect R1",
      );

      fireEvent.click(screen.getByRole("button", { name: /Copy dispatch brief/i }));
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledTimes(1);
      });
      const copied = writeText.mock.calls[0][0] as string;
      expect(copied).toContain("GO · CAUTION: Trenton, NJ -> Buffalo, NY (42,000 lb) | R1 via I-78 / I-80 / I-81");
      expect(copied).toContain("20 min longer · avoids 38 severe miles");

      const holdBrief = formatDispatchBrief({
        originName: "Denver, CO",
        destinationName: "Salt Lake City, UT",
        loadWeightLbs: 42000,
        recommendation: {
          recommended_code: null,
          fastest_code: "R1",
          severity_status: "danger",
          dispatch_verdict: "Don't roll yet",
          headline: "All routes hit severe weather",
          subheadline: "Delay departure",
        },
        routes: routesWithHighways,
      });
      expect(holdBrief).toContain("DON'T ROLL YET: Denver, CO -> Salt Lake City, UT (42,000 lb)");
    });
  });

  describe("Custom DepartureDateTimePicker and ForecastHourSelect", () => {
    it("opens custom ET calendar dialog, navigates months, selects date & quick time, and closes via Done/Escape/outside click", () => {
      const onDepartureChange = vi.fn();
      const { container } = renderWithQueryClient(
        <div>
          <ControlBar
            origin={{ name: "Trenton, NJ", lng: -74.7429, lat: 40.2171 }}
            destination={{ name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 }}
            departureUtc="2026-12-08T11:00:00Z"
            loadWeightLbs={42000}
            intervalMiles={25}
            loading={false}
            onOriginChange={vi.fn()}
            onDestinationChange={vi.fn()}
            onSwapLocations={vi.fn()}
            onDepartureChange={onDepartureChange}
            onLoadWeightChange={vi.fn()}
            onIntervalChange={vi.fn()}
            onSubmit={vi.fn()}
          />
          <button type="button">Outside target</button>
        </div>,
      );

      expect(container.querySelector('input[type="datetime-local"]')).toBeNull();

      const trigger = document.getElementById("departure-input") as HTMLButtonElement;
      expect(trigger).toBeInTheDocument();
      fireEvent.click(trigger);

      const dialog = screen.getByRole("dialog", {
        name: /Choose departure date and time \(Eastern Time\)/i,
      });
      expect(dialog).toBeInTheDocument();
      expect(screen.getByText("December 2026")).toBeInTheDocument();

      // Navigate to next month and back
      fireEvent.click(screen.getByRole("button", { name: "Next month" }));
      expect(screen.getByText("January 2027")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
      expect(screen.getByText("December 2026")).toBeInTheDocument();

      // Select Dec 10, 2026 -> 06:00 ET = 11:00 UTC
      fireEvent.click(screen.getByRole("button", { name: /Thursday, December 10, 2026/i }));
      expect(onDepartureChange).toHaveBeenLastCalledWith("2026-12-10T11:00:00.000Z");

      // Quick-pick 12:00 ET (for current prop 2026-12-08) -> 17:00 UTC
      fireEvent.click(screen.getByRole("button", { name: "12:00" }));
      expect(onDepartureChange).toHaveBeenLastCalledWith("2026-12-08T17:00:00.000Z");

      // Edit hour/minute inputs and press Enter -> closes and returns focus to trigger
      const hourInput = screen.getByLabelText("Departure hour (ET)") as HTMLInputElement;
      const minuteInput = screen.getByLabelText("Departure minute (ET)") as HTMLInputElement;
      fireEvent.change(hourInput, { target: { value: "09" } });
      expect(onDepartureChange).toHaveBeenLastCalledWith("2026-12-08T14:00:00.000Z");

      fireEvent.change(minuteInput, { target: { value: "30" } });
      fireEvent.keyDown(minuteInput, { key: "Enter" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(document.activeElement).toBe(trigger);

      // Reopen and close with Escape
      fireEvent.click(trigger);
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(document.activeElement).toBe(trigger);

      // Reopen and close with Done button
      fireEvent.click(trigger);
      fireEvent.click(screen.getByRole("button", { name: "Done" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(document.activeElement).toBe(trigger);

      // Reopen and close via outside mousedown
      fireEvent.click(trigger);
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      fireEvent.mouseDown(screen.getByRole("button", { name: "Outside target" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("renders custom ForecastHourSelect listbox with 49 hours, keyboard navigation, and click selection", () => {
      const onHourChange = vi.fn();
      const frames = Array.from({ length: 49 }, (_, idx) => ({
        hour_offset: idx,
        timestamp_utc: new Date(Date.UTC(2026, 11, 8, 11 + idx, 0, 0)).toISOString(),
        points: [],
      }));

      const { container } = render(
        <div>
          <ForecastHourSelect
            heatmapFrames={frames}
            hourOffset={0}
            onChange={onHourChange}
          />
          <button type="button">Outside forecast target</button>
        </div>,
      );

      expect(container.querySelector("select")).toBeNull();

      const trigger = screen.getByRole("button", { name: "Select forecast hour" });
      expect(trigger).toHaveAttribute("aria-expanded", "false");

      fireEvent.click(trigger);
      expect(trigger).toHaveAttribute("aria-expanded", "true");

      const listbox = screen.getByRole("listbox", { name: /Forecast hours \(0 to 48h\)/i });
      expect(listbox).toBeInTheDocument();
      const options = screen.getAllByRole("option");
      expect(options).toHaveLength(49);
      expect(options[0]).toHaveAttribute("aria-selected", "true");

      // Click +6h option
      fireEvent.click(options[6]);
      expect(onHourChange).toHaveBeenCalledWith(6);
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      expect(document.activeElement).toBe(trigger);

      // Keyboard: ArrowDown opens, End jumps to 48, Enter selects 48
      fireEvent.keyDown(trigger, { key: "ArrowDown" });
      expect(screen.getByRole("listbox")).toBeInTheDocument();
      fireEvent.keyDown(trigger, { key: "End" });
      fireEvent.keyDown(trigger, { key: "Enter" });
      expect(onHourChange).toHaveBeenLastCalledWith(48);
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      expect(document.activeElement).toBe(trigger);

      // Escape closes listbox and focuses trigger
      fireEvent.click(trigger);
      expect(screen.getByRole("listbox")).toBeInTheDocument();
      fireEvent.keyDown(trigger, { key: "Escape" });
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      expect(document.activeElement).toBe(trigger);

      // Outside mousedown closes listbox
      fireEvent.click(trigger);
      expect(screen.getByRole("listbox")).toBeInTheDocument();
      fireEvent.mouseDown(screen.getByRole("button", { name: "Outside forecast target" }));
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });

    it("labels borrowed checkpoint forecasts as estimates in table and map card", () => {
      const estimatedRoute: RouteOption = {
        ...MOCK_ROUTES[0],
        checkpoints: [
          {
            ...MOCK_ROUTES[0].checkpoints[0],
            weather_is_estimate: false,
          },
          {
            ...MOCK_ROUTES[0].checkpoints[1],
            weather_is_estimate: true,
          },
        ],
      };

      render(
        <div>
          <CheckpointDetailPanel
            route={estimatedRoute}
            originName="Trenton, NJ"
            destinationName="Buffalo, NY"
            intervalMiles={25}
            selectedCheckpointIndex={null}
            onSelectCheckpoint={vi.fn()}
          />
          <CheckpointCard checkpoint={estimatedRoute.checkpoints[1]} routeCode="R1" />
        </div>,
      );

      expect(screen.getByText("Est.")).toBeInTheDocument();
      expect(screen.getByText("Est. forecast")).toBeInTheDocument();

      render(
        <RouteComparisonTable
          routes={[estimatedRoute]}
          selectedRouteId={estimatedRoute.id}
          originName="Los Angeles, CA"
          destinationName="Dallas, TX"
          intervalMiles={10}
          loading={false}
          onSelectRoute={vi.fn()}
        />,
      );
      expect(screen.getByText(/sample up to 80 weather sites per request/i)).toBeInTheDocument();
    });

    it("keeps the MapPin icon in LocationCombobox input instead of showing a duplicate spinner while searching", () => {
      vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(() => {}));

      const { container } = renderWithQueryClient(
        <ControlBar
          origin={{ name: "" }}
          destination={{ name: "Buffalo, NY", lng: -78.8784, lat: 42.8864 }}
          departureUtc="2026-12-08T11:00:00Z"
          loadWeightLbs={42000}
          intervalMiles={25}
          loading={false}
          onOriginChange={vi.fn()}
          onDestinationChange={vi.fn()}
          onSwapLocations={vi.fn()}
          onDepartureChange={vi.fn()}
          onLoadWeightChange={vi.fn()}
          onIntervalChange={vi.fn()}
          onSubmit={vi.fn()}
        />,
      );

      const originInput = screen.getByRole("combobox", { name: /Origin/i });
      fireEvent.focus(originInput);
      fireEvent.change(originInput, { target: { value: "Pittsburgh" } });

      expect(screen.getByText("Searching...")).toBeInTheDocument();
      // Only the dropdown list shows the spinner, not the input's location icon
      const spinners = container.querySelectorAll(".animate-spin");
      expect(spinners).toHaveLength(1);
      expect(spinners[0].closest('[role="listbox"]')).not.toBeNull();
    });
  });
});
