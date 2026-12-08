import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { formatEtMonthDayTime, type HeatmapFrame } from "../../domain";
import { usePopoverTransition } from "../../hooks";

export interface ForecastHourSelectProps {
  heatmapFrames: HeatmapFrame[];
  hourOffset: number;
  onChange: (hour: number) => void;
}

interface ForecastHourOption {
  hour: number;
  offsetLabel: string;
  stamp: string;
  displayLabel: string;
}

export function ForecastHourSelect({
  heatmapFrames,
  hourOffset,
  onChange,
}: ForecastHourSelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(hourOffset);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;

  const { rendered, state, handleAnimationEnd } = usePopoverTransition(open, 110);

  const options = useMemo<ForecastHourOption[]>(
    () =>
      Array.from({ length: 49 }, (_, hr) => {
        const frame = heatmapFrames[hr];
        const stamp = frame ? `${formatEtMonthDayTime(frame.timestamp_utc, true)} ET` : "";
        const offsetLabel = `+${hr}h`;
        return {
          hour: hr,
          offsetLabel,
          stamp,
          displayLabel: stamp || offsetLabel,
        };
      }),
    [heatmapFrames],
  );

  const clampedHour = Math.min(48, Math.max(0, hourOffset));
  const activeOption = options[clampedHour] ?? options[0];

  useEffect(() => {
    if (open) {
      setActiveIndex(clampedHour);
    }
  }, [open, clampedHour]);

  useEffect(() => {
    if (!open || state !== "open") return;
    const el = optionRefs.current[activeIndex];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [open, state, activeIndex]);

  useEffect(() => {
    if (!open) return;

    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  const selectHour = (hr: number) => {
    onChange(hr);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setActiveIndex(clampedHour);
        setOpen(true);
      } else {
        setActiveIndex((prev) => Math.min(48, prev + 1));
      }
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setActiveIndex(clampedHour);
        setOpen(true);
      } else {
        setActiveIndex((prev) => Math.max(0, prev - 1));
      }
      return;
    }

    if (!open) return;

    if (e.key === "Home") {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveIndex(48);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      selectHour(activeIndex);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  const activeOptionId =
    open && state === "open" ? `${baseId}-option-${activeIndex}` : undefined;

  return (
    <div
      ref={containerRef}
      onKeyDown={handleKeyDown}
      className="forecast-select relative"
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label="Select forecast hour"
        title="Select forecast overlay hour (0–48h)"
        onClick={() => setOpen((prev) => !prev)}
        className={`forecast-select-trigger inline-flex h-7 items-center justify-between gap-2 rounded-md border bg-white pl-2.5 pr-2 text-xs font-semibold text-slate-800 tabular-nums transition-colors duration-150 focus-visible:border-[#1D5FD1] focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/35 ${
          open
            ? "border-[#1D5FD1] ring-2 ring-[#1D5FD1]/15"
            : "border-slate-200 hover:border-slate-300 hover:bg-slate-50/80"
        }`}
      >
        <span className="truncate">{activeOption.displayLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ease-out ${
            open ? "rotate-180 text-[#1D5FD1]" : "text-slate-500"
          }`}
          aria-hidden="true"
        />
      </button>

      {rendered && (
        <div
          id={state === "open" ? listboxId : undefined}
          role={state === "open" ? "listbox" : undefined}
          aria-label={state === "open" ? "Forecast hours (0 to 48h)" : undefined}
          aria-activedescendant={activeOptionId}
          aria-hidden={state === "closing" ? true : undefined}
          data-state={state}
          onAnimationEnd={handleAnimationEnd}
          className="rw-popover-panel absolute top-full right-0 z-30 mt-1.5 w-[228px] max-w-[calc(100vw-32px)] origin-top-right overflow-hidden rounded-xl border border-slate-200/90 bg-white p-1 shadow-xl shadow-slate-900/12"
        >
          <div className="mb-1 flex items-center justify-between border-b border-slate-100 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Forecast hour (ET)</span>
            <span>0–48h</span>
          </div>
          <div role="presentation" className="max-h-60 space-y-0.5 overflow-y-auto py-0.5">
            {options.map((opt) => {
              const selected = opt.hour === clampedHour;
              const active = opt.hour === activeIndex;
              return (
                <button
                  key={opt.hour}
                  ref={(el) => {
                    optionRefs.current[opt.hour] = el;
                  }}
                  id={`${baseId}-option-${opt.hour}`}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActiveIndex(opt.hour)}
                  onClick={() => selectHour(opt.hour)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors duration-100 ${
                    active ? "bg-blue-50/90" : "hover:bg-slate-50"
                  }`}
                >
                  <span
                    className={`inline-flex w-9 shrink-0 justify-center rounded px-1 py-0.5 text-[10.5px] font-bold tabular-nums ${
                      selected
                        ? "bg-[#1D5FD1] text-white"
                        : active
                          ? "bg-blue-100/70 text-[#1D5FD1]"
                          : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {opt.offsetLabel}
                  </span>
                  <span
                    className={`min-w-0 flex-1 truncate text-left text-[11.5px] tabular-nums ${
                      selected ? "font-semibold text-[#1D5FD1]" : "font-medium text-slate-800"
                    }`}
                  >
                    {opt.stamp || opt.offsetLabel}
                  </span>
                  {selected && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#1D5FD1]" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
