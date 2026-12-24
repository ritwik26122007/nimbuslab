import React, { useState } from 'react';
import { X, Sparkles, Loader2, Cpu, MemoryStick, AlertCircle, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../api';
import { formatINR } from '../utils';

export default function CreateVmModal({
  open,
  onClose,
  config,
  tenants,
  currentUser,
  onCreated,
}) {
  const isAdmin = currentUser?.role === 'admin';
  const [name, setName] = useState('');
  const [tenantId, setTenantId] = useState(
    isAdmin ? tenants.find((t) => t.role === 'tenant')?.id || currentUser.id : currentUser.id
  );
  const [vcpu, setVcpu] = useState(2);
  const [ramGb, setRamGb] = useState(4);
  const [osImage, setOsImage] = useState(config?.os_images?.[0]?.id || 'ubuntu-22.04');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Optional AI Bonus state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiNote, setAiNote] = useState(null);

  if (!open) return null;

  const hourlyEstimate =
    Number(vcpu) * (config?.billing?.VCPU_PER_HOUR ?? 3) +
    Number(ramGb) * (config?.billing?.RAM_GB_PER_HOUR ?? 0.5);

  async function handleAiRecommend() {
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    setAiNote(null);
    setError('');
    try {
      const rec = await apiRequest('/api/ai/recommend', {
        method: 'POST',
        body: JSON.stringify({ prompt: aiPrompt }),
      });
      setName(rec.name);
      setVcpu(rec.vcpu);
      setRamGb(rec.ram_gb);
      setOsImage(rec.os_image);
      setAiNote(rec);
    } catch (err) {
      setError(err.message);
    } finally {
      setAiLoading(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await apiRequest('/api/vms', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          tenant_id: isAdmin ? tenantId : currentUser.id,
          vcpu: Number(vcpu),
          ram_gb: Number(ramGb),
          os_image: osImage,
        }),
      });
      setName('');
      setAiPrompt('');
      setAiNote(null);
      onCreated(res);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <div>
            <h3 className="text-base font-bold text-slate-900">Launch Virtual Machine</h3>
            <p className="text-xs text-slate-500">
              Active placement policy:{' '}
              <span className="font-mono font-semibold text-blue-700">
                {config?.placement_policy || 'best-fit'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* AI Sizing Assistant (Optional AI Bonus) */}
          <div className="rounded-xl bg-gradient-to-br from-violet-50 via-blue-50 to-sky-50 border border-blue-200/80 p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-800">
              <Sparkles className="w-3.5 h-3.5 text-violet-600" />
              AI Sizing Assistant (Optional Bonus)
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAiRecommend())}
                placeholder='e.g. "a Linux machine for a Python lab of 40 students"'
                className="flex-1 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-violet-400/30"
              />
              <button
                type="button"
                disabled={aiLoading || !aiPrompt.trim()}
                onClick={handleAiRecommend}
                className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:bg-violet-300 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Suggest
              </button>
            </div>
            {aiNote && (
              <div className="flex items-start gap-2 rounded-lg bg-white/80 border border-violet-200 px-3 py-2 text-xs text-slate-700">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div>{aiNote.explanation}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">Via {aiNote.provider}</div>
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="flex items-start gap-2.5 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-800">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-xs uppercase tracking-wide text-rose-700 mb-0.5">
                  Placement Rejected
                </div>
                <div>{error}</div>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">VM Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. py-lab-batch-a"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tenant</label>
                {isAdmin ? (
                  <select
                    value={tenantId}
                    onChange={(e) => setTenantId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  >
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.role})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    disabled
                    value={currentUser?.name || ''}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
                  <span className="flex items-center gap-1">
                    <Cpu className="w-3.5 h-3.5 text-blue-600" /> vCPU
                  </span>
                  <span className="font-mono text-slate-500">max {config?.host_vcpu_capacity ?? 24}</span>
                </label>
                <input
                  type="number"
                  min={1}
                  max={config?.host_vcpu_capacity ?? 24}
                  required
                  value={vcpu}
                  onChange={(e) => setVcpu(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
                <div className="flex gap-1 mt-1.5">
                  {[1, 2, 4, 8, 12].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setVcpu(n)}
                      className={`flex-1 text-[11px] font-mono py-0.5 rounded border cursor-pointer ${
                        Number(vcpu) === n
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
                  <span className="flex items-center gap-1">
                    <MemoryStick className="w-3.5 h-3.5 text-indigo-600" /> RAM (GB)
                  </span>
                  <span className="font-mono text-slate-500">max {config?.host_ram_capacity_gb ?? 32}</span>
                </label>
                <input
                  type="number"
                  min={1}
                  max={config?.host_ram_capacity_gb ?? 32}
                  required
                  value={ramGb}
                  onChange={(e) => setRamGb(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
                <div className="flex gap-1 mt-1.5">
                  {[2, 4, 8, 12, 16].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setRamGb(n)}
                      className={`flex-1 text-[11px] font-mono py-0.5 rounded border cursor-pointer ${
                        Number(ramGb) === n
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-2">
                OS Image Catalogue ({config?.os_images?.length || 0} images)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(config?.os_images || []).map((img) => {
                  const selected = osImage === img.id;
                  return (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setOsImage(img.id)}
                      className={`text-left rounded-xl border p-2.5 transition cursor-pointer ${
                        selected
                          ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/30'
                          : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">{img.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                          {img.tag}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1 line-clamp-1">{img.description}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200 px-4 py-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                  Metered Rate (Running only)
                </div>
                <div className="text-xs text-slate-600">
                  {vcpu} vCPU × ₹{config?.billing?.VCPU_PER_HOUR ?? 3} + {ramGb} GB × ₹{config?.billing?.RAM_GB_PER_HOUR ?? 0.5}
                </div>
              </div>
              <div className="text-right">
                <div className="text-lg font-bold font-mono text-slate-900">
                  {formatINR(hourlyEstimate)}
                  <span className="text-xs font-normal text-slate-500">/hr</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-sm font-semibold text-white flex items-center gap-2 cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Place & Boot VM
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
