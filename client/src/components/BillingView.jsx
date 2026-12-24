import React, { useEffect, useState } from 'react';
import { Receipt, ChevronDown, ChevronRight, Clock, Loader2, Info } from 'lucide-react';
import { apiRequest } from '../api';
import { formatDateTime, formatDuration, formatINR, stateBadgeClasses } from '../utils';

export default function BillingView({ tenants, currentUser, refreshTick }) {
  const isAdmin = currentUser?.role === 'admin';
  const [selectedTenantId, setSelectedTenantId] = useState(
    isAdmin ? tenants.find((t) => t.role === 'tenant')?.id || currentUser.id : currentUser.id
  );
  const [bill, setBill] = useState(null);
  const [loading, setLoading] = useState(true);
  const [expandedVmId, setExpandedVmId] = useState(null);

  useEffect(() => {
    if (!selectedTenantId) return;
    setLoading(true);
    apiRequest(`/api/tenants/${selectedTenantId}/bill`)
      .then((data) => {
        setBill(data);
        if (data.vms?.[0] && !expandedVmId) {
          setExpandedVmId(data.vms[0].vm_id);
        }
      })
      .catch(() => setBill(null))
      .finally(() => setLoading(false));
  }, [selectedTenantId, refreshTick]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Metering &amp; Billing</h2>
          <p className="text-sm text-slate-500">
            Simulated invoice computed strictly from every <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">STARTED → STOPPED/TERMINATED</code> Running period in the event log.
          </p>
        </div>

        {isAdmin && (
          <select
            value={selectedTenantId}
            onChange={(e) => {
              setExpandedVmId(null);
              setSelectedTenantId(e.target.value);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.running_vms} running)
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Proof Banner */}
      <div className="rounded-xl bg-blue-50/80 border border-blue-200 px-4 py-3 flex items-start gap-2.5 text-xs text-blue-900">
        <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold">Measured Service Proof:</span> Stopped time is never billed and creation timestamps are never used. Rates:{' '}
          <span className="font-mono font-semibold">₹{bill?.rates?.vcpu_per_hour ?? 3}/vCPU-hr</span> and{' '}
          <span className="font-mono font-semibold">₹{bill?.rates?.ram_gb_per_hour ?? 0.5}/GB-hr RAM</span>. No real money is charged.
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 py-14 flex items-center justify-center gap-2 text-sm text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" /> Calculating bill from vm_events log...
        </div>
      ) : !bill ? (
        <div className="bg-white rounded-2xl border border-slate-200 py-14 text-center text-sm text-slate-400">
          Unable to load billing data.
        </div>
      ) : (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-slate-900 text-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                <span>Total Simulated Bill</span>
                <Receipt className="w-4 h-4 text-blue-400" />
              </div>
              <div className="text-3xl font-bold font-mono tracking-tight">
                {formatINR(bill.summary.total_cost)}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                {bill.tenant_name} · {bill.summary.vm_count} VM(s)
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <div className="text-xs text-slate-500 mb-1">vCPU Charge</div>
              <div className="text-2xl font-bold font-mono text-slate-900">
                {formatINR(bill.summary.vcpu_cost)}
              </div>
              <div className="text-xs text-slate-500 font-mono mt-1">
                {bill.summary.total_vcpu_hours} vCPU-hrs × ₹{bill.rates.vcpu_per_hour}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <div className="text-xs text-slate-500 mb-1">RAM Charge</div>
              <div className="text-2xl font-bold font-mono text-slate-900">
                {formatINR(bill.summary.ram_cost)}
              </div>
              <div className="text-xs text-slate-500 font-mono mt-1">
                {bill.summary.total_ram_gb_hours} GB-hrs × ₹{bill.rates.ram_gb_per_hour}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                <span>Total Billed Runtime</span>
                <Clock className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-bold font-mono text-slate-900">
                {formatDuration(bill.summary.total_running_seconds)}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Across all Running intervals only
              </div>
            </div>
          </div>

          {/* Per-VM Expandable Running Periods */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/70">
              <h3 className="text-sm font-bold text-slate-900">
                Per-VM Running Period Breakdown (click any VM to inspect intervals)
              </h3>
            </div>

            {bill.vms.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-400">
                This tenant has no VMs yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {bill.vms.map((v) => {
                  const open = expandedVmId === v.vm_id;
                  return (
                    <div key={v.vm_id}>
                      <button
                        type="button"
                        onClick={() => setExpandedVmId(open ? null : v.vm_id)}
                        className="w-full px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70 transition cursor-pointer text-left"
                      >
                        <div className="flex items-center gap-3">
                          {open ? (
                            <ChevronDown className="w-4 h-4 text-slate-400" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-slate-400" />
                          )}
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold text-sm text-slate-900">
                                {v.vm_name}
                              </span>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${stateBadgeClasses(v.state)}`}>
                                {v.state}
                              </span>
                            </div>
                            <div className="text-xs text-slate-500 font-mono">
                              {v.vcpu} vCPU · {v.ram_gb} GB RAM · {v.running_periods_count} Running period(s) · Total: {formatDuration(v.total_running_seconds)}
                            </div>
                          </div>
                        </div>

                        <div className="text-right font-mono">
                          <div className="font-bold text-slate-900">{formatINR(v.total_cost)}</div>
                          <div className="text-[11px] text-slate-400">
                            CPU {formatINR(v.vcpu_cost)} + RAM {formatINR(v.ram_cost)}
                          </div>
                        </div>
                      </button>

                      {open && (
                        <div className="bg-slate-50/80 border-t border-slate-100 px-5 py-3">
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs text-left">
                              <thead>
                                <tr className="text-slate-400 uppercase tracking-wider text-[10px]">
                                  <th className="py-1.5 pr-4">#</th>
                                  <th className="py-1.5 pr-4">Started At</th>
                                  <th className="py-1.5 pr-4">Stopped / Now</th>
                                  <th className="py-1.5 pr-4">Duration</th>
                                  <th className="py-1.5 pr-4">Status</th>
                                  <th className="py-1.5 text-right">Period Cost</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/70 font-mono">
                                {v.running_periods.map((p, idx) => (
                                  <tr key={idx}>
                                    <td className="py-2 pr-4 text-slate-400">{idx + 1}</td>
                                    <td className="py-2 pr-4 text-slate-700">{formatDateTime(p.started_at)}</td>
                                    <td className="py-2 pr-4 text-slate-700">
                                      {p.active ? (
                                        <span className="text-emerald-700 font-semibold">Running (now)</span>
                                      ) : (
                                        formatDateTime(p.stopped_at)
                                      )}
                                    </td>
                                    <td className="py-2 pr-4 text-slate-800 font-semibold">
                                      {formatDuration(p.duration_seconds)}
                                    </td>
                                    <td className="py-2 pr-4">
                                      {p.active ? (
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px]">
                                          active
                                        </span>
                                      ) : (
                                        <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px]">
                                          {p.closed_by}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2 text-right font-semibold text-slate-900">
                                      {formatINR(p.cost)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
