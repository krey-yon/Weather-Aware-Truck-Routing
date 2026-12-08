import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, MapPin, X } from "lucide-react";
import { useGeocodeSearch } from "../../hooks";
import {
  isVerifiedLocation,
  type GeocodeResult,
  type LocationValue,
} from "../../domain";

export { isVerifiedLocation };

export const POPULAR_FREIGHT_HUBS: GeocodeResult[] = [
  {
    name: "Trenton, NJ",
    label: "Trenton, NJ",
    subtitle: "Mercer County, New Jersey, US",
    place_type: "Hub",
    lng: -74.7429,
    lat: 40.2171,
  },
  {
    name: "Buffalo, NY",
    label: "Buffalo, NY",
    subtitle: "Erie County, New York, US",
    place_type: "Hub",
    lng: -78.8784,
    lat: 42.8864,
  },
  {
    name: "Chicago, IL",
    label: "Chicago, IL",
    subtitle: "Cook County, Illinois, US",
    place_type: "Hub",
    lng: -87.6298,
    lat: 41.8781,
  },
  {
    name: "Joliet, IL",
    label: "Joliet, IL",
    subtitle: "Will County, Illinois, US",
    place_type: "Hub",
    lng: -88.0817,
    lat: 41.525,
  },
  {
    name: "Champaign, IL",
    label: "Champaign, IL",
    subtitle: "Champaign County, Illinois, US",
    place_type: "Hub",
    lng: -88.2434,
    lat: 40.1164,
  },
  {
    name: "Detroit, MI",
    label: "Detroit, MI",
    subtitle: "Wayne County, Michigan, US",
    place_type: "Hub",
    lng: -83.0458,
    lat: 42.3314,
  },
  {
    name: "Denver, CO",
    label: "Denver, CO",
    subtitle: "Denver County, Colorado, US",
    place_type: "Hub",
    lng: -104.9903,
    lat: 39.7392,
  },
  {
    name: "Dallas, TX",
    label: "Dallas, TX",
    subtitle: "Dallas County, Texas, US",
    place_type: "Hub",
    lng: -96.797,
    lat: 32.7767,
  },
];

function renderHighlightedLabel(label: string, query: string, highlightMatch: boolean) {
  const q = query.trim();
  if (!highlightMatch || !q) {
    return <span>{label}</span>;
  }
  const idx = label.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) {
    return <span>{label}</span>;
  }
  const before = label.slice(0, idx);
  const match = label.slice(idx, idx + q.length);
  const after = label.slice(idx + q.length);
  return (
    <span>
      {before}
      <strong className="font-semibold text-slate-950">{match}</strong>
      {after}
    </span>
  );
}

export interface LocationComboboxProps {
  id: string;
  label: string;
  value: LocationValue;
  placeholder: string;
  error?: string;
  onChange: (next: LocationValue) => void;
}

export function LocationCombobox({
  id,
  label,
  value,
  placeholder,
  error,
  onChange,
}: LocationComboboxProps) {
  const [text, setText] = useState(value.name);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const skipNextClickRef = useRef(false);

  const verified = isVerifiedLocation(value);
  const trimmed = text.trim();
  const exactHubMatch = POPULAR_FREIGHT_HUBS.some((hub) => {
    const q = trimmed.toLowerCase();
    const city = hub.label.split(",")[0].trim().toLowerCase();
    return q.length >= 2 && (q === city || q === hub.label.toLowerCase());
  });

  useEffect(() => {
    setText(value.name);
  }, [value.name]);

  const shouldFetch = isOpen && !verified && trimmed.length >= 2 && !exactHubMatch;
  const { results, searching, hasSearched, error: searchError, clearResults } =
    useGeocodeSearch(text, shouldFetch);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const matchingHubs = useMemo(() => {
    if (!trimmed) return [];
    const q = trimmed.toLowerCase();
    const prefix = POPULAR_FREIGHT_HUBS.filter((hub) =>
      hub.label.toLowerCase().startsWith(q),
    );
    const partial = POPULAR_FREIGHT_HUBS.filter(
      (hub) =>
        !hub.label.toLowerCase().startsWith(q) &&
        hub.label.toLowerCase().includes(q),
    );
    return [...prefix, ...partial];
  }, [trimmed]);

  const modeView = useMemo(() => {
    if (!trimmed || verified) {
      return {
        kind: "idle" as const,
        options: [] as GeocodeResult[],
        highlightMatch: false,
      };
    }
    if (trimmed.length === 1 || exactHubMatch) {
      return {
        kind: "short" as const,
        options: matchingHubs,
        highlightMatch: true,
      };
    }
    if (searchError) {
      return {
        kind: "error" as const,
        options: matchingHubs,
        highlightMatch: true,
      };
    }
    if (results.length > 0) {
      return {
        kind: "results" as const,
        options: results,
        highlightMatch: true,
      };
    }
    if (searching) {
      return {
        kind: "searching" as const,
        options: [] as GeocodeResult[],
        highlightMatch: false,
      };
    }
    if (hasSearched) {
      return {
        kind: "empty" as const,
        options: [] as GeocodeResult[],
        highlightMatch: false,
      };
    }
    return {
      kind: "searching" as const,
      options: [] as GeocodeResult[],
      highlightMatch: false,
    };
  }, [trimmed, verified, exactHubMatch, matchingHubs, searchError, results, searching, hasSearched]);

  const visibleOptions = modeView.options;
  const showDropdown =
    isOpen &&
    !verified &&
    trimmed.length >= 1 &&
    (trimmed.length >= 2 || visibleOptions.length > 0);

  useEffect(() => {
    setActiveIndex(-1);
  }, [trimmed, results.length, isOpen]);

  useEffect(() => {
    if (activeIndex < 0 || activeIndex >= visibleOptions.length) return;
    const el = optionRefs.current[activeIndex];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, visibleOptions.length]);

  const handleSelect = (item: GeocodeResult) => {
    setText(item.label);
    onChange({
      name: item.label,
      label: item.label,
      lng: item.lng,
      lat: item.lat,
    });
    setIsOpen(false);
    setActiveIndex(-1);
    clearResults();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!showDropdown) {
        if (!verified && trimmed.length >= 1) {
          setIsOpen(true);
          setActiveIndex(visibleOptions.length > 0 ? 0 : -1);
        }
        return;
      }
      if (visibleOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % visibleOptions.length);
      }
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showDropdown) {
        if (!verified && trimmed.length >= 1) {
          setIsOpen(true);
          setActiveIndex(visibleOptions.length > 0 ? visibleOptions.length - 1 : -1);
        }
        return;
      }
      if (visibleOptions.length > 0) {
        setActiveIndex((prev) => (prev <= 0 ? visibleOptions.length - 1 : prev - 1));
      }
      return;
    }

    if (e.key === "Enter" && showDropdown && visibleOptions.length > 0) {
      e.preventDefault();
      const chosen = visibleOptions[activeIndex >= 0 ? activeIndex : 0];
      if (chosen) {
        handleSelect(chosen);
      }
      return;
    }

    if (e.key === "Escape" && showDropdown) {
      e.preventDefault();
      setIsOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (e.key === "Tab") {
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  const listboxId = `${id}-listbox`;
  const activeOptionId =
    showDropdown && activeIndex >= 0 && activeIndex < visibleOptions.length
      ? `${id}-option-${activeIndex}`
      : undefined;

  const isSelectedOption = (item: GeocodeResult) =>
    verified &&
    value.name.trim().toLowerCase() === item.label.trim().toLowerCase() &&
    typeof value.lat === "number" &&
    typeof value.lng === "number" &&
    Math.abs(value.lat - item.lat) < 0.01 &&
    Math.abs(value.lng - item.lng) < 0.01;

  return (
    <div ref={containerRef} className="relative flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs font-semibold text-slate-700">
        {label}
      </label>

      <div className="relative flex items-center">
        {searching && !verified ? (
          <Loader2
            className="pointer-events-none absolute left-2.5 h-4 w-4 animate-spin text-[#1D5FD1]"
            aria-hidden="true"
          />
        ) : (
          <MapPin
            className={`pointer-events-none absolute left-2.5 h-4 w-4 ${
              error ? "text-red-600" : verified ? "text-[#1D5FD1]" : "text-slate-500"
            }`}
            aria-hidden="true"
          />
        )}

        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls={listboxId}
          aria-activedescendant={activeOptionId}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          value={text}
          placeholder={placeholder}
          maxLength={160}
          autoComplete="off"
          onFocus={() => setIsOpen(true)}
          onClick={() => {
            if (!isOpen) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          onChange={(e) => {
            const v = e.target.value;
            setText(v);
            setIsOpen(true);
            onChange({ name: v });
          }}
          className={`h-9 w-full rounded-lg border bg-white pl-8 ${
            verified && text ? "pr-12" : text ? "pr-7" : "pr-3"
          } text-[13px] font-medium text-slate-900 placeholder:text-slate-500 focus:outline-none ${
            error ? "border-red-500" : "border-slate-300"
          }`}
        />

        {verified && text && (
          <Check
            className="pointer-events-none absolute right-7.5 h-3.5 w-3.5 text-emerald-600"
            aria-hidden="true"
          />
        )}

        {text && (
          <button
            type="button"
            aria-label={`Clear ${label}`}
            onClick={() => {
              setText("");
              onChange({ name: "" });
              clearResults();
              setIsOpen(true);
              setActiveIndex(-1);
              inputRef.current?.focus();
            }}
            className="absolute right-1.5 flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus:outline-none"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {showDropdown && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="absolute top-full left-0 z-40 mt-2 min-w-full w-max max-w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-xl border border-slate-200/90 bg-white p-1.5 shadow-xl shadow-slate-900/10"
        >
          {modeView.kind === "error" && (
            <div className="mb-1 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
              Location search unavailable
            </div>
          )}

          {modeView.kind === "searching" && visibleOptions.length === 0 && (
            <div className="flex items-center gap-2 px-3.5 py-3 text-xs text-slate-600">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1D5FD1]" aria-hidden="true" />
              <span>Searching...</span>
            </div>
          )}

          {modeView.kind === "empty" && (
            <div className="px-3.5 py-3">
              <p className="text-xs font-medium text-slate-800">
                No locations found for “{trimmed}”
              </p>
              <p className="mt-0.5 text-[11.5px] text-slate-500">
                Try city and state, e.g. Denver, CO
              </p>
            </div>
          )}

          {visibleOptions.length > 0 && (
            <ul role="presentation" className="no-scrollbar max-h-72 space-y-0.5 overflow-y-auto">
              {visibleOptions.map((item, idx) => {
                const active = idx === activeIndex;
                const selected = isSelectedOption(item);
                return (
                  <li role="presentation" key={`${item.label}-${item.lat}-${item.lng}`}>
                    <button
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      id={`${id}-option-${idx}`}
                      type="button"
                      role="option"
                      aria-label={item.subtitle ? `${item.label}, ${item.subtitle}` : item.label}
                      aria-selected={selected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        skipNextClickRef.current = true;
                        handleSelect(item);
                      }}
                      onClick={() => {
                        if (skipNextClickRef.current) {
                          skipNextClickRef.current = false;
                          return;
                        }
                        handleSelect(item);
                      }}
                      className={`flex h-auto min-h-0 w-full items-start gap-2.5 rounded-lg px-3.5 py-2.5 text-left transition-colors ${
                        active
                          ? "bg-blue-50/90 text-[#1D5FD1]"
                          : "text-slate-800 hover:bg-slate-50"
                      }`}
                    >
                      <MapPin
                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                          active || selected ? "text-[#1D5FD1]" : "text-slate-400"
                        }`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[13px] font-medium leading-snug text-slate-900">
                            {renderHighlightedLabel(
                              item.label,
                              trimmed,
                              modeView.highlightMatch,
                            )}
                          </span>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {selected && (
                              <Check
                                className="h-3.5 w-3.5 text-emerald-600"
                                aria-hidden="true"
                              />
                            )}
                            {item.place_type && item.place_type !== "Hub" && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                {item.place_type}
                              </span>
                            )}
                          </div>
                        </div>
                        {item.subtitle && (
                          <p className="mt-0.5 truncate text-[11.5px] leading-snug text-slate-500">
                            {item.subtitle}
                          </p>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
