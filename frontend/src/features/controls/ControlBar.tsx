import { useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Route as RouteIcon,
  Truck,
  X,
} from "lucide-react";
import {
  areSameLocation,
  isVerifiedLocation,
  resolveModeForLocations,
  validateLiveDepartureWindow,
  type CheckpointInterval,
  type DataMode,
  type LocationValue,
} from "../../domain";
import { DepartureDateTimePicker } from "./DepartureDateTimePicker";
import { LocationCombobox } from "./LocationCombobox";

function validateDepartureYear(isoUtc: string): string | null {
  const parsed = new Date(isoUtc);
  if (Number.isNaN(parsed.getTime())) {
    return "Enter a valid departure date and time.";
  }
  const year = parsed.getUTCFullYear();
  if (year < 2020 || year > 2035) {
    return "Choose a departure year between 2020 and 2035.";
  }
  return null;
}

const MAX_PAYLOAD_LBS = 200000;

function validatePayloadInput(
  raw: string,
): { valid: true; value: number } | { valid: false; error: string } {
  const trimmed = raw.replace(/,/g, "").trim();
  if (!trimmed) {
    return { valid: false, error: "Enter payload weight" };
  }
  if (/^-/.test(trimmed)) {
    return { valid: false, error: "Payload must be a positive whole number" };
  }
  if (/\./.test(trimmed)) {
    return { valid: false, error: "Enter whole pounds (no decimals)" };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { valid: false, error: "Enter a valid whole number in pounds" };
  }
  const val = Number(trimmed);
  if (!Number.isFinite(val) || val > MAX_PAYLOAD_LBS) {
    return { valid: false, error: "Max 200,000 lb" };
  }
  return { valid: true, value: val };
}

interface ControlBarProps {
  origin: LocationValue;
  destination: LocationValue;
  departureUtc: string;
  loadWeightLbs: number;
  intervalMiles: CheckpointInterval;
  mode?: DataMode;
  loading: boolean;
  onOriginChange: (next: LocationValue) => void;
  onDestinationChange: (next: LocationValue) => void;
  onSwapLocations: () => void;
  onDepartureChange: (isoUtc: string) => void;
  onLoadWeightChange: (lbs: number) => void;
  onIntervalChange: (interval: CheckpointInterval) => void;
  onCancel?: () => void;
  onValidationStateChange?: (hasErrors: boolean) => void;
  onPrefetchInterval?: (interval: CheckpointInterval) => void;
  onPrefetchSwap?: () => void;
  onSubmit: () => void;
}

export function ControlBar({
  origin,
  destination,
  departureUtc,
  loadWeightLbs,
  intervalMiles,
  mode = "demo",
  loading,
  onOriginChange,
  onDestinationChange,
  onSwapLocations,
  onDepartureChange,
  onLoadWeightChange,
  onIntervalChange,
  onCancel,
  onValidationStateChange,
  onPrefetchInterval,
  onPrefetchSwap,
  onSubmit,
}: ControlBarProps) {
  const [weightFocused, setWeightFocused] = useState(false);
  const [weightText, setWeightText] = useState(() =>
    new Intl.NumberFormat("en-US").format(loadWeightLbs),
  );
  const lastSyncedWeightRef = useRef(loadWeightLbs);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [swapIconState, setSwapIconState] = useState<"a" | "b">("a");
  const [shaking, setShaking] = useState<{
    origin: boolean;
    destination: boolean;
    departure: boolean;
    payload: boolean;
  }>({ origin: false, destination: false, departure: false, payload: false });
  const prevPayloadErrorRef = useRef<string | undefined>(undefined);
  const [submittedErrors, setSubmittedErrors] = useState<{
    origin?: string;
    destination?: string;
    departure?: string;
  }>({});

  const triggerShake = (field: keyof typeof shaking) => {
    setShaking((prev) => {
      if (!prev[field]) {
        return { ...prev, [field]: true };
      }
      window.requestAnimationFrame(() => {
        setShaking((cur) => ({ ...cur, [field]: true }));
      });
      return { ...prev, [field]: false };
    });
  };

  useEffect(() => {
    if (!weightFocused && loadWeightLbs !== lastSyncedWeightRef.current) {
      lastSyncedWeightRef.current = loadWeightLbs;
      setWeightText(new Intl.NumberFormat("en-US").format(loadWeightLbs));
    }
  }, [loadWeightLbs, weightFocused]);

  useEffect(() => {
    if (!loading) {
      setElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [loading]);

  const weightValidation = validatePayloadInput(weightText);
  const weightError = weightValidation.valid ? undefined : weightValidation.error;

  const sameEndpoints =
    isVerifiedLocation(origin) &&
    isVerifiedLocation(destination) &&
    areSameLocation(origin, destination);

  const originError =
    submittedErrors.origin && !isVerifiedLocation(origin) ? submittedErrors.origin : undefined;
  const destError = sameEndpoints
    ? submittedErrors.destination
    : submittedErrors.destination && !isVerifiedLocation(destination)
      ? submittedErrors.destination
      : undefined;

  const effectiveMode = resolveModeForLocations(origin, destination, mode);
  const yearDepError = validateDepartureYear(departureUtc);
  const liveDepError =
    effectiveMode === "live" ? validateLiveDepartureWindow(departureUtc) : null;
  const departureError =
    (submittedErrors.departure && (yearDepError || liveDepError)) || yearDepError || undefined;

  const hasValidationErrors = Boolean(
    originError || destError || weightError || departureError,
  );

  useEffect(() => {
    onValidationStateChange?.(hasValidationErrors);
  }, [hasValidationErrors, onValidationStateChange]);

  const intervals: CheckpointInterval[] = [10, 25, 50];

  const handleWeightFocus = () => {
    setWeightFocused(true);
    setWeightText((prev) => prev.replace(/,/g, ""));
  };

  const handleWeightChange = (raw: string) => {
    setWeightText(raw);
    const parsed = validatePayloadInput(raw);
    if (parsed.valid) {
      prevPayloadErrorRef.current = undefined;
      lastSyncedWeightRef.current = parsed.value;
      onLoadWeightChange(parsed.value);
    } else if (parsed.error !== prevPayloadErrorRef.current) {
      prevPayloadErrorRef.current = parsed.error;
      if (raw.trim().length > 0) {
        triggerShake("payload");
      }
    }
  };

  const handleWeightBlur = () => {
    setWeightFocused(false);
    const parsed = validatePayloadInput(weightText);
    if (parsed.valid) {
      lastSyncedWeightRef.current = parsed.value;
      onLoadWeightChange(parsed.value);
      setWeightText(new Intl.NumberFormat("en-US").format(parsed.value));
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: {
      origin?: string;
      destination?: string;
      departure?: string;
    } = {};

    if (!origin.name.trim()) {
      nextErrors.origin = "Enter an origin";
    } else if (!isVerifiedLocation(origin)) {
      nextErrors.origin = "Select an origin from the dropdown suggestions";
    }

    if (!destination.name.trim()) {
      nextErrors.destination = "Enter a destination";
    } else if (!isVerifiedLocation(destination)) {
      nextErrors.destination = "Select a destination from the dropdown suggestions";
    } else if (areSameLocation(origin, destination)) {
      nextErrors.destination = "Origin and destination must be different locations";
    }

    if (yearDepError) {
      nextErrors.departure = yearDepError;
    } else if (liveDepError) {
      nextErrors.departure = liveDepError;
    }

    if (
      nextErrors.origin ||
      nextErrors.destination ||
      nextErrors.departure ||
      weightError
    ) {
      setSubmittedErrors(nextErrors);
      if (nextErrors.origin) {
        triggerShake("origin");
        document.getElementById("origin-input")?.focus();
      }
      if (nextErrors.destination) {
        triggerShake("destination");
        if (!nextErrors.origin) document.getElementById("destination-input")?.focus();
      }
      if (nextErrors.departure) {
        triggerShake("departure");
        if (!nextErrors.origin && !nextErrors.destination) {
          document.getElementById("departure-input")?.focus();
        }
      }
      if (weightError) {
        triggerShake("payload");
        if (!nextErrors.origin && !nextErrors.destination && !nextErrors.departure) {
          document.getElementById("payload-input")?.focus();
        }
      }
      return;
    }

    setSubmittedErrors({});
    onSubmit();
  };

  const activeWeightForRule = weightValidation.valid
    ? weightValidation.value
    : loadWeightLbs;

  return (
    <form
      onSubmit={handleFormSubmit}
      noValidate
      className="relative z-30 border-b border-slate-200/80 bg-white"
    >
      <div
        className={`dashboard-shell route-form py-2.5 ${
          originError || destError || departureError || weightError ? "md:pb-6" : ""
        }`}
      >
        {/* Origin + Swap + Destination */}
        <div className="route-form-locations grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
          <div
            onAnimationEnd={() => setShaking((s) => ({ ...s, origin: false }))}
            className={`relative min-w-0 t-shake${shaking.origin ? " is-shaking" : ""}`}
          >
            <LocationCombobox
              id="origin-input"
              label="Origin"
              value={origin}
              placeholder="e.g., Trenton, NJ"
              error={originError}
              onChange={(next) => {
                onOriginChange(next);
                if (
                  isVerifiedLocation(next) ||
                  (next.name.trim() && submittedErrors.origin === "Enter an origin")
                ) {
                  setSubmittedErrors((prev) => ({ ...prev, origin: undefined }));
                }
              }}
            />
            {originError && (
              <p
                id="origin-input-error"
                role="alert"
                className="mt-1 text-[11px] font-semibold leading-tight text-red-700 md:absolute md:top-full md:left-0 md:z-10 md:w-max md:max-w-[260px]"
              >
                {originError}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setSwapIconState((prev) => (prev === "a" ? "b" : "a"));
              onSwapLocations();
            }}
            onMouseEnter={onPrefetchSwap}
            onFocus={onPrefetchSwap}
            title="Swap origin and destination"
            aria-label="Swap origin and destination"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus:outline-none"
          >
            <span className="t-icon-swap" data-state={swapIconState} aria-hidden="true">
              <span className="t-icon" data-icon="a">
                <ArrowLeftRight className="h-3.5 w-3.5" />
              </span>
              <span className="t-icon" data-icon="b">
                <ArrowLeftRight className="h-3.5 w-3.5 rotate-180" />
              </span>
            </span>
          </button>
          <div
            onAnimationEnd={() => setShaking((s) => ({ ...s, destination: false }))}
            className={`relative min-w-0 t-shake${shaking.destination ? " is-shaking" : ""}`}
          >
            <LocationCombobox
              id="destination-input"
              label="Destination"
              value={destination}
              placeholder="e.g., Buffalo, NY"
              error={destError}
              onChange={(next) => {
                onDestinationChange(next);
                if (
                  (isVerifiedLocation(next) && !areSameLocation(origin, next)) ||
                  (next.name.trim() && submittedErrors.destination === "Enter a destination")
                ) {
                  setSubmittedErrors((prev) => ({ ...prev, destination: undefined }));
                }
              }}
            />
            {destError && (
              <p
                id="destination-input-error"
                role="alert"
                className="mt-1 text-[11px] font-semibold leading-tight text-red-700 md:absolute md:top-full md:left-0 md:z-10 md:w-max md:max-w-[260px]"
              >
                {destError}
              </p>
            )}
          </div>
        </div>

        {/* Departure (ET) */}
        <div
          onAnimationEnd={() => setShaking((s) => ({ ...s, departure: false }))}
          className={`relative flex min-w-0 flex-col gap-1 t-shake${shaking.departure ? " is-shaking" : ""}`}
        >
          <label
            htmlFor="departure-input"
            className="text-xs font-semibold text-slate-700"
          >
            Departure (ET)
          </label>
          <DepartureDateTimePicker
            id="departure-input"
            departureUtc={departureUtc}
            mode={effectiveMode}
            error={departureError}
            onChange={(iso) => {
              onDepartureChange(iso);
              if (
                !validateDepartureYear(iso) &&
                (effectiveMode !== "live" || !validateLiveDepartureWindow(iso))
              ) {
                setSubmittedErrors((prev) => ({ ...prev, departure: undefined }));
              }
            }}
          />
          {departureError && (
            <p
              id="departure-input-error"
              role="alert"
              className="mt-0.5 text-[11px] font-semibold leading-tight text-red-700 md:absolute md:top-full md:left-0 md:z-10 md:mt-1 md:w-max md:max-w-[280px]"
            >
              {departureError}
            </p>
          )}
        </div>

        {/* Payload */}
        <div className="relative flex min-w-0 flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <label
              htmlFor="payload-input"
              className="text-xs font-semibold text-slate-700"
            >
              Payload
            </label>
          </div>
          <div
            onAnimationEnd={() => setShaking((s) => ({ ...s, payload: false }))}
            className={`relative flex items-center t-shake${shaking.payload ? " is-shaking" : ""}`}
          >
            <Truck
              className="pointer-events-none absolute left-2.5 h-4 w-4 text-slate-600"
              aria-hidden="true"
            />
            <input
              id="payload-input"
              type="text"
              inputMode="numeric"
              title={activeWeightForRule > 40000 && activeWeightForRule <= MAX_PAYLOAD_LBS
                ? "Load rule active: 35–44 mph wind elevates to Severe; 45–54 mph elevates to No Travel"
                : activeWeightForRule > 30000 && activeWeightForRule <= MAX_PAYLOAD_LBS
                  ? "Load rule active: 45–54 mph wind elevates to No Travel"
                  : undefined}
              aria-invalid={Boolean(weightError)}
              aria-describedby={weightError ? "payload-error" : undefined}
              value={weightText}
              onFocus={handleWeightFocus}
              onChange={(e) => handleWeightChange(e.target.value)}
              onBlur={handleWeightBlur}
              className={`h-9 w-full rounded-lg border bg-white pl-8 pr-7 text-[13px] font-medium text-slate-900 tabular-nums focus:outline-none ${
                weightError ? "border-red-500" : "border-slate-300"
              }`}
            />
            <span className="pointer-events-none absolute right-2.5 text-xs font-medium text-slate-600">
              lb
            </span>
          </div>
          {weightError && (
            <p
              id="payload-error"
              role="alert"
              className="mt-0.5 text-[11px] font-semibold leading-tight text-red-700 md:absolute md:top-full md:left-0 md:z-10 md:mt-1 md:w-max md:max-w-[260px]"
            >
              {weightError}
            </p>
          )}
        </div>

        {/* Checkpoint interval segmented control */}
        <div className="flex shrink-0 flex-col gap-1">
          <span className="text-xs font-semibold text-slate-700">
            Checkpoint every
          </span>
          <div
            role="group"
            aria-label="Checkpoint sampling interval"
            className="route-form-interval inline-flex h-9 overflow-hidden rounded-lg border border-slate-300 bg-white"
          >
            {intervals.map((val, idx) => {
              const active = intervalMiles === val;
              return (
                <button
                  key={val}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onIntervalChange(val)}
                  onMouseEnter={() => {
                    if (val !== intervalMiles) onPrefetchInterval?.(val);
                  }}
                  onFocus={() => {
                    if (val !== intervalMiles) onPrefetchInterval?.(val);
                  }}
                  className={`min-w-0 flex-1 whitespace-nowrap px-1.5 text-xs font-medium tabular-nums transition-colors focus:outline-none ${
                    idx > 0 ? "border-l border-slate-200" : ""
                  } ${
                    active
                      ? "bg-[#1D5FD1] text-white"
                      : "bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {val} mi
                </button>
              );
            })}
          </div>
        </div>

        {/* Calculate Routes & Cancel buttons */}
        <div className="route-form-submit flex shrink-0 items-center gap-1.5">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-lg bg-[#1D5FD1] px-4 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-[#174EB0] disabled:cursor-wait disabled:bg-slate-600 disabled:text-white focus:outline-none"
          >
            <RouteIcon className="h-4 w-4" aria-hidden="true" />
            <span>
              {loading
                ? elapsedSec >= 3
                  ? `Calculating... (${elapsedSec}s)`
                  : "Calculating..."
                : "Calculate Routes"}
            </span>
          </button>
          {loading && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel calculation"
              title="Cancel active calculation"
              className="inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cancel</span>
            </button>
          )}
        </div>
      </div>

    </form>
  );
}
