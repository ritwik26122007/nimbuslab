import React, { useCallback, useEffect, useState } from 'react';
import {
  Cloud,
  Server,
  Box,
  TrendingUp,
  Grid3X3,
  Receipt,
  ScrollText,
  Code2,
  LogOut,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Info,
  X,
  Menu,
} from 'lucide-react';
import { apiRequest, getToken, setToken } from './api';
import LoginView from './components/LoginView';
import HostsView from './components/HostsView';
import VmsView from './components/VmsView';
import AutoScalingView from './components/AutoScalingView';
import HeatmapView from './components/HeatmapView';
import BillingView from './components/BillingView';
import EventsView from './components/EventsView';
import ApiDocsView from './components/ApiDocsView';
import CreateVmModal from './components/CreateVmModal';
import MigrateModal from './components/MigrateModal';
import VmHistoryModal from './components/VmHistoryModal';

const NAV_ITEMS = [
  { id: 'hosts', label: 'Host Pool', icon: Server },
  { id: 'vms', label: 'Virtual Machines', icon: Box },
  { id: 'autoscaling', label: 'Auto-Scaling', icon: TrendingUp },
  { id: 'heatmap', label: 'Heatmap', icon: Grid3X3 },
  { id: 'billing', label: 'Billing', icon: Receipt },
  { id: 'events', label: 'Event Log', icon: ScrollText },
  { id: 'api', label: 'API & Health', icon: Code2 },
];

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [activeTab, setActiveTab] = useState('hosts');
  const [mobileMenu, setMobileMenu] = useState(false);

  const [config, setConfig] = useState(null);
  const [hostsData, setHostsData] = useState(null);
  const [vms, setVms] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [events, setEvents] = useState([]);
  const [asGroups, setAsGroups] = useState([]);
  const [heatmap, setHeatmap] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const [createVmOpen, setCreateVmOpen] = useState(false);
  const [migrateVm, setMigrateVm] = useState(null);
  const [historyVm, setHistoryVm] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((t) => {
    setToast(t);
    setTimeout(() => {
      setToast((prev) => (prev === t ? null : prev));
    }, 5500);
  }, []);

  const loadAll = useCallback(async () => {
    setRefreshing(true);
    try {
      const [cfg, hData, vData, tData, eData, aData, hmData] = await Promise.all([
        apiRequest('/api/config'),
        apiRequest('/api/hosts'),
        apiRequest('/api/vms'),
        apiRequest('/api/tenants'),
        apiRequest('/api/events?limit=120'),
        apiRequest('/api/autoscaling'),
        apiRequest('/api/hosts/heatmap?buckets=14'),
      ]);
      setConfig(cfg);
      setHostsData(hData);
      setVms(vData.vms || []);
      setTenants(tData.tenants || []);
      setEvents(eData.events || []);
      setAsGroups(aData.groups || []);
      setHeatmap(hmData);
      setRefreshTick((n) => n + 1);
    } catch (err) {
      if (err.status === 401) {
        setToken(null);
        setUser(null);
      } else {
        showToast({ type: 'error', text: err.message });
      }
    } finally {
      setRefreshing(false);
    }
  }, [showToast]);

  // Check existing session on load
  useEffect(() => {
    const token = getToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    apiRequest('/api/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => {
        setToken(null);
        setUser(null);
      })
      .finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (user) {
      loadAll();
    }
  }, [user, loadAll]);

  function handleLogout() {
    setToken(null);
    setUser(null);
    setActiveTab('hosts');
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FB] text-slate-500 text-sm">
        Loading NimbusLab Console...
      </div>
    );
  }

  if (!user) {
    return <LoginView onAuthenticated={(u) => setUser(u)} />;
  }

  const isAdmin = user.role === 'admin';

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-5 py-5 flex items-center gap-3 border-b border-slate-100">
        <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center shadow-sm shadow-blue-600/20">
          <Cloud className="w-5 h-5 text-white" />
        </div>
        <div>
          <div className="font-bold text-slate-900 leading-tight">NimbusLab</div>
          <div className="text-[11px] text-slate-500">IaaS Console v1.0</div>
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileMenu(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                active
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
              <span>{item.label}</span>
              {item.id === 'vms' && (
                <span className="ml-auto text-[11px] font-mono text-slate-400">
                  {vms.filter((v) => v.state === 'Running').length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Active User Footer */}
      <div className="p-3 border-t border-slate-100 space-y-2">
        <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900 truncate">{user.name}</span>
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded font-semibold uppercase ${
                isAdmin
                  ? 'bg-violet-100 text-violet-700'
                  : 'bg-blue-100 text-blue-700'
              }`}
            >
              {user.role}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 truncate mt-0.5">{user.email}</div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-rose-700 hover:bg-rose-50 transition cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:block w-64 bg-white border-r border-slate-200 shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenu && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="w-64 bg-white h-full shadow-2xl relative z-10">{SidebarContent}</div>
          <div className="flex-1 bg-slate-900/40" onClick={() => setMobileMenu(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="h-14 bg-white/90 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenu(true)}
              className="md:hidden p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="hidden sm:inline font-medium text-slate-700">
                ABES Cloud Centre
              </span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <span className="font-mono text-[11px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                policy: {hostsData?.placement_policy || config?.placement_policy || 'best-fit'}
              </span>
              <span className="hidden lg:inline font-mono text-[11px] px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                commit: {config?.commit || 'dev'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={loadAll}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </header>

        {/* Page Body */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'hosts' && (
            <HostsView
              hostsData={hostsData}
              config={config}
              currentUser={user}
              onOpenCreateVm={() => setCreateVmOpen(true)}
              onOpenMigrate={(vm) => setMigrateVm(vm)}
              onRefresh={loadAll}
              onNotify={showToast}
            />
          )}
          {activeTab === 'vms' && (
            <VmsView
              vms={vms}
              config={config}
              currentUser={user}
              onOpenCreateVm={() => setCreateVmOpen(true)}
              onOpenMigrate={(vm) => setMigrateVm(vm)}
              onOpenHistory={(vm) => setHistoryVm(vm)}
              onRefresh={loadAll}
              onNotify={showToast}
            />
          )}
          {activeTab === 'autoscaling' && (
            <AutoScalingView
              groups={asGroups}
              config={config}
              tenants={tenants}
              currentUser={user}
              onRefresh={loadAll}
              onNotify={showToast}
            />
          )}
          {activeTab === 'heatmap' && <HeatmapView heatmap={heatmap} onRefresh={loadAll} />}
          {activeTab === 'billing' && (
            <BillingView tenants={tenants} currentUser={user} refreshTick={refreshTick} />
          )}
          {activeTab === 'events' && <EventsView events={events} currentUser={user} />}
          {activeTab === 'api' && <ApiDocsView config={config} />}
        </main>
      </div>

      {/* Modals */}
      <CreateVmModal
        open={createVmOpen}
        onClose={() => setCreateVmOpen(false)}
        config={config}
        tenants={tenants}
        currentUser={user}
        onCreated={async (res) => {
          showToast({ type: 'success', text: res.message });
          await loadAll();
        }}
      />

      <MigrateModal
        vm={migrateVm}
        hosts={hostsData?.hosts || []}
        onClose={() => setMigrateVm(null)}
        onMigrated={async (res) => {
          showToast({ type: 'success', text: res.message });
          await loadAll();
        }}
      />

      <VmHistoryModal vm={historyVm} onClose={() => setHistoryVm(null)} />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-[60] max-w-md">
          <div
            className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 shadow-xl text-sm ${
              toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : toast.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-blue-50 border-blue-200 text-blue-900'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            )}
            <span className="flex-1 leading-snug">{toast.text}</span>
            <button type="button" onClick={() => setToast(null)} className="opacity-60 hover:opacity-100 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
