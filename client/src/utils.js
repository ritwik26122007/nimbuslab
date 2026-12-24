export function formatDuration(totalSeconds) {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${remSec}s`;
  return `${remSec}s`;
}

export function formatINR(amount) {
  const val = Number(amount) || 0;
  return `₹${val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatTimeShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function relativeTime(iso) {
  if (!iso) return '—';
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

export function stateBadgeClasses(state) {
  switch (state) {
    case 'Running':
      return 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200';
    case 'Stopped':
      return 'bg-amber-50 text-amber-700 ring-1 ring-amber-200';
    case 'Terminated':
      return 'bg-rose-50 text-rose-700 ring-1 ring-rose-200';
    default:
      return 'bg-slate-100 text-slate-600 ring-1 ring-slate-200';
  }
}

export function eventBadgeClasses(type) {
  switch (type) {
    case 'CREATED':
      return 'bg-blue-50 text-blue-700 ring-1 ring-blue-200';
    case 'STARTED':
      return 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200';
    case 'STOPPED':
      return 'bg-amber-50 text-amber-700 ring-1 ring-amber-200';
    case 'TERMINATED':
      return 'bg-rose-50 text-rose-700 ring-1 ring-rose-200';
    case 'MIGRATED':
      return 'bg-violet-50 text-violet-700 ring-1 ring-violet-200';
    case 'AUTOSCALE':
      return 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-200';
    case 'CONSOLIDATION':
      return 'bg-teal-50 text-teal-700 ring-1 ring-teal-200';
    case 'POLICY_CHANGED':
      return 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200';
    default:
      return 'bg-slate-100 text-slate-600 ring-1 ring-slate-200';
  }
}

export function getImageName(osImages, id) {
  return osImages?.find((i) => i.id === id)?.name || id;
}

export function utilizationColor(pct) {
  if (pct >= 85) return 'bg-rose-500';
  if (pct >= 65) return 'bg-amber-500';
  return 'bg-blue-600';
}

export function heatmapCellStyle(pct, powerState) {
  if (powerState === 'powered_off') {
    return 'bg-slate-100 text-slate-400 border border-dashed border-slate-300';
  }
  if (pct <= 0) return 'bg-slate-50 text-slate-400 border border-slate-200';
  if (pct < 20) return 'bg-blue-50 text-blue-700 border border-blue-100';
  if (pct < 40) return 'bg-blue-200 text-blue-900 border border-blue-300';
  if (pct < 60) return 'bg-sky-400 text-white border border-sky-500';
  if (pct < 80) return 'bg-amber-400 text-amber-950 border border-amber-500';
  return 'bg-rose-500 text-white border border-rose-600';
}
