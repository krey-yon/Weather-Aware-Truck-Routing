import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import {
  etLocalInputToUtcIso,
  formatEtMonthDayTime,
  toEtLocalInputValue,
  type DataMode,
} from "../../domain";
import { usePopoverTransition } from "../../hooks";

export interface DepartureDateTimePickerProps {
  id?: string;
  departureUtc: string;
  mode?: DataMode;
  error?: string;
  onChange: (isoUtc: string) => void;
}

interface EtDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

interface CalendarCell {
  year: number;
  month: number;
  day: number;
  inCurrentMonth: boolean;
}

const MIN_YEAR = 2020;
const MAX_YEAR = 2035;
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;
const QUICK_TIMES = [
  { label: "06:00", hour: 6, minute: 0 },
  { label: "09:00", hour: 9, minute: 0 },
  { label: "12:00", hour: 12, minute: 0 },
  { label: "18:00", hour: 18, minute: 0 },
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function parseEtParts(isoUtc: string): EtDateTimeParts {
  const local = toEtLocalInputValue(isoUtc);
  const [datePart = "2026-12-08", timePart = "06:00"] = local.split("T");
  const [year = 2026, month = 12, day = 8] = datePart.split("-").map(Number);
  const [hour = 6, minute = 0] = timePart.split(":").map(Number);
  return { year, month, day, hour, minute };
}

function formatEtLocalString(parts: EtDateTimeParts): string {
  return `${String(parts.year).padStart(4, "0")}-${pad2(parts.month)}-${pad2(parts.day)}T${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

function formatDayAriaLabel(year: number, month: number, day: number): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function buildCalendarDays(viewYear: number, viewMonth: number): CalendarCell[] {
  const firstDayOfWeek = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();

  const prevMonthYear = viewMonth === 1 ? viewYear - 1 : viewYear;
  const prevMonth = viewMonth === 1 ? 12 : viewMonth - 1;
  const daysInPrevMonth = new Date(Date.UTC(prevMonthYear, prevMonth, 0)).getUTCDate();

  const nextMonthYear = viewMonth === 12 ? viewYear + 1 : viewYear;
  const nextMonth = viewMonth === 12 ? 1 : viewMonth + 1;

  const cells: CalendarCell[] = [];

  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    cells.push({
      year: prevMonthYear,
      month: prevMonth,
      day: daysInPrevMonth - i,
      inCurrentMonth: false,
    });
  }

  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      year: viewYear,
      month: viewMonth,
      day: d,
      inCurrentMonth: true,
    });
  }

  let trailingDay = 1;
  while (cells.length < 42) {
    cells.push({
      year: nextMonthYear,
      month: nextMonth,
      day: trailingDay++,
      inCurrentMonth: false,
    });
  }

  return cells;
}

function dayEpochDays(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

export function DepartureDateTimePicker({
  id = "departure-input",
  departureUtc,
  mode = "demo",
  error,
  onChange,
}: DepartureDateTimePickerProps) {
  const selected = useMemo(() => parseEtParts(departureUtc), [departureUtc]);
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(selected.year);
  const [viewMonth, setViewMonth] = useState(selected.month);
  const [hourInput, setHourInput] = useState(pad2(selected.hour));
  const [minuteInput, setMinuteInput] = useState(pad2(selected.minute));

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dayRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const pendingFocusDateKeyRef = useRef<string | null>(null);

  const { rendered, state, handleAnimationEnd } = usePopoverTransition(open, 110);
  const popoverId = `${id}-popover`;

  const todayEt = useMemo(() => parseEtParts(new Date().toISOString()), []);
  const todayEpoch = dayEpochDays(todayEt.year, todayEt.month, todayEt.day);

  useEffect(() => {
    setHourInput(pad2(selected.hour));
    setMinuteInput(pad2(selected.minute));
  }, [selected.hour, selected.minute]);

  useEffect(() => {
    if (open) {
      setViewYear(selected.year);
      setViewMonth(selected.month);
      setHourInput(pad2(selected.hour));
      setMinuteInput(pad2(selected.minute));
    }
  }, [open, selected.year, selected.month, selected.hour, selected.minute]);

  useEffect(() => {
    if (!open) return;

    function handleMouseDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const cells = useMemo(() => buildCalendarDays(viewYear, viewMonth), [viewYear, viewMonth]);

  useEffect(() => {
    const key = pendingFocusDateKeyRef.current;
    if (!key) return;
    pendingFocusDateKeyRef.current = null;
    dayRefs.current[key]?.focus();
  }, [viewYear, viewMonth, cells]);

  const commitDateTime = (
    year: number,
    month: number,
    day: number,
    hour: number,
    minute: number,
  ) => {
    const clampedYear = Math.min(MAX_YEAR, Math.max(MIN_YEAR, year));
    const iso = etLocalInputToUtcIso(
      formatEtLocalString({
        year: clampedYear,
        month,
        day,
        hour: Math.min(23, Math.max(0, hour)),
        minute: Math.min(59, Math.max(0, minute)),
      }),
    );
    onChange(iso);
  };

  const shiftMonth = (delta: number) => {
    const nextDate = new Date(Date.UTC(viewYear, viewMonth - 1 + delta, 1));
    const nextYear = nextDate.getUTCFullYear();
    const nextMonth = nextDate.getUTCMonth() + 1;
    if (nextYear < MIN_YEAR || nextYear > MAX_YEAR) return;
    setViewYear(nextYear);
    setViewMonth(nextMonth);
  };

  const canGoPrevMonth = !(viewYear === MIN_YEAR && viewMonth === 1);
  const canGoNextMonth = !(viewYear === MAX_YEAR && viewMonth === 12);

  const monthTitle = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(viewYear, viewMonth - 1, 1)));

  const handleDayKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    cell: CalendarCell,
  ) => {
    let dayDelta = 0;
    let monthDelta = 0;

    if (e.key === "ArrowLeft") dayDelta = -1;
    else if (e.key === "ArrowRight") dayDelta = 1;
    else if (e.key === "ArrowUp") dayDelta = -7;
    else if (e.key === "ArrowDown") dayDelta = 7;
    else if (e.key === "PageUp") monthDelta = -1;
    else if (e.key === "PageDown") monthDelta = 1;
    else return;

    e.preventDefault();
    const target =
      monthDelta !== 0
        ? new Date(Date.UTC(cell.year, cell.month - 1 + monthDelta, cell.day))
        : new Date(Date.UTC(cell.year, cell.month - 1, cell.day + dayDelta));

    const targetYear = target.getUTCFullYear();
    const targetMonth = target.getUTCMonth() + 1;
    const targetDay = target.getUTCDate();
    if (targetYear < MIN_YEAR || targetYear > MAX_YEAR) return;

    const key = `${targetYear}-${pad2(targetMonth)}-${pad2(targetDay)}`;
    if (targetYear !== viewYear || targetMonth !== viewMonth) {
      pendingFocusDateKeyRef.current = key;
      setViewYear(targetYear);
      setViewMonth(targetMonth);
    } else {
      dayRefs.current[key]?.focus();
    }
  };

  const handleHourChange = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 2);
    setHourInput(digits);
    if (digits.length > 0) {
      const parsed = Number(digits);
      if (parsed >= 0 && parsed <= 23) {
        commitDateTime(selected.year, selected.month, selected.day, parsed, selected.minute);
      }
    }
  };

  const handleMinuteChange = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 2);
    setMinuteInput(digits);
    if (digits.length > 0) {
      const parsed = Number(digits);
      if (parsed >= 0 && parsed <= 59) {
        commitDateTime(selected.year, selected.month, selected.day, selected.hour, parsed);
      }
    }
  };

  const commitHourBlur = () => {
    const parsed = Number(hourInput);
    const clamped =
      hourInput.trim() === "" || !Number.isFinite(parsed)
        ? selected.hour
        : Math.min(23, Math.max(0, parsed));
    setHourInput(pad2(clamped));
    if (clamped !== selected.hour) {
      commitDateTime(selected.year, selected.month, selected.day, clamped, selected.minute);
    }
  };

  const commitMinuteBlur = () => {
    const parsed = Number(minuteInput);
    const clamped =
      minuteInput.trim() === "" || !Number.isFinite(parsed)
        ? selected.minute
        : Math.min(59, Math.max(0, parsed));
    setMinuteInput(pad2(clamped));
    if (clamped !== selected.minute) {
      commitDateTime(selected.year, selected.month, selected.day, selected.hour, clamped);
    }
  };

  const handleHourKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const delta = e.key === "ArrowUp" ? 1 : -1;
      const nextHour = (selected.hour + delta + 24) % 24;
      setHourInput(pad2(nextHour));
      commitDateTime(selected.year, selected.month, selected.day, nextHour, selected.minute);
    } else if (e.key === "Enter") {
      e.preventDefault();
      commitHourBlur();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  const handleMinuteKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const delta = e.key === "ArrowUp" ? 1 : -1;
      const nextMinute = (selected.minute + delta + 60) % 60;
      setMinuteInput(pad2(nextMinute));
      commitDateTime(selected.year, selected.month, selected.day, selected.hour, nextMinute);
    } else if (e.key === "Enter") {
      e.preventDefault();
      commitMinuteBlur();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  const handleNowClick = () => {
    const nowEt = parseEtParts(new Date().toISOString());
    setViewYear(nowEt.year);
    setViewMonth(nowEt.month);
    setHourInput(pad2(nowEt.hour));
    setMinuteInput(pad2(nowEt.minute));
    commitDateTime(nowEt.year, nowEt.month, nowEt.day, nowEt.hour, nowEt.minute);
  };

  const handleDoneClick = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div ref={containerRef} className="relative min-w-0">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        title="Select departure date and time (Eastern Time)"
        onClick={() => setOpen((prev) => !prev)}
        className={`route-form-departure flex h-9 w-full items-center gap-2 rounded-lg border bg-white px-2.5 text-left text-[13px] font-medium text-slate-900 transition-colors duration-150 focus-visible:border-[#1D5FD1] focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/30 ${
          error
            ? "border-red-500"
            : open
              ? "border-[#1D5FD1] ring-2 ring-[#1D5FD1]/15"
              : "border-slate-300 hover:border-slate-400"
        }`}
      >
        <Calendar className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
        <span
          className="min-w-0 flex-1 truncate tabular-nums"
          title={`${formatEtMonthDayTime(departureUtc, true)} ET`}
        >
          <span className="departure-full">{formatEtMonthDayTime(departureUtc, true)} ET</span>
          <span className="departure-short">{formatEtMonthDayTime(departureUtc)} ET</span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ease-out ${
            open ? "rotate-180 text-[#1D5FD1]" : "text-slate-400"
          }`}
          aria-hidden="true"
        />
      </button>

      {rendered && (
        <div
          id={state === "open" ? popoverId : undefined}
          role={state === "open" ? "dialog" : undefined}
          aria-label={
            state === "open" ? "Choose departure date and time (Eastern Time)" : undefined
          }
          aria-hidden={state === "closing" ? true : undefined}
          data-state={state}
          onAnimationEnd={handleAnimationEnd}
          className="rw-popover-panel absolute top-full left-0 z-50 mt-1.5 w-[308px] max-w-[calc(100vw-24px)] origin-top-left rounded-xl border border-slate-200/90 bg-white p-3 shadow-xl shadow-slate-900/12"
        >
          {/* Month Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[13px] font-bold text-slate-900">{monthTitle}</div>
              {mode === "live" && (
                <div className="text-[10.5px] font-medium text-slate-500">
                  Live forecast window: -1d to +14d
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-popover-control=""
                aria-label="Previous month"
                disabled={!canGoPrevMonth}
                onClick={() => shiftMonth(-1)}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200/80 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-popover-control=""
                aria-label="Next month"
                disabled={!canGoNextMonth}
                onClick={() => shiftMonth(1)}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200/80 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/40"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Weekday Headers */}
          <div className="mt-2.5 grid grid-cols-7 gap-0.5 text-center">
            {WEEKDAYS.map((wd) => (
              <span
                key={wd}
                className="py-1 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400"
              >
                {wd}
              </span>
            ))}
          </div>

          {/* Calendar Grid (6 weeks x 7 days) */}
          <div className="mt-0.5 grid grid-cols-7 gap-0.5">
            {cells.map((cell) => {
              const key = `${cell.year}-${pad2(cell.month)}-${pad2(cell.day)}`;
              const isSelected =
                cell.year === selected.year &&
                cell.month === selected.month &&
                cell.day === selected.day;
              const isToday =
                cell.year === todayEt.year &&
                cell.month === todayEt.month &&
                cell.day === todayEt.day;

              const cellEpoch = dayEpochDays(cell.year, cell.month, cell.day);
              const outsideLiveWindow =
                mode === "live" && (cellEpoch < todayEpoch - 1 || cellEpoch > todayEpoch + 14);

              let cellStyleClass: string;
              if (isSelected) {
                cellStyleClass =
                  "bg-[#1D5FD1] font-semibold text-white shadow-xs hover:bg-[#174EB0]";
              } else if (isToday) {
                cellStyleClass =
                  "bg-blue-50/80 font-semibold text-[#1D5FD1] ring-1 ring-inset ring-[#1D5FD1]/30 hover:bg-blue-100/70";
              } else if (!cell.inCurrentMonth || outsideLiveWindow) {
                cellStyleClass = "text-slate-400 hover:bg-slate-50 hover:text-slate-600";
              } else {
                cellStyleClass = "font-medium text-slate-800 hover:bg-slate-100";
              }

              return (
                <button
                  key={key}
                  ref={(el) => {
                    dayRefs.current[key] = el;
                  }}
                  type="button"
                  data-popover-control=""
                  aria-label={formatDayAriaLabel(cell.year, cell.month, cell.day)}
                  aria-pressed={isSelected}
                  aria-current={isToday ? "date" : undefined}
                  onKeyDown={(e) => handleDayKeyDown(e, cell)}
                  onClick={() => {
                    commitDateTime(
                      cell.year,
                      cell.month,
                      cell.day,
                      selected.hour,
                      selected.minute,
                    );
                    if (!cell.inCurrentMonth) {
                      setViewYear(cell.year);
                      setViewMonth(cell.month);
                    }
                  }}
                  className={`flex h-8 w-full items-center justify-center rounded-lg text-xs tabular-nums transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/40 ${cellStyleClass}`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          {/* Time (ET) Section */}
          <div className="mt-2.5 border-t border-slate-100 pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                <Clock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <span>Time (ET)</span>
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={2}
                  data-popover-control=""
                  aria-label="Departure hour (ET)"
                  value={hourInput}
                  onChange={(e) => handleHourChange(e.target.value)}
                  onBlur={commitHourBlur}
                  onKeyDown={handleHourKeyDown}
                  className="w-10 rounded-md border border-slate-200 bg-slate-50/70 py-1 text-center text-xs font-semibold text-slate-900 tabular-nums transition-colors focus:border-[#1D5FD1] focus:bg-white focus:ring-2 focus:ring-[#1D5FD1]/25"
                />
                <span className="text-xs font-bold text-slate-400" aria-hidden="true">
                  :
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={2}
                  data-popover-control=""
                  aria-label="Departure minute (ET)"
                  value={minuteInput}
                  onChange={(e) => handleMinuteChange(e.target.value)}
                  onBlur={commitMinuteBlur}
                  onKeyDown={handleMinuteKeyDown}
                  className="w-10 rounded-md border border-slate-200 bg-slate-50/70 py-1 text-center text-xs font-semibold text-slate-900 tabular-nums transition-colors focus:border-[#1D5FD1] focus:bg-white focus:ring-2 focus:ring-[#1D5FD1]/25"
                />
                <span className="ml-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                  ET
                </span>
              </div>
            </div>

            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {QUICK_TIMES.map((qt) => {
                const isActive =
                  selected.hour === qt.hour && selected.minute === qt.minute;
                return (
                  <button
                    key={qt.label}
                    type="button"
                    data-popover-control=""
                    aria-pressed={isActive}
                    onClick={() => {
                      setHourInput(pad2(qt.hour));
                      setMinuteInput(pad2(qt.minute));
                      commitDateTime(
                        selected.year,
                        selected.month,
                        selected.day,
                        qt.hour,
                        qt.minute,
                      );
                    }}
                    className={`rounded-md border py-1 text-[11px] tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/40 ${
                      isActive
                        ? "border-[#1D5FD1]/30 bg-blue-50 font-semibold text-[#1D5FD1]"
                        : "border-slate-200/80 bg-slate-50 font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    {qt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Footer */}
          <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2.5">
            <button
              type="button"
              data-popover-control=""
              onClick={handleNowClick}
              className="rounded-md px-2 py-1 text-xs font-semibold text-[#1D5FD1] transition-colors hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/40"
            >
              Now (ET)
            </button>
            <button
              type="button"
              data-popover-control=""
              onClick={handleDoneClick}
              className="rounded-md bg-[#1D5FD1] px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-[#174EB0] focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/40"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
