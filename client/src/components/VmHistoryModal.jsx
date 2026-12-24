import React, { useEffect, useState } from 'react';
import { X, History, Loader2, ArrowRight } from 'lucide-react';
import { apiRequest } from '../api';
import { eventBadgeClasses, formatDateTime, stateBadgeClasses } from '../utils';

export default function VmHistoryModal({ vm, onClose }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!vm) return;
    setLoading(true);
    apiRequest(`/api/vms/${vm.id}`)
      .then((data) => setEvents(data.events || []))
      .catch(() => setEvents([]))
      .finally(() => setLoading(false));
  }, [vm]);

  if (!vm) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <History className="w-4 h-4 text-blue-600" />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 font-mono">{vm.name}</h3>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${stateBadgeClasses(vm.state)}`}>
                  {vm.state}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {vm.vcpu} vCPU · {vm.ram_gb} GB RAM · {vm.host_id} · Event Audit Log
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-3">
          {loading ? (
            <div className="flex items-center justify-center py-10 text-slate-400 text-sm gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading lifecycle events...
            </div>
          ) : events.length === 0 ? (
            <div className="text-center py-10 text-sm text-slate-400">No events recorded.</div>
          ) : (
            events.map((ev) => (
              <div key={ev.id} className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/50">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${eventBadgeClasses(ev.event_type)}`}>
                    {ev.event_type}
                  </span>
                  <span className="text-xs font-mono text-slate-500">{formatDateTime(ev.created_at)}</span>
                </div>
                <div className="text-sm text-slate-800">{ev.reason || '—'}</div>
                <div className="flex items-center gap-3 text-xs text-slate-500 mt-1.5">
                  <span>Actor: {ev.actor}</span>
                  {(ev.from_host_id || ev.to_host_id) && (
                    <span className="font-mono flex items-center gap-1">
                      {ev.from_host_id && <span>{ev.from_host_id}</span>}
                      {ev.from_host_id && ev.to_host_id && <ArrowRight className="w-3 h-3" />}
                      {ev.to_host_id && <span>{ev.to_host_id}</span>}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
