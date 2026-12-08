import { useEffect, useRef, useState } from "react";
import { ChevronUp, Globe, GripVertical, Sparkles } from "lucide-react";
import {
  SPOTTER_PRESET_LANES,
  type DataMode,
  type PresetLane,
} from "../../domain";

export { SPOTTER_PRESET_LANES, type PresetLane };

interface TopBarProps {
  mode: DataMode;
  onSelectMode: (nextMode: DataMode) => void;
  onSelectLane: (lane: PresetLane) => void;
  onPrefetchMode?: (nextMode: DataMode) => void;
  onPrefetchLane?: (lane: PresetLane) => void;
}

const VIEWPORT_MARGIN = 12;
const DRAG_THRESHOLD_PX = 5;

export function TopBar({
  mode,
  onSelectMode,
  onSelectLane,
  onPrefetchMode,
  onPrefetchLane,
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const hasDraggedRef = useRef(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (!position) return;
    const handleResize = () => {
      const rect = menuRef.current?.getBoundingClientRect();
      const width = rect?.width ?? 148;
      const height = rect?.height ?? 36;
      setPosition((prev) => {
        if (!prev) return null;
        return {
          x: Math.min(Math.max(VIEWPORT_MARGIN, prev.x), Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN)),
          y: Math.min(Math.max(VIEWPORT_MARGIN, prev.y), Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN)),
        };
      });
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [position !== null]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const container = menuRef.current;
    if (!container) return;

    dragCleanupRef.current?.();
    hasDraggedRef.current = false;

    const rect = container.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startLeft = rect.left;
    const startTop = rect.top;
    const fabWidth = rect.width || 148;
    const fabHeight = rect.height || 36;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!hasDraggedRef.current && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        hasDraggedRef.current = true;
        setIsDragging(true);
        setMenuOpen(false);
      }
      if (hasDraggedRef.current) {
        const clampedX = Math.min(
          Math.max(VIEWPORT_MARGIN, startLeft + dx),
          Math.max(VIEWPORT_MARGIN, window.innerWidth - fabWidth - VIEWPORT_MARGIN),
        );
        const clampedY = Math.min(
          Math.max(VIEWPORT_MARGIN, startTop + dy),
          Math.max(VIEWPORT_MARGIN, window.innerHeight - fabHeight - VIEWPORT_MARGIN),
        );
        setPosition({ x: clampedX, y: clampedY });
      }
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
      dragCleanupRef.current = null;
    };

    const handlePointerUp = () => {
      setIsDragging(false);
      cleanup();
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
  };

  const openDownward = position ? position.y < window.innerHeight / 2 : false;
  const alignLeft = position ? position.x < window.innerWidth / 2 : false;
  const menuPositionClass = `${
    openDownward ? "top-full mt-2.5" : "bottom-full mb-2.5"
  } ${alignLeft ? "left-0" : "right-0"}`;

  const triggerBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleDocKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        triggerBtnRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleDocKeyDown);
    return () => document.removeEventListener("keydown", handleDocKeyDown);
  }, [menuOpen]);

  const getMenuItems = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menu"] button') ?? [],
    );

  const focusMenuItemAt = (index: number) => {
    const items = getMenuItems();
    if (!items.length) return;
    const wrapped = (index + items.length) % items.length;
    items[wrapped]?.focus();
  };

  return (
    <div
      ref={menuRef}
      style={position ? { left: `${position.x}px`, top: `${position.y}px` } : undefined}
      className={`fixed z-50 ${position ? "" : "bottom-4 right-4"}`}
      onBlur={(event) => {
        if (!menuOpen) return;
        const nextFocused = event.relatedTarget as Node | null;
        if (!nextFocused || !menuRef.current?.contains(nextFocused)) {
          setMenuOpen(false);
        }
      }}
      onKeyDown={(event) => {
        if (!menuOpen) return;
        const items = getMenuItems();
        if (!items.length) return;
        const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === "ArrowDown") {
          event.preventDefault();
          focusMenuItemAt(currentIdx < 0 ? 0 : currentIdx + 1);
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          focusMenuItemAt(currentIdx < 0 ? items.length - 1 : currentIdx - 1);
        } else if (event.key === "Home") {
          event.preventDefault();
          focusMenuItemAt(0);
        } else if (event.key === "End") {
          event.preventDefault();
          focusMenuItemAt(items.length - 1);
        } else if (event.key === "Escape") {
          event.preventDefault();
          setMenuOpen(false);
          triggerBtnRef.current?.focus();
        }
      }}
    >
      <button
        ref={triggerBtnRef}
        type="button"
        onPointerDown={handlePointerDown}
        onClick={() => {
          if (hasDraggedRef.current) {
            hasDraggedRef.current = false;
            return;
          }
          setMenuOpen((prev) => !prev);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setMenuOpen(true);
            window.requestAnimationFrame(() => focusMenuItemAt(0));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setMenuOpen(true);
            window.requestAnimationFrame(() => {
              const items = getMenuItems();
              focusMenuItemAt(items.length - 1);
            });
          }
        }}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        title={
          mode === "demo"
            ? "Drag to move. Click to choose a data source or preset lane."
            : "Drag to move. Live OSRM and Open-Meteo — click to switch source or lane."
        }
        className={`inline-flex select-none touch-none items-center gap-1.5 rounded-full px-3.5 py-2.5 text-xs font-semibold shadow-lg shadow-slate-900/15 ring-1 ring-slate-900/10 transition-transform ${
          isDragging ? "cursor-grabbing scale-[1.02]" : "cursor-grab"
        } focus:outline-none ${
          mode === "demo"
            ? "bg-slate-900 text-white hover:bg-slate-800"
            : "bg-emerald-600 text-white hover:bg-emerald-700"
        }`}
      >
        <GripVertical className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
        {mode === "demo" ? (
          <Sparkles className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
        ) : (
          <Globe className="h-3.5 w-3.5 text-emerald-100" aria-hidden="true" />
        )}
        <span>{mode === "demo" ? "Demo replay" : "Live API"}</span>
        <ChevronUp
          className={`h-3.5 w-3.5 opacity-80 transition-transform duration-150 ${
            menuOpen ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {menuOpen && (
        <div
          role="menu"
          className={`absolute ${menuPositionClass} w-76 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl`}
        >
          <div className="border-b border-slate-100 bg-slate-50 px-3 py-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Data Source (Zero API Keys)
            </p>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                aria-pressed={mode === "demo"}
                onClick={() => {
                  onSelectMode("demo");
                  setMenuOpen(false);
                }}
                onMouseEnter={() => {
                  if (mode !== "demo") onPrefetchMode?.("demo");
                }}
                onFocus={() => {
                  if (mode !== "demo") onPrefetchMode?.("demo");
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold focus:outline-none ${
                  mode === "demo"
                    ? "border-[#1D5FD1] bg-[#EFF6FF] text-[#1D5FD1]"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Demo data
              </button>
              <button
                type="button"
                aria-pressed={mode === "live"}
                onClick={() => {
                  onSelectMode("live");
                  setMenuOpen(false);
                }}
                onMouseEnter={() => {
                  if (mode !== "live") onPrefetchMode?.("live");
                }}
                onFocus={() => {
                  if (mode !== "live") onPrefetchMode?.("live");
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold focus:outline-none ${
                  mode === "live"
                    ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                Live API
              </button>
            </div>
          </div>

          <div className="p-1.5">
            <div className="px-2 py-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Publicly Reported Carrier Lanes
              </p>
              <p className="text-[10.5px] text-slate-500">
                Road King Express · illustrative public lanes, not verified Spotter runs
              </p>
            </div>
            {SPOTTER_PRESET_LANES.map((lane) => (
              <button
                key={lane.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  onSelectLane(lane);
                  setMenuOpen(false);
                }}
                onMouseEnter={() => onPrefetchLane?.(lane)}
                onFocus={() => onPrefetchLane?.(lane)}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-100 focus:outline-none"
              >
                <span className="truncate font-medium text-slate-800">
                  {lane.label}
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    lane.mode === "demo"
                      ? "bg-blue-50 text-[#1D5FD1]"
                      : "bg-emerald-50 text-emerald-700"
                  }`}
                >
                  {lane.tag}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
