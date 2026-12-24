import React, { useMemo, useState } from 'react';
import { ScrollText, ArrowRight } from 'lucide-react';
import { eventBadgeClasses, formatDateTime } from '../utils';

const TYPES = ['ALL', 'CREATED', 'STARTED', 'STOPPED', 'MIGRATED', 'TERMINATED', 'AUTOSCALE', 'CONSOLIDATION', 'POLICY_CHANGED'];

export default function EventsView({ events, currentUser }) {
  const isAdmin = currentUser?.role === 'admin';
  const [filterType, setFilterType] = useState('ALL');

  const filtered = useMemo(() => {
    if (filterType === 'ALL') return events;
    return events.filter((e) => e.event_type === filterType);
  }, [events, filterType]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Immutable Event Log</h2>
        <p className="text-sm text-slate-500">
          Every VM lifecycle change, live migration, auto-scale action, consolidation and policy switch is persisted here and powers billing.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {TYPES.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setFilterType(t)}
            className={`px-3 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
              filterType === t
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] uppercase tracking-wider font-semibold text-slate-500">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Event</th>
                <th className="py-3 px-4">VM</th>
                {isAdmin && <th className="py-3 px-4">Tenant</th>}
                <th className="py-3 px-4">Host Transition</th>
                <th className="py-3 px-4">Details</th>
                <th className="py-3 px-4">Actor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 7 : 6} className="py-12 text-center text-slate-400">
                    <ScrollText className="w-7 h-7 mx-auto mb-2 opacity-40" />
                    No events match this filter.
                  </td>
                </tr>
              ) : (
                filtered.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                      {formatDateTime(ev.created_at)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${eventBadgeClasses(ev.event_type)}`}>
                        {ev.event_type}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-slate-800 whitespace-nowrap">
                      {ev.vm_name || ev.vm_id || '—'}
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {ev.tenant_name || 'System'}
                      </td>
                    )}
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {ev.from_host_id || ev.to_host_id ? (
                        <span className="inline-flex items-center gap-1">
                          {ev.from_host_id && <span>{ev.from_host_id}</span>}
                          {ev.from_host_id && ev.to_host_id && <ArrowRight className="w-3 h-3 text-slate-400" />}
                          {ev.to_host_id && <span className="font-semibold text-slate-800">{ev.to_host_id}</span>}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-700 max-w-sm">{ev.reason || '—'}</td>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">{ev.actor}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
