import { SYSTEM_CONFIG } from './config.js';

/**
 * Computes live used & free resources per host.
 * Only 'Running' VMs consume CPU and RAM.
 * 'Stopped' VMs remain pinned to their host (host_id) but free their CPU and RAM.
 */
export function computeHostStates(hosts, vms) {
  const vmByHost = new Map();
  for (const h of hosts) {
    vmByHost.set(h.id, []);
  }
  for (const vm of vms) {
    if (vm.state !== 'Terminated' && vmByHost.has(vm.host_id)) {
      vmByHost.get(vm.host_id).push(vm);
    }
  }

  return [...hosts]
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.id.localeCompare(b.id))
    .map((h) => {
      const hostVms = vmByHost.get(h.id) || [];
      const runningVms = hostVms.filter((v) => v.state === 'Running');
      const stoppedVms = hostVms.filter((v) => v.state === 'Stopped');

      const usedVcpu = runningVms.reduce((sum, v) => sum + Number(v.vcpu), 0);
      const usedRamGb = runningVms.reduce((sum, v) => sum + Number(v.ram_gb), 0);

      const vcpuCapacity = Number(h.vcpu_capacity);
      const ramCapacityGb = Number(h.ram_capacity_gb);
      const freeVcpu = Math.max(0, vcpuCapacity - usedVcpu);
      const freeRamGb = Math.max(0, ramCapacityGb - usedRamGb);

      const cpuPct = vcpuCapacity > 0 ? Number(((usedVcpu / vcpuCapacity) * 100).toFixed(1)) : 0;
      const ramPct = ramCapacityGb > 0 ? Number(((usedRamGb / ramCapacityGb) * 100).toFixed(1)) : 0;

      return {
        ...h,
        used_vcpu: usedVcpu,
        free_vcpu: freeVcpu,
        used_ram_gb: usedRamGb,
        free_ram_gb: freeRamGb,
        cpu_utilization_pct: cpuPct,
        ram_utilization_pct: ramPct,
        running_vm_count: runningVms.length,
        stopped_vm_count: stoppedVms.length,
        vms: hostVms,
      };
    });
}

/**
 * Generates an exact, human-readable rejection reason when no host can place a VM.
 */
export function explainPlacementRejection(hostStates, vcpu, ramGb, excludeHostId = null) {
  const candidates = hostStates.filter((h) => h.id !== excludeHostId);
  const onlineHosts = candidates.filter((h) => h.power_state === 'online');

  if (onlineHosts.length === 0) {
    return 'No online hosts are available in the pool. Power on a host first.';
  }

  const anyFitsCpu = onlineHosts.some((h) => h.free_vcpu >= vcpu);
  const anyFitsRam = onlineHosts.some((h) => h.free_ram_gb >= ramGb);

  if (!anyFitsRam && anyFitsCpu) {
    const maxFreeRam = Math.max(...onlineHosts.map((h) => h.free_ram_gb));
    return `No host has ${ramGb} GB free RAM (largest free RAM on an online host is ${maxFreeRam} GB).`;
  }

  if (!anyFitsCpu && anyFitsRam) {
    const maxFreeCpu = Math.max(...onlineHosts.map((h) => h.free_vcpu));
    return `No host has ${vcpu} free vCPU (largest free vCPU on an online host is ${maxFreeCpu} vCPU).`;
  }

  if (!anyFitsCpu && !anyFitsRam) {
    const maxFreeCpu = Math.max(...onlineHosts.map((h) => h.free_vcpu));
    const maxFreeRam = Math.max(...onlineHosts.map((h) => h.free_ram_gb));
    return `No host has ${vcpu} free vCPU and ${ramGb} GB free RAM (best available: ${maxFreeCpu} vCPU, ${maxFreeRam} GB RAM).`;
  }

  return `No single online host has both ${vcpu} free vCPU and ${ramGb} GB free RAM simultaneously (resources are fragmented across hosts).`;
}

/**
 * Selects a host according to the active placement policy:
 * - 'best-fit': picks the online host with the smallest leftover RAM (tie-break: leftover vCPU, then order).
 * - 'first-fit': picks the first online host in order that satisfies vCPU and RAM.
 */
export function selectHostForVm(hostStates, vcpu, ramGb, policy = 'best-fit', excludeHostId = null) {
  const eligible = hostStates.filter(
    (h) =>
      h.power_state === 'online' &&
      h.id !== excludeHostId &&
      h.free_vcpu >= vcpu &&
      h.free_ram_gb >= ramGb
  );

  if (eligible.length === 0) {
    return {
      host: null,
      reason: explainPlacementRejection(hostStates, vcpu, ramGb, excludeHostId),
    };
  }

  if (policy === 'first-fit') {
    return { host: eligible[0], reason: null };
  }

  // Default: Best-Fit (minimizes wasted space / fragmentation)
  eligible.sort((a, b) => {
    const ramDiff = (a.free_ram_gb - ramGb) - (b.free_ram_gb - ramGb);
    if (ramDiff !== 0) return ramDiff;
    const cpuDiff = (a.free_vcpu - vcpu) - (b.free_vcpu - vcpu);
    if (cpuDiff !== 0) return cpuDiff;
    return (a.sort_order ?? 0) - (b.sort_order ?? 0);
  });

  return { host: eligible[0], reason: null };
}

/**
 * Bonus: Cluster Consolidation using First-Fit Decreasing bin-packing.
 * Packs all Running VMs onto the minimum number of physical hosts,
 * moves any Stopped VMs off hosts being powered down, and calculates energy saved.
 */
export function planConsolidation(hosts, vms) {
  const sortedHosts = [...hosts].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.id.localeCompare(b.id)
  );

  const onlineBefore = sortedHosts.filter((h) => h.power_state === 'online').length;
  const runningVms = vms
    .filter((v) => v.state === 'Running')
    .sort((a, b) => {
      if (b.ram_gb !== a.ram_gb) return b.ram_gb - a.ram_gb;
      if (b.vcpu !== a.vcpu) return b.vcpu - a.vcpu;
      return a.id.localeCompare(b.id);
    });

  // Track simulated free capacity per host during packing
  const bins = sortedHosts.map((h) => ({
    host: h,
    freeVcpu: Number(h.vcpu_capacity),
    freeRamGb: Number(h.ram_capacity_gb),
    assignedRunning: [],
  }));

  const targetHostByVmId = new Map();

  for (const vm of runningVms) {
    const bin = bins.find(
      (b) => b.freeVcpu >= Number(vm.vcpu) && b.freeRamGb >= Number(vm.ram_gb)
    );
    if (!bin) {
      return {
        feasible: false,
        reason: 'Consolidation failed: running workload exceeds total cluster capacity.',
      };
    }
    bin.freeVcpu -= Number(vm.vcpu);
    bin.freeRamGb -= Number(vm.ram_gb);
    bin.assignedRunning.push(vm);
    targetHostByVmId.set(vm.id, bin.host.id);
  }

  const activeBins = bins.filter((b) => b.assignedRunning.length > 0);
  // Keep at least 1 host online so the cluster can still accept new VMs immediately
  const keepOnlineIds = new Set(
    (activeBins.length > 0 ? activeBins : [bins[0]]).map((b) => b.host.id)
  );

  const migrations = [];
  for (const vm of runningVms) {
    const targetHostId = targetHostByVmId.get(vm.id);
    if (vm.host_id !== targetHostId) {
      migrations.push({
        vm_id: vm.id,
        vm_name: vm.name,
        tenant_id: vm.tenant_id,
        from_host_id: vm.host_id,
        to_host_id: targetHostId,
      });
    }
  }

  const hostsToPowerOff = sortedHosts
    .filter((h) => !keepOnlineIds.has(h.id))
    .map((h) => h.id);
  const hostsToKeepOnline = sortedHosts
    .filter((h) => keepOnlineIds.has(h.id))
    .map((h) => h.id);

  // Energy savings estimate from SYSTEM_CONFIG.POWER_MODEL
  const {
    IDLE_WATTS_PER_HOST,
    ACTIVE_WATTS_PER_VCPU,
    ELECTRICITY_RATE_PER_KWH,
    CO2_KG_PER_KWH,
  } = SYSTEM_CONFIG.POWER_MODEL;

  const totalRunningVcpu = runningVms.reduce((s, v) => s + Number(v.vcpu), 0);
  const onlineAfter = hostsToKeepOnline.length;
  const poweredOffDelta = Math.max(0, onlineBefore - onlineAfter);

  const wattsBefore = onlineBefore * IDLE_WATTS_PER_HOST + totalRunningVcpu * ACTIVE_WATTS_PER_VCPU;
  const wattsAfter = onlineAfter * IDLE_WATTS_PER_HOST + totalRunningVcpu * ACTIVE_WATTS_PER_VCPU;
  const wattsSaved = Math.max(0, wattsBefore - wattsAfter);
  const kwhSavedPerMonth = Number(((wattsSaved * 24 * 30) / 1000).toFixed(2));
  const inrSavedPerMonth = Number((kwhSavedPerMonth * ELECTRICITY_RATE_PER_KWH).toFixed(2));
  const co2SavedKgPerMonth = Number((kwhSavedPerMonth * CO2_KG_PER_KWH).toFixed(2));

  return {
    feasible: true,
    migrations,
    hosts_to_power_off: hostsToPowerOff,
    hosts_online: hostsToKeepOnline,
    online_before: onlineBefore,
    online_after: onlineAfter,
    hosts_powered_off_count: poweredOffDelta,
    energy_saved: {
      watts_before: Number(wattsBefore.toFixed(1)),
      watts_after: Number(wattsAfter.toFixed(1)),
      watts_saved: Number(wattsSaved.toFixed(1)),
      kwh_saved_per_month: kwhSavedPerMonth,
      inr_saved_per_month: inrSavedPerMonth,
      co2_saved_kg_per_month: co2SavedKgPerMonth,
      reduction_pct: wattsBefore > 0 ? Number(((wattsSaved / wattsBefore) * 100).toFixed(1)) : 0,
    },
  };
}

/**
 * Computes a tenant's bill strictly from the immutable vm_events log.
 * Walks every STARTED -> STOPPED/TERMINATED interval chronologically.
 * NEVER uses VM creation time (created_at) to calculate charges.
 */
export function computeTenantBillFromEventLog(tenant, tenantVms, vmEvents, now = new Date()) {
  const rates = SYSTEM_CONFIG.BILLING;
  const nowMs = now.getTime();

  // Group events by vm_id sorted chronologically
  const eventsByVm = new Map();
  for (const ev of vmEvents) {
    if (!ev.vm_id) continue;
    if (!eventsByVm.has(ev.vm_id)) eventsByVm.set(ev.vm_id, []);
    eventsByVm.get(ev.vm_id).push(ev);
  }
  for (const list of eventsByVm.values()) {
    list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }

  let totalRunningSeconds = 0;
  let totalVcpuHours = 0;
  let totalRamGbHours = 0;
  let totalVcpuCost = 0;
  let totalRamCost = 0;

  const vmBreakdowns = tenantVms.map((vm) => {
    const events = eventsByVm.get(vm.id) || [];
    const runningPeriods = [];
    let openStart = null;

    for (const ev of events) {
      const ts = new Date(ev.created_at);
      if (Number.isNaN(ts.getTime())) continue;

      if (ev.event_type === 'STARTED') {
        if (!openStart) {
          openStart = ts;
        }
      } else if (ev.event_type === 'STOPPED' || ev.event_type === 'TERMINATED') {
        if (openStart) {
          const durationSec = Math.max(0, (ts.getTime() - openStart.getTime()) / 1000);
          const hours = durationSec / 3600;
          const vcpuCost = hours * Number(vm.vcpu) * rates.VCPU_PER_HOUR;
          const ramCost = hours * Number(vm.ram_gb) * rates.RAM_GB_PER_HOUR;
          runningPeriods.push({
            started_at: openStart.toISOString(),
            stopped_at: ts.toISOString(),
            duration_seconds: Math.round(durationSec),
            duration_hours: Number(hours.toFixed(4)),
            vcpu_cost: Number(vcpuCost.toFixed(4)),
            ram_cost: Number(ramCost.toFixed(4)),
            cost: Number((vcpuCost + ramCost).toFixed(4)),
            active: false,
            closed_by: ev.event_type,
          });
          openStart = null;
        }
      }
    }

    // If a Running period is still open (and VM isn't terminated), bill up to `now`
    if (openStart && vm.state === 'Running') {
      const durationSec = Math.max(0, (nowMs - openStart.getTime()) / 1000);
      const hours = durationSec / 3600;
      const vcpuCost = hours * Number(vm.vcpu) * rates.VCPU_PER_HOUR;
      const ramCost = hours * Number(vm.ram_gb) * rates.RAM_GB_PER_HOUR;
      runningPeriods.push({
        started_at: openStart.toISOString(),
        stopped_at: now.toISOString(),
        duration_seconds: Math.round(durationSec),
        duration_hours: Number(hours.toFixed(4)),
        vcpu_cost: Number(vcpuCost.toFixed(4)),
        ram_cost: Number(ramCost.toFixed(4)),
        cost: Number((vcpuCost + ramCost).toFixed(4)),
        active: true,
        closed_by: null,
      });
    }

    const vmSec = runningPeriods.reduce((s, p) => s + p.duration_seconds, 0);
    const vmHours = vmSec / 3600;
    const vmVcpuHours = vmHours * Number(vm.vcpu);
    const vmRamGbHours = vmHours * Number(vm.ram_gb);
    const vmVcpuCost = vmVcpuHours * rates.VCPU_PER_HOUR;
    const vmRamCost = vmRamGbHours * rates.RAM_GB_PER_HOUR;
    const vmTotalCost = vmVcpuCost + vmRamCost;

    totalRunningSeconds += vmSec;
    totalVcpuHours += vmVcpuHours;
    totalRamGbHours += vmRamGbHours;
    totalVcpuCost += vmVcpuCost;
    totalRamCost += vmRamCost;

    return {
      vm_id: vm.id,
      vm_name: vm.name,
      os_image: vm.os_image,
      state: vm.state,
      host_id: vm.host_id,
      vcpu: Number(vm.vcpu),
      ram_gb: Number(vm.ram_gb),
      created_at: vm.created_at,
      running_periods_count: runningPeriods.length,
      running_periods: runningPeriods,
      total_running_seconds: vmSec,
      total_running_hours: Number(vmHours.toFixed(4)),
      vcpu_hours: Number(vmVcpuHours.toFixed(4)),
      ram_gb_hours: Number(vmRamGbHours.toFixed(4)),
      vcpu_cost: Number(vmVcpuCost.toFixed(2)),
      ram_cost: Number(vmRamCost.toFixed(2)),
      total_cost: Number(vmTotalCost.toFixed(2)),
    };
  });

  // Sort highest cost first for easy reading
  vmBreakdowns.sort((a, b) => b.total_cost - a.total_cost);

  return {
    tenant_id: tenant.id,
    tenant_name: tenant.name,
    billing_method: 'event_log_running_periods',
    billing_note:
      'Calculated strictly by summing every STARTED → STOPPED/TERMINATED Running period in vm_events. Stopped time is never billed.',
    computed_at: now.toISOString(),
    currency: rates.CURRENCY,
    currency_symbol: rates.SYMBOL,
    rates: {
      vcpu_per_hour: rates.VCPU_PER_HOUR,
      ram_gb_per_hour: rates.RAM_GB_PER_HOUR,
    },
    summary: {
      vm_count: tenantVms.length,
      running_vm_count: tenantVms.filter((v) => v.state === 'Running').length,
      total_running_seconds: totalRunningSeconds,
      total_running_hours: Number((totalRunningSeconds / 3600).toFixed(4)),
      total_vcpu_hours: Number(totalVcpuHours.toFixed(4)),
      total_ram_gb_hours: Number(totalRamGbHours.toFixed(4)),
      vcpu_cost: Number(totalVcpuCost.toFixed(2)),
      ram_cost: Number(totalRamCost.toFixed(2)),
      total_cost: Number((totalVcpuCost + totalRamCost).toFixed(2)),
    },
    vms: vmBreakdowns,
  };
}
