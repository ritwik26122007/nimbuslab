import React, { useState } from 'react';
import { Cloud, Server, ShieldCheck, Activity, ArrowRight, Loader2 } from 'lucide-react';
import { apiRequest, setToken } from '../api';

const DEMO_ACCOUNTS = [
  { label: 'Admin', email: 'admin@nimbuslab.edu', pass: 'Admin@123', role: 'Full cluster control' },
  { label: 'CSE Lab 1', email: 'cse-lab@nimbuslab.edu', pass: 'Tenant@123', role: 'Tenant · isolated' },
  { label: 'AIML Group', email: 'aiml-group@nimbuslab.edu', pass: 'Tenant@123', role: 'Tenant · isolated' },
  { label: 'DS Club', email: 'ds-club@nimbuslab.edu', pass: 'Tenant@123', role: 'Tenant · isolated' },
];

export default function LoginView({ onAuthenticated }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [name, setName] = useState('');
  const [department, setDepartment] = useState('');
  const [email, setEmail] = useState('admin@nimbuslab.edu');
  const [password, setPassword] = useState('Admin@123');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { email, password }
          : { name, department, email, password };
      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setToken(data.token);
      onAuthenticated(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function fillDemo(acc) {
    setMode('login');
    setEmail(acc.email);
    setPassword(acc.pass);
    setError('');
  }

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col lg:flex-row">
      {/* Left Brand Panel */}
      <div className="lg:w-[46%] bg-slate-950 text-white p-8 lg:p-14 flex flex-col justify-between relative overflow-hidden">
        <div className="absolute -top-28 -right-28 w-96 h-96 rounded-full bg-blue-600/20 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-80 h-80 rounded-full bg-cyan-500/15 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center shadow-lg shadow-blue-600/30">
            <Cloud className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-bold text-lg tracking-tight">NimbusLab</div>
            <div className="text-xs text-slate-400">Mini IaaS Control Plane · ABES Cloud Lab</div>
          </div>
        </div>

        <div className="relative z-10 my-12 lg:my-0 space-y-6">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-500/15 border border-blue-400/25 text-blue-300 text-xs font-medium">
            Cloud Hackathon 2026 · Problem 1
          </span>
          <h1 className="text-3xl lg:text-4xl font-bold tracking-tight leading-tight">
            Virtualize, pool, migrate & meter your simulated campus cloud.
          </h1>
          <p className="text-slate-400 text-sm leading-relaxed max-w-md">
            Place virtual machines across 4 physical hosts with 1.5× CPU overcommit, enforce multi-tenant isolation, run live migrations, consolidate power, and compute exact event-log bills.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
              <Server className="w-4 h-4 text-blue-400 mb-2" />
              <div className="text-base font-semibold">4 Hosts</div>
              <div className="text-xs text-slate-400">96 vCPU · 128 GB</div>
            </div>
            <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400 mb-2" />
              <div className="text-base font-semibold">Isolated</div>
              <div className="text-xs text-slate-400">JWT Multi-Tenancy</div>
            </div>
            <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
              <Activity className="w-4 h-4 text-cyan-400 mb-2" />
              <div className="text-base font-semibold">Metered</div>
              <div className="text-xs text-slate-400">₹3/vCPU · ₹0.50/GB</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-slate-500">
          Fundamental Cloud Computing (25VA302) · Simulated VMs & billing, real cloud persistence.
        </div>
      </div>

      {/* Right Auth Form */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-7">
            <div className="flex rounded-xl bg-slate-100 p-1 mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`flex-1 py-2 text-sm font-medium rounded-lg transition ${
                  mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`flex-1 py-2 text-sm font-medium rounded-lg transition ${
                  mode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Create tenant
              </button>
            </div>

            <div className="mb-5">
              <h2 className="text-xl font-bold text-slate-900">
                {mode === 'login' ? 'Welcome back' : 'Register a new tenant'}
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                {mode === 'login'
                  ? 'Access your isolated VMs, bills, or the admin console.'
                  : 'On-demand self-service account with isolated VM space.'}
              </p>
            </div>

            {error && (
              <div className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Tenant / Lab Name</label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g., IoT Robotics Team"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Department / Section</label>
                    <input
                      type="text"
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      placeholder="e.g., CSE 2"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@nimbuslab.edu"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-semibold py-2.5 text-sm transition cursor-pointer shadow-sm"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    {mode === 'login' ? 'Sign in to Console' : 'Create Tenant Account'}
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Demo Accounts Quick Fill */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2.5">
              Quick evaluator logins (click to fill)
            </div>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => fillDemo(acc)}
                  className={`text-left rounded-xl border px-3 py-2 transition cursor-pointer ${
                    email === acc.email && mode === 'login'
                      ? 'border-blue-400 bg-blue-50/70'
                      : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900">{acc.label}</div>
                  <div className="text-[11px] text-slate-500 truncate">{acc.role}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
