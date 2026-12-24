import React, { useState } from 'react';
import { Grid3X3, RefreshCw } from 'lucide-react';
import { formatTimeShort, heatmapCellStyle } from '../utils';

export default function HeatmapView({ heatmap, onRefresh }) {
  const [metric, setMetric] = useState('ram'); // 'ram' | 'cpu'
  const hosts = heatmap?.hosts || [];
  const series = heatmap?.series || {};

  // Build aligned column headers from longest host series
  const maxLen = Math.max(0, ...hosts.map((h) => (series[h.id] || []).length));
  const refSeries =
    hosts.map((h) => series[h.id] || []).find((s) => s.length === maxLen) || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900">Host Utilization Heatmap</h2>
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200 text-[11px] font-semibold">
              Bonus · Observability
            </span>
          </div>
          <p className="text-sm text-slate-500">
            Persisted time-series snapshots recorded in PostgreSQL on every placement, lifecycle, migration &amp; consolidation event.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-xl bg-white border border-slate-200 p-1">
            <button
              type="button"
              onClick={() => setMetric('ram')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                metric === 'ram' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              RAM %
            </button>
            <button
              type="button"
              onClick={() => setMetric('cpu')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                metric === 'cpu' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              vCPU %
            </button>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            className="p-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
            title="Refresh heatmap"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs overflow-x-auto">
        {hosts.length === 0 || maxLen === 0 ? (
          <div className="py-14 text-center text-slate-400">
            <Grid3X3 className="w-8 h-8 mx-auto mb-2 opacity-40" />
            <div>No utilization snapshots recorded yet.</div>
          </div>
        ) : (
          <div className="min-w-[680px] space-y-3">
            {/* Time Header */}
            <div className="grid gap-2 items-center" style={{ gridTemplateColumns: `120px repeat(${maxLen}, minmax(0, 1fr))` }}>
              <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Host</div>
              {refSeries.map((pt, idx) => (
                <div key={idx} className="text-[10px] font-mono text-slate-400 text-center truncate">
                  {formatTimeShort(pt.recorded_at).slice(0, 5)}
                </div>
              ))}
            </div>

            {/* Host Rows */}
            {hosts.map((h) => {
              const rowPts = series[h.id] || [];
              return (
                <div
                  key={h.id}
                  className="grid gap-2 items-center"
                  style={{ gridTemplateColumns: `120px repeat(${maxLen}, minmax(0, 1fr))` }}
                >
                  <div>
                    <div className="font-mono font-bold text-xs text-slate-900">{h.id}</div>
                    <div className="text-[10px] text-slate-400">
                      {h.power_state === 'online' ? 'Online' : 'Off'}
                    </div>
                  </div>
                  {Array.from({ length: maxLen }).map((_, idx) => {
                    const pt = rowPts[idx];
                    if (!pt) {
                      return <div key={idx} className="h-12 rounded-lg bg-slate-50 border border-slate-100" />;
                    }
                    const val = metric === 'cpu' ? pt.cpu_pct : pt.ram_pct;
                    const tooltip =
                      pt.power_state === 'powered_off'
                        ? `${h.id} @ ${formatTimeShort(pt.recorded_at)} — Powered Off`
                        : `${h.id} @ ${formatTimeShort(pt.recorded_at)} — CPU: ${pt.cpu_used}/${pt.cpu_capacity} (${pt.cpu_pct}%) | RAM: ${pt.ram_used_gb}/${pt.ram_capacity_gb} GB (${pt.ram_pct}%)`;
                    return (
                      <div
                        key={idx}
                        title={tooltip}
                        className={`h-12 rounded-lg flex flex-col items-center justify-center transition-transform hover:scale-105 cursor-default ${heatmapCellStyle(
                          val,
                          pt.power_state
                        )}`}
                      >
                        <span className="font-mono font-bold text-[11px]">
                          {pt.power_state === 'powered_off' ? 'OFF' : `${Math.round(val)}%`}
                        </span>
                        {pt.power_state === 'online' && (
                          <span className="text-[9px] font-mono opacity-80">
                            {metric === 'cpu' ? `${pt.cpu_used}c` : `${pt.ram_used_gb}G`}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* Legend */}
            <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-500">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-medium text-slate-600">Legend:</span>
                {[
                  { label: '0%', cls: 'bg-slate-50 border border-slate-200' },
                  { label: '1–19%', cls: 'bg-blue-50 border border-blue-100' },
                  { label: '20–39%', cls: 'bg-blue-200 border border-blue-300' },
                  { label: '40–59%', cls: 'bg-sky-400 border border-sky-500' },
                  { label: '60–79%', cls: 'bg-amber-400 border border-amber-500' },
                  { label: '80%+', cls: 'bg-rose-500 border border-rose-600' },
                  { label: 'Off', cls: 'bg-slate-100 border border-dashed border-slate-300' },
                ].map((l) => (
                  <span key={l.label} className="inline-flex items-center gap-1">
                    <span className={`w-3.5 h-3.5 rounded ${l.cls}`} />
                    {l.label}
                  </span>
                ))}
              </div>
              <span>Hover any cell for exact vCPU &amp; RAM counts</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
