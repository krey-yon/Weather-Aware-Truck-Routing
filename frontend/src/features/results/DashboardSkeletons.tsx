import { ListOrdered, Loader2 } from "lucide-react";

export function RouteComparisonSkeleton() {
  return (
    <section
      role="status"
      aria-live="polite"
      aria-label="Loading routes"
      className="comparison-panel flex flex-col gap-2"
    >
      <div className="grid grid-cols-1 overflow-hidden rounded-[10px] border border-slate-200 bg-white sm:grid-cols-[28%_1fr]">
        <div className="flex items-center gap-2 border-b border-slate-200 bg-[#F5F9FD] px-3 py-2 sm:border-r sm:border-b-0">
          <div className="rw-skeleton t-skel h-6 w-6 shrink-0 rounded-[7px]" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="rw-skeleton t-skel h-2.5 w-20 rounded" />
            <div className="rw-skeleton t-skel h-3 w-12 rounded" />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="rw-skeleton t-skel h-4 w-52 max-w-full rounded" />
            <div className="rw-skeleton t-skel h-3 w-40 max-w-full rounded" />
          </div>
          <div className="rw-skeleton t-skel h-7 w-28 shrink-0 rounded-lg" />
        </div>
      </div>

      <div className="dashboard-panel comparison-matrix-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="comparison-matrix w-full border-separate border-spacing-0" aria-hidden="true">
            <thead>
              <tr>
                <th scope="col" className="comparison-metric-head bg-[#F5F9FD]" />
                {[0, 1, 2].map((col) => (
                  <th key={col} scope="col" className="comparison-route-col">
                    <div className="flex flex-col items-center gap-1 py-0.5">
                      <div className="rw-skeleton t-skel h-4 w-8 rounded-[5px]" />
                      <div className="rw-skeleton t-skel h-3.5 w-20 rounded" />
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[0, 1, 2, 3, 4, 5].map((rowIdx) => (
                <tr key={rowIdx}>
                  <th scope="row" className="comparison-metric-cell bg-[#F5F9FD]">
                    <div className="flex items-center gap-2">
                      <div className="rw-skeleton t-skel h-4 w-4 rounded" />
                      <div className="rw-skeleton t-skel h-3.5 w-20 rounded" />
                    </div>
                  </th>
                  {[0, 1, 2].map((col) => (
                    <td key={col} className="comparison-value-cell">
                      <div className="rw-skeleton t-skel mx-auto h-3.5 w-14 rounded" />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

export function CheckpointDetailSkeleton() {
  return (
    <section
      role="status"
      aria-live="polite"
      aria-label="Loading checkpoints"
      className="dashboard-panel checkpoint-panel overflow-hidden"
      data-expanded="false"
      data-collapsed="false"
    >
      <div className="border-b border-slate-200 px-3 py-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="rw-skeleton t-skel h-5 w-8 rounded-[5px]" />
            <div className="rw-skeleton t-skel h-4 w-36 rounded" />
          </div>
          <div className="rw-skeleton t-skel h-5 w-14 rounded-md" />
        </div>
        <div className="rw-skeleton t-skel mt-1.5 h-3 w-64 max-w-full rounded" />
      </div>

      <div className="checkpoint-scroll overflow-hidden">
        <table className="dashboard-table checkpoint-table" aria-hidden="true">
          <thead className="bg-slate-50/95">
            <tr className="border-b border-slate-200 text-xs font-semibold text-slate-400">
              <th scope="col" className="w-8 px-1.5 py-2 text-center">
                <ListOrdered size={13} className="mx-auto text-slate-400" aria-hidden="true" />
              </th>
              <th scope="col" className="px-1.5 py-2">Checkpoint</th>
              <th scope="col" className="px-1.5 py-2">ETA (ET)</th>
              <th scope="col">Weather</th>
              <th scope="col">Risk</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {Array.from({ length: 10 }, (_, idx) => (
              <tr key={idx}>
                <td className="py-2 text-center">
                  <div className="rw-skeleton t-skel mx-auto h-3 w-4 rounded" />
                </td>
                <td className="py-2">
                  <div className="flex items-center gap-2">
                    <div className="rw-skeleton t-skel h-2.5 w-2.5 shrink-0 rounded-full" />
                    <div className="rw-skeleton t-skel h-3.5 w-36 rounded" />
                  </div>
                </td>
                <td className="px-1.5 py-2">
                  <div className="rw-skeleton t-skel h-3 w-12 rounded" />
                </td>
                <td className="py-2">
                  <div className="rw-skeleton t-skel h-3.5 w-20 rounded" />
                </td>
                <td className="py-2">
                  <div className="rw-skeleton t-skel h-3 w-16 rounded" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function MapLoadingOverlay() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading map routes and weather"
      className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center rounded-[var(--rw-radius)] bg-white/45 backdrop-blur-[1.5px] transition-opacity"
    >
      <div className="inline-flex items-center gap-2 rounded-full border border-slate-200/90 bg-white/95 px-4 py-2 text-xs font-semibold text-slate-800 shadow-lg">
        <Loader2 className="h-4 w-4 animate-spin text-[#1D5FD1]" aria-hidden="true" />
        <span>Loading routes &amp; weather...</span>
      </div>
    </div>
  );
}
