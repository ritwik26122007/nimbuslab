import React, { useState } from 'react';
import {
  Server,
  Cpu,
  MemoryStick,
  Zap,
  Power,
  PowerOff,
  Plus,
  SlidersHorizontal,
  Loader2,
  CheckCircle2,
  X,
  ArrowRightLeft,
} from 'lucide-react';
import { apiRequest } from '../api';
import { stateBadgeClasses, utilizationColor } from '../utils';

export default function HostsView({
  hostsData,
  config,
  currentUser,
  onOpenCreateVm,
  onRefresh,
  onNotify,
  onOpenMigrate,
}) {
  const isAdmin = currentUser?.role === 'admin';
  const [policyLoading, setPolicyLoading] = useState(false);
  const [consolidating, setConsolidating] = useState(false);
  const [poweringId, setPoweringId] = useState(null);
  const [consolidationReport, setConsolidationReport] = useState(null);

  const summary = hostsData?.summary || {};
  const hosts = hostsData?.hosts || [];
  const activePolicy = hostsData?.placement_policy || config?.placement_policy || 'best-fit';

  async function switchPolicy(policy) {
    if (policy === activePolicy) return;
    setPolicyLoading(true);
    try {
      await apiRequest('/api/settings/placement', {
        method: 'PATCH',
        body: JSON.stringify({ policy }),
      });
      onNotify({ type: 'success', text: `Placement policy switched to ${policy}.` });
      await onRefresh();
    } catch (err) {
      onNotify({ type: 'error', text: err.message });
    } finally {
      setPolicyLoading(false);
    }
  }

  async function handleConsolidate() {
    setConsolidating(true);
    try {
      const report = await apiRequest('/api/hosts/consolidate', { method: 'POST' });
      setConsolidationReport(report);
      onNotify({
        type: 'success',
        text: `Consolidated ${report.online_before} → ${report.online_after} online hosts (${report.migrations.length} migrated, ${report.energy_saved.watts_saved} W saved).`,
      });
      await onRefresh();
    } catch (err) {
      onNotify({ type: 'error', text: err.message });
    } finally {
      setConsolidating(false);
    }
  }

  async function toggleHostPower(host) {
    const nextState = host.power_state === 'online' ? 'powered_off' : 'online';
    setPoweringId(host.id);
    try {
      await apiRequest(`/api/hosts/${host.id}/power`, {
        method: 'PATCH',
        body: JSON.stringify({ power_state: nextState }),
      });
      onNotify({
        type: 'success',
        text: `${host.id} is now ${nextState === 'online' ? 'Online' : 'Powered Off'}.`,
      });
      await onRefresh();
    } catch (err) {
      onNotify({ type: 'error', text: err.message });
    } finally {
      setPoweringId(null);
    }
  }

  const vcpuPct =
    summary.total_vcpu_capacity > 0
      ? Math.round((summary.used_vcpu / summary.total_vcpu_capacity) * 100)
      : 0;
  const ramPct =
    summary.total_ram_capacity_gb > 0
      ? Math.round((summary.used_ram_gb / summary.total_ram_capacity_gb) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Physical Host Pool</h2>
          <p className="text-sm text-slate-500">
            {config?.physical_hosts ?? 4} hosts · {config?.host_physical_cores ?? 16} cores &amp; {config?.host_ram_gb ?? 32} GB RAM each ·{' '}
            <span className="font-mono text-slate-700">{config?.cpu_overcommit_ratio ?? 1.5}× CPU overcommit</span> ({config?.host_vcpu_capacity ?? 24} vCPU/host), RAM never overcommitted.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isAdmin && (
            <button
              type="button"
              onClick={handleConsolidate}
              disabled={consolidating}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-800 text-sm font-semibold transition cursor-pointer disabled:opacity-60"
            >
              {consolidating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Zap className="w-4 h-4 text-teal-600" />
              )}
              Consolidate Cluster
            </button>
          )}
          <button
            type="button"
            onClick={onOpenCreateVm}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create VM
          </button>
        </div>
      </div>

      {/* Consolidation Result Banner */}
      {consolidationReport && (
        <div className="rounded-2xl bg-gradient-to-r from-teal-50 via-emerald-50 to-cyan-50 border border-teal-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-sm text-teal-950">
                Cluster Consolidated: {consolidationReport.online_before} → {consolidationReport.online_after} Online Hosts
              </div>
              <div className="text-xs text-teal-800 mt-0.5">
                {consolidationReport.migrations.length} VM migration(s) logged ·{' '}
                {consolidationReport.hosts_to_power_off.length > 0
                  ? `Powered off: ${consolidationReport.hosts_to_power_off.join(', ')}`
                  : 'All hosts required for current workload'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="bg-white/80 rounded-xl px-3 py-1.5 border border-teal-200/70">
                <div className="text-sm font-bold font-mono text-teal-700">
                  {consolidationReport.energy_saved.watts_saved} W
                </div>
                <div className="text-[10px] text-slate-500">Power Saved</div>
              </div>
              <div className="bg-white/80 rounded-xl px-3 py-1.5 border border-teal-200/70">
                <div className="text-sm font-bold font-mono text-teal-700">
                  {consolidationReport.energy_saved.kwh_saved_per_month} kWh
                </div>
                <div className="text-[10px] text-slate-500">Est. / month</div>
              </div>
              <div className="bg-white/80 rounded-xl px-3 py-1.5 border border-teal-200/70">
                <div className="text-sm font-bold font-mono text-emerald-700">
                  ₹{consolidationReport.energy_saved.inr_saved_per_month}
                </div>
                <div className="text-[10px] text-slate-500">
                  {consolidationReport.energy_saved.co2_saved_kg_per_month} kg CO₂
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setConsolidationReport(null)}
              className="p-1 text-teal-600 hover:bg-teal-100 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Cluster KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 mb-2">
            <span>Virtual CPU Pool</span>
            <Cpu className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold font-mono text-slate-900">
            {summary.used_vcpu ?? 0}
            <span className="text-sm font-normal text-slate-400"> / {summary.total_vcpu_capacity ?? 0} vCPU</span>
          </div>
          <div className="mt-2.5 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div className={`h-full rounded-full transition-all ${utilizationColor(vcpuPct)}`} style={{ width: `${Math.min(100, vcpuPct)}%` }} />
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500 font-mono">
            {summary.free_vcpu ?? 0} free · {summary.total_physical_cores ?? 64} physical cores
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 mb-2">
            <span>Memory Pool (No Overcommit)</span>
            <MemoryStick className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-bold font-mono text-slate-900">
            {summary.used_ram_gb ?? 0}
            <span className="text-sm font-normal text-slate-400"> / {summary.total_ram_capacity_gb ?? 0} GB</span>
          </div>
          <div className="mt-2.5 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div className={`h-full rounded-full transition-all ${utilizationColor(ramPct)}`} style={{ width: `${Math.min(100, ramPct)}%` }} />
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500 font-mono">
            {summary.free_ram_gb ?? 0} GB free · {summary.total_physical_ram_gb ?? 128} GB physical
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 mb-2">
            <span>Host Availability</span>
            <Server className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold font-mono text-slate-900">
            {summary.online_hosts ?? 0}
            <span className="text-sm font-normal text-slate-400"> / {summary.total_hosts ?? 4} online</span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {summary.running_vms ?? 0} Running VMs · {summary.stopped_vms ?? 0} Stopped
          </div>
          {summary.powered_off_hosts > 0 && (
            <div className="mt-1 text-[11px] font-medium text-teal-700">
              {summary.powered_off_hosts} host(s) powered off saving energy
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 mb-2">
            <span>Placement Policy</span>
            <SlidersHorizontal className="w-4 h-4 text-violet-600" />
          </div>
          <div className="flex rounded-xl bg-slate-100 p-1 mt-1">
            {['best-fit', 'first-fit'].map((p) => (
              <button
                key={p}
                type="button"
                disabled={!isAdmin || policyLoading}
                onClick={() => switchPolicy(p)}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg font-mono transition ${
                  activePolicy === p
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                } ${isAdmin ? 'cursor-pointer' : 'cursor-default'}`}
              >
                {p}
              </button>
            ))}
          </div>
          <div className="mt-2 text-[11px] text-slate-500">
            {activePolicy === 'best-fit'
              ? 'Packs tightly onto host with least leftover RAM.'
              : 'Places on first online host with enough room.'}
            {!isAdmin && ' (Admin controls)'}
          </div>
        </div>
      </div>

      {/* Physical Host Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {hosts.map((h) => {
          const isOnline = h.power_state === 'online';
          return (
            <div
              key={h.id}
              className={`rounded-2xl border transition p-5 shadow-xs ${
                isOnline
                  ? 'bg-white border-slate-200'
                  : 'bg-slate-50/90 border-dashed border-slate-300 opacity-85'
              }`}
            >
              {/* Host Header */}
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                      isOnline
                        ? 'bg-blue-50 text-blue-600 ring-1 ring-blue-100'
                        : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    {isOnline ? <Server className="w-5 h-5" /> : <PowerOff className="w-5 h-5" />}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">{h.id}</span>
                      <span className="text-xs text-slate-400">· {h.name}</span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase tracking-wide ${
                          isOnline
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {isOnline ? 'Online' : 'Powered Off'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {h.rack} · {h.zone} · Physical:{' '}
                      <span className="font-mono text-slate-700">
                        {h.physical_cores} cores, {h.ram_gb} GB RAM
                      </span>
                    </div>
                  </div>
                </div>

                {isAdmin && (
                  <button
                    type="button"
                    disabled={poweringId === h.id}
                    onClick={() => toggleHostPower(h)}
                    title={isOnline ? 'Power off empty host' : 'Power on host'}
                    className={`p-2 rounded-xl border text-xs font-medium transition cursor-pointer ${
                      isOnline
                        ? 'border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-rose-600'
                        : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    }`}
                  >
                    {poweringId === h.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Power className="w-4 h-4" />
                    )}
                  </button>
                )}
              </div>

              {/* Resource Meters: Virtual Capacity (after overcommit), Used & Free */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-semibold text-slate-700">vCPU (1.5× overcommit)</span>
                    <span className="font-mono text-slate-500">{h.cpu_utilization_pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 overflow-hidden mb-1.5">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${utilizationColor(h.cpu_utilization_pct)}`}
                      style={{ width: `${Math.min(100, h.cpu_utilization_pct)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] font-mono text-slate-600">
                    <span>Used: {h.used_vcpu}</span>
                    <span>Free: {h.free_vcpu}</span>
                    <span>Cap: {h.vcpu_capacity}</span>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-semibold text-slate-700">RAM (1.0× strict)</span>
                    <span className="font-mono text-slate-500">{h.ram_utilization_pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 overflow-hidden mb-1.5">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${utilizationColor(h.ram_utilization_pct)}`}
                      style={{ width: `${Math.min(100, h.ram_utilization_pct)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] font-mono text-slate-600">
                    <span>Used: {h.used_ram_gb}G</span>
                    <span>Free: {h.free_ram_gb}G</span>
                    <span>Cap: {h.ram_capacity_gb}G</span>
                  </div>
                </div>
              </div>

              {/* Resident VMs */}
              <div>
                <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold text-slate-400 mb-2">
                  <span>
                    Assigned VMs ({h.running_vm_count} running · {h.stopped_vm_count} stopped)
                  </span>
                  {!isAdmin && h.other_tenant_vm_count > 0 && (
                    <span className="normal-case font-normal text-slate-400">
                      +{h.other_tenant_vm_count} other tenant VM(s) hidden
                    </span>
                  )}
                </div>

                {h.vms.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-3 px-3 text-xs text-slate-400 text-center">
                    {isOnline
                      ? isAdmin
                        ? 'Host is idle — ready for new VM placement or power-off.'
                        : 'No VMs belonging to your tenant on this host.'
                      : 'Powered off to save energy.'}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {h.vms.map((vm) => (
                      <div
                        key={vm.id}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-2xs"
                      >
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${stateBadgeClasses(vm.state)}`}>
                          {vm.state}
                        </span>
                        <span className="font-mono font-semibold text-slate-800">{vm.name}</span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {vm.vcpu}c/{vm.ram_gb}G
                        </span>
                        {isAdmin && (
                          <span className="text-[10px] text-slate-400 hidden sm:inline">
                            {vm.tenant_name}
                          </span>
                        )}
                        {isAdmin && vm.state === 'Running' && (
                          <button
                            type="button"
                            onClick={() => onOpenMigrate(vm)}
                            title={`Live migrate ${vm.name}`}
                            className="p-0.5 rounded text-violet-600 hover:bg-violet-50 cursor-pointer"
                          >
                            <ArrowRightLeft className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
