import React, { useState } from 'react';
import { Code2, HeartPulse, Loader2 } from 'lucide-react';
import { apiRequest } from '../api';

const ENDPOINTS = [
  { method: 'GET', path: '/health', auth: 'Public', desc: 'Mandatory health check returning roll_no, problem (1) and git commit SHA.' },
  { method: 'POST', path: '/api/auth/login', auth: 'Public', desc: 'Authenticate admin or tenant and return signed JWT token.' },
  { method: 'POST', path: '/api/auth/register', auth: 'Public', desc: 'Self-service multi-tenant account registration.' },
  { method: 'GET', path: '/api/hosts', auth: 'JWT', desc: 'Physical & virtual capacity, used/free resources, power state and resident VMs.' },
  { method: 'PATCH', path: '/api/settings/placement', auth: 'Admin', desc: "Switch placement policy between 'best-fit' and 'first-fit'." },
  { method: 'POST', path: '/api/hosts/consolidate', auth: 'Admin', desc: 'Bonus: bin-pack VMs onto fewest hosts, power off empty hosts & return energy saved.' },
  { method: 'GET', path: '/api/hosts/heatmap', auth: 'JWT', desc: 'Bonus: persisted CPU & RAM utilization time-series per host.' },
  { method: 'GET', path: '/api/vms', auth: 'JWT', desc: 'List VMs (strictly tenant-isolated; admin sees all).' },
  { method: 'POST', path: '/api/vms', auth: 'JWT', desc: 'Create & place VM by active policy; returns exact rejection reason on 409.' },
  { method: 'PATCH', path: '/api/vms/{id}', auth: 'JWT/Admin', desc: 'VM lifecycle & live migration: action = start | stop | terminate | migrate.' },
  { method: 'GET', path: '/api/tenants/{id}/bill', auth: 'JWT/Admin', desc: 'Bill computed strictly from STARTED → STOPPED/TERMINATED periods in vm_events.' },
  { method: 'GET', path: '/api/events', auth: 'JWT', desc: 'Immutable audit event log (tenant-isolated).' },
  { method: 'POST', path: '/api/autoscaling/{id}/simulate', auth: 'JWT', desc: 'Bonus: inject CPU spike; auto-adds VM from template when threshold is crossed.' },
  { method: 'POST', path: '/api/ai/recommend', auth: 'JWT', desc: 'Optional AI Bonus: plain-English prompt → recommended vCPU, RAM & OS image.' },
];

function methodColor(m) {
  if (m === 'GET') return 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200';
  if (m === 'POST') return 'bg-blue-50 text-blue-700 ring-1 ring-blue-200';
  if (m === 'PATCH') return 'bg-amber-50 text-amber-800 ring-1 ring-amber-200';
  return 'bg-rose-50 text-rose-700 ring-1 ring-rose-200';
}

export default function ApiDocsView({ config }) {
  const [healthRes, setHealthRes] = useState(null);
  const [checking, setChecking] = useState(false);

  async function checkHealth() {
    setChecking(true);
    try {
      const data = await apiRequest('/health');
      setHealthRes({ ok: true, data });
    } catch (err) {
      setHealthRes({ ok: false, error: err.message });
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">REST API &amp; System Health</h2>
          <p className="text-sm text-slate-500">
            Single source of truth parameters: <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">server/config.js</code> · DB mode:{' '}
            <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">{config?.db_mode || 'postgres'}</code>
          </p>
        </div>

        <button
          type="button"
          onClick={checkHealth}
          disabled={checking}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm cursor-pointer"
        >
          {checking ? <Loader2 className="w-4 h-4 animate-spin" /> : <HeartPulse className="w-4 h-4" />}
          Probe GET /health
        </button>
      </div>

      {healthRes && (
        <div className={`rounded-2xl border p-4 ${healthRes.ok ? 'bg-slate-950 border-slate-800 text-emerald-300' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
          <div className="text-[11px] uppercase tracking-wider font-semibold opacity-70 mb-1.5">
            GET /health Response
          </div>
          <pre className="text-xs font-mono overflow-x-auto">
            {JSON.stringify(healthRes.ok ? healthRes.data : { error: healthRes.error }, null, 2)}
          </pre>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 flex items-center gap-2">
          <Code2 className="w-4 h-4 text-blue-600" />
          <h3 className="text-sm font-bold text-slate-900">Documented Endpoints</h3>
        </div>
        <div className="divide-y divide-slate-100">
          {ENDPOINTS.map((ep) => (
            <div key={`${ep.method}-${ep.path}`} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
              <div className="flex items-center gap-2.5 sm:w-80 shrink-0">
                <span className={`w-14 text-center py-0.5 rounded-md text-[10px] font-bold font-mono ${methodColor(ep.method)}`}>
                  {ep.method}
                </span>
                <code className="text-xs font-mono font-semibold text-slate-900">{ep.path}</code>
              </div>
              <div className="text-xs text-slate-600 flex-1">{ep.desc}</div>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600 w-fit">
                {ep.auth}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
