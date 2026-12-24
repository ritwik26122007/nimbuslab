import React, { useState } from 'react';
import { TrendingUp, Plus, Flame, Trash2, Loader2, X } from 'lucide-react';
import { apiRequest } from '../api';
import { getImageName, relativeTime } from '../utils';

export default function AutoScalingView({
  groups,
  config,
  tenants,
  currentUser,
  onRefresh,
  onNotify,
}) {
  const isAdmin = currentUser?.role === 'admin';
  const [showCreate, setShowCreate] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [cpuInputs, setCpuInputs] = useState({});

  // Create form state
  const [name, setName] = useState('');
  const [tenantId, setTenantId] = useState(
    isAdmin ? tenants.find((t) => t.role === 'tenant')?.id || currentUser.id : currentUser.id
  );
  const [osImage, setOsImage] = useState('python-lab');
  const [vcpu, setVcpu] = useState(2);
  const [ramGb, setRamGb] = useState(4);
  const [maxVms, setMaxVms] = useState(4);
  const [threshold, setThreshold] = useState(75);
  const [creating, setCreating] = useState(false);

  async function handleSimulate(group, overrideCpu) {
    const cpuVal = overrideCpu ?? cpuInputs[group.id] ?? group.simulated_cpu_pct;
    setBusyId(group.id);
    try {
      const res = await apiRequest(`/api/autoscaling/${group.id}/simulate`, {
        method: 'POST',
        body: JSON.stringify({ cpu_pct: Number(cpuVal) }),
      });
      onNotify({
        type: res.scaled ? 'success' : 'info',
        text: res.message,
      });
      setCpuInputs((prev) => ({ ...prev, [group.id]: res.simulated_cpu_pct }));
      await onRefresh();
    } catch (err) {
      onNotify({ type: 'error', text: err.message });
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest('/api/autoscaling', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          tenant_id: isAdmin ? tenantId : currentUser.id,
          os_image: osImage,
          vcpu: Number(vcpu),
          ram_gb: Number(ramGb),
          max_vms: Number(maxVms),
          cpu_threshold_pct: Number(threshold),
        }),
      });
      setName('');
      setShowCreate(false);
      onNotify({ type: 'success', text: 'Auto-scaling group created.' });
      await onRefresh();
    } catch (err) {
      onNotify({ type: 'error', text: err.message });
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(group) {
    if (!window.confirm(`Delete auto-scaling group '${group.name}'? Existing VMs will remain.`)) return;
    try {
      await apiRequest(`/api/autoscaling/${group.id}`, { method: 'DELETE' });
      onNotify({ type: 'success', text: `Deleted group '${group.name}'.` });
      await onRefresh();
    } catch (err) {
      onNotify({ type: 'error', text: err.message });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900">Auto-Scaling Groups</h2>
            <span className="px-2 py-0.5 rounded-full bg-cyan-50 text-cyan-700 ring-1 ring-cyan-200 text-[11px] font-semibold">
              Bonus · Elasticity
            </span>
          </div>
          <p className="text-sm text-slate-500">
            When a group’s average CPU crosses its threshold, a new VM is automatically launched from its template.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New Scaling Group
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-900">Create Auto-Scaling Group</h3>
            <button type="button" onClick={() => setShowCreate(false)} className="p-1 hover:bg-slate-100 rounded-lg cursor-pointer">
              <X className="w-4 h-4 text-slate-400" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Group Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. exam-portal-asg"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            {isAdmin && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tenant</label>
                <select
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Template OS Image</label>
              <select
                value={osImage}
                onChange={(e) => setOsImage(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {(config?.os_images || []).map((img) => (
                  <option key={img.id} value={img.id}>{img.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Template vCPU</label>
              <input type="number" min={1} max={16} value={vcpu} onChange={(e) => setVcpu(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Template RAM (GB)</label>
              <input type="number" min={1} max={32} value={ramGb} onChange={(e) => setRamGb(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Max VMs</label>
              <input type="number" min={1} max={8} value={maxVms} onChange={(e) => setMaxVms(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">CPU Threshold (%)</label>
              <input type="number" min={20} max={99} value={threshold} onChange={(e) => setThreshold(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={creating} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer">
              {creating && <Loader2 className="w-4 h-4 animate-spin" />}
              Create Group
            </button>
          </div>
        </form>
      )}

      {groups.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 py-14 text-center text-slate-400">
          <TrendingUp className="w-8 h-8 mx-auto mb-2 opacity-40" />
          <div className="text-sm">No auto-scaling groups yet. Create one to test elastic scale-out.</div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {groups.map((g) => {
            const sliderVal = cpuInputs[g.id] ?? g.simulated_cpu_pct;
            const aboveThreshold = sliderVal > g.cpu_threshold_pct;
            return (
              <div key={g.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">{g.name}</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {g.tenant_name}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Template: <span className="font-mono">{g.vcpu} vCPU / {g.ram_gb} GB</span> · {getImageName(config?.os_images, g.os_image)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(g)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                    <div className="text-lg font-bold font-mono text-slate-900">
                      {g.running_vms}<span className="text-xs font-normal text-slate-400"> / {g.max_vms}</span>
                    </div>
                    <div className="text-[10px] text-slate-500">Running VMs</div>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                    <div className="text-lg font-bold font-mono text-amber-600">{g.cpu_threshold_pct}%</div>
                    <div className="text-[10px] text-slate-500">Threshold</div>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                    <div className={`text-lg font-bold font-mono ${g.simulated_cpu_pct > g.cpu_threshold_pct ? 'text-rose-600' : 'text-emerald-600'}`}>
                      {g.simulated_cpu_pct}%
                    </div>
                    <div className="text-[10px] text-slate-500">Avg CPU</div>
                  </div>
                </div>

                <div className="space-y-2 rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">Simulate Group Avg CPU Load</span>
                    <span className={`font-mono font-bold ${aboveThreshold ? 'text-rose-600' : 'text-slate-700'}`}>
                      {sliderVal}% {aboveThreshold ? '(above threshold!)' : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    value={sliderVal}
                    onChange={(e) => setCpuInputs((p) => ({ ...p, [g.id]: Number(e.target.value) }))}
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-400">
                      {g.last_scaled_at ? `Last scaled ${relativeTime(g.last_scaled_at)}` : 'Never scaled yet'}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === g.id}
                        onClick={() => handleSimulate(g)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
                      >
                        Evaluate
                      </button>
                      <button
                        type="button"
                        disabled={busyId === g.id}
                        onClick={() => handleSimulate(g, Math.min(98, g.cpu_threshold_pct + 15))}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {busyId === g.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Flame className="w-3.5 h-3.5" />
                        )}
                        Simulate Spike
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
