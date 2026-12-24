import React, { useMemo, useState } from 'react';
import {
  Plus,
  Play,
  Square,
  Trash2,
  ArrowRightLeft,
  History,
  Search,
  Loader2,
  Box,
} from 'lucide-react';
import { apiRequest } from '../api';
import { getImageName, stateBadgeClasses } from '../utils';

export default function VmsView({
  vms,
  config,
  currentUser,
  onOpenCreateVm,
  onOpenMigrate,
  onOpenHistory,
  onRefresh,
  onNotify,
}) {
  const isAdmin = currentUser?.role === 'admin';
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('ALL');
  const [busyId, setBusyId] = useState(null);

  const filtered = useMemo(() => {
    return vms.filter((vm) => {
      if (stateFilter !== 'ALL' && vm.state !== stateFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          vm.name.toLowerCase().includes(q) ||
          vm.host_id.toLowerCase().includes(q) ||
          (vm.tenant_name || '').toLowerCase().includes(q) ||
          vm.os_image.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [vms, search, stateFilter]);

  async function runAction(vm, action) {
    if (
      action === 'terminate' &&
      !window.confirm(`Permanently terminate '${vm.name}'? Its billing period stops immediately and it cannot be restarted.`)
    ) {
      return;
    }

    setBusyId(`${vm.id}-${action}`);
    try {
      const res = await apiRequest(`/api/vms/${vm.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      onNotify({ type: 'success', text: res.message || `Action '${action}' completed.` });
      await onRefresh();
    } catch (err) {
      onNotify({ type: 'error', text: err.message });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {isAdmin ? 'All Virtual Machines' : 'My Virtual Machines'}
          </h2>
          <p className="text-sm text-slate-500">
            {isAdmin
              ? 'Full multi-tenant inventory with lifecycle control & live migration.'
              : `Tenant-isolated view for ${currentUser?.name}. You only see and control your own VMs.`}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenCreateVm}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Create VM
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by VM name, host, OS image or tenant..."
            className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/25"
          />
        </div>
        <div className="flex rounded-xl bg-white border border-slate-200 p-1">
          {['ALL', 'Running', 'Stopped', 'Terminated'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStateFilter(st)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                stateFilter === st
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] uppercase tracking-wider font-semibold text-slate-500">
                <th className="py-3 px-4">VM Name</th>
                {isAdmin && <th className="py-3 px-4">Tenant</th>}
                <th className="py-3 px-4">State</th>
                <th className="py-3 px-4">Host</th>
                <th className="py-3 px-4">Size</th>
                <th className="py-3 px-4">OS Image</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 7 : 6} className="py-12 text-center text-slate-400">
                    <Box className="w-7 h-7 mx-auto mb-2 opacity-40" />
                    <div>No virtual machines match this view.</div>
                  </td>
                </tr>
              ) : (
                filtered.map((vm) => (
                  <tr key={vm.id} className="hover:bg-slate-50/60 transition">
                    <td className="py-3.5 px-4">
                      <div className="font-mono font-semibold text-slate-900">{vm.name}</div>
                      <div className="text-[11px] font-mono text-slate-400">{vm.id}</div>
                    </td>
                    {isAdmin && (
                      <td className="py-3.5 px-4">
                        <span className="inline-flex px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-medium">
                          {vm.tenant_name}
                        </span>
                      </td>
                    )}
                    <td className="py-3.5 px-4">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${stateBadgeClasses(vm.state)}`}>
                        {vm.state}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-700">
                      {vm.host_id}
                      {vm.state === 'Stopped' && (
                        <div className="text-[10px] font-sans text-amber-600">pinned (0 used)</div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-800 whitespace-nowrap">
                      {vm.vcpu} vCPU · {vm.ram_gb} GB
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {getImageName(config?.os_images, vm.os_image)}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        {vm.state === 'Stopped' && (
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => runAction(vm, 'start')}
                            title="Start VM (auto-migrates if pinned host is full)"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {busyId === `${vm.id}-start` ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Play className="w-3.5 h-3.5" />
                            )}
                            Start
                          </button>
                        )}

                        {vm.state === 'Running' && (
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => runAction(vm, 'stop')}
                            title="Stop VM (frees CPU & RAM, stays on host)"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {busyId === `${vm.id}-stop` ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Square className="w-3.5 h-3.5" />
                            )}
                            Stop
                          </button>
                        )}

                        {isAdmin && vm.state === 'Running' && (
                          <button
                            type="button"
                            onClick={() => onOpenMigrate(vm)}
                            title="Live migrate to another host"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 text-xs font-semibold cursor-pointer"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            Migrate
                          </button>
                        )}

                        {vm.state !== 'Terminated' && (
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => runAction(vm, 'terminate')}
                            title="Terminate VM permanently"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer disabled:opacity-50"
                          >
                            {busyId === `${vm.id}-terminate` ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onOpenHistory(vm)}
                          title="View event history"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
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
