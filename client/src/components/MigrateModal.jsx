import React, { useState } from 'react';
import { X, ArrowRightLeft, Server, AlertCircle, Loader2, PowerOff } from 'lucide-react';
import { apiRequest } from '../api';

export default function MigrateModal({ vm, hosts, onClose, onMigrated }) {
  const [targetHostId, setTargetHostId] = useState(
    hosts.find((h) => h.id !== vm?.host_id && h.power_state === 'online')?.id || ''
  );
  const [reason, setReason] = useState('Manual load balancing');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!vm) return null;

  async function handleMigrate(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest(`/api/vms/${vm.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'migrate',
          target_host_id: targetHostId,
          reason: reason.trim() || undefined,
        }),
      });
      onMigrated(res);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-violet-100 text-violet-700 flex items-center justify-center">
              <ArrowRightLeft className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Live Migrate VM</h3>
              <p className="text-xs text-slate-500">
                <span className="font-mono font-medium text-slate-800">{vm.name}</span> · {vm.vcpu} vCPU, {vm.ram_gb} GB RAM · on{' '}
                <span className="font-mono">{vm.host_id}</span>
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

        <form onSubmit={handleMigrate} className="p-6 space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              Select target host
            </label>
            <div className="space-y-2">
              {hosts
                .filter((h) => h.id !== vm.host_id)
                .map((h) => {
                  const fits =
                    h.power_state === 'online' &&
                    h.free_vcpu >= vm.vcpu &&
                    h.free_ram_gb >= vm.ram_gb;
                  const selected = targetHostId === h.id;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => setTargetHostId(h.id)}
                      className={`w-full text-left rounded-xl border p-3 transition flex items-center justify-between cursor-pointer ${
                        selected
                          ? 'border-violet-500 bg-violet-50/70 ring-1 ring-violet-500/30'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        {h.power_state === 'online' ? (
                          <Server className="w-4 h-4 text-slate-600" />
                        ) : (
                          <PowerOff className="w-4 h-4 text-slate-400" />
                        )}
                        <div>
                          <div className="text-sm font-semibold text-slate-900 font-mono">
                            {h.id} <span className="font-sans font-normal text-xs text-slate-500">({h.zone})</span>
                          </div>
                          <div className="text-xs text-slate-500 font-mono">
                            Free: {h.free_vcpu} vCPU · {h.free_ram_gb} GB RAM
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                          h.power_state !== 'online'
                            ? 'bg-slate-100 text-slate-500'
                            : fits
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                        }`}
                      >
                        {h.power_state !== 'online' ? 'Powered Off' : fits ? 'Fits' : 'Insufficient'}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Migration reason (logged to event audit)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500/30"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !targetHostId}
              className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:bg-violet-300 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              Execute Live Migration
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
