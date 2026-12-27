import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { execSync } from 'child_process';

import { SYSTEM_CONFIG, HEALTH_META } from './config.js';
import { initDb, query, withTransaction, getDbMode } from './db.js';
import { seedIfEmpty, recordUtilizationSnapshots } from './seed.js';
import {
  computeHostStates,
  selectHostForVm,
  planConsolidation,
  computeTenantBillFromEventLog,
} from './engine.js';
import { signToken, requireAuth, requireAdmin } from './auth.js';
import { recommendVmSize } from './ai.js';

const app = express();
const PORT = Number(process.env.PORT || 4000);

// Resolve commit hash once at startup for /health
let resolvedCommit = HEALTH_META.commit;
if (!resolvedCommit || resolvedCommit === 'dev') {
  try {
    resolvedCommit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    resolvedCommit = 'dev';
  }
}

// CORS setup (allows frontend URL from env var or localhost during dev)
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes('*')) {
        return callback(null, true);
      }
      if (allowedOrigins.includes(origin) || origin.startsWith('http://localhost:')) {
        return callback(null, true);
      }
      return callback(new Error(`CORS blocked origin: ${origin}`));
    },
    credentials: true,
  })
);
app.use(express.json());

// Short helper for IDs
const newId = (prefix) => `${prefix}-${crypto.randomBytes(4).toString('hex')}`;

async function getPlacementPolicy(executor = { query }) {
  const { rows } = await executor.query(
    "SELECT value FROM system_settings WHERE key = 'placement_policy'"
  );
  const val = rows[0]?.value;
  return SYSTEM_CONFIG.VALID_PLACEMENT_POLICIES.includes(val)
    ? val
    : SYSTEM_CONFIG.DEFAULT_PLACEMENT_POLICY;
}

/**
 * Helper to create and place a VM inside an active transaction.
 * Reused by POST /api/vms and Auto-Scaling Group scale-out!
 */
async function createVmInTransaction(tx, { name, tenantId, vcpu, ramGb, osImage, actor, asgId = null, reasonPrefix = '' }) {
  // Lock hosts rows inside transaction to prevent concurrent race conditions
  const { rows: hosts } = await tx.query('SELECT * FROM hosts ORDER BY sort_order ASC FOR UPDATE');
  const { rows: vms } = await tx.query("SELECT * FROM vms WHERE state != 'Terminated'");
  const policy = await getPlacementPolicy(tx);
  const hostStates = computeHostStates(hosts, vms);

  let { host, reason } = selectHostForVm(hostStates, vcpu, ramGb, policy);
  // No online host has room: wake a powered-off host that does
  if (!host) {
    host = hostStates.find((h) => h.power_state === 'powered_off' && h.free_vcpu >= vcpu && h.free_ram_gb >= ramGb);
    if (host) await tx.query("UPDATE hosts SET power_state = 'online' WHERE id = $1", [host.id]);
  }
  if (!host) {
    const err = new Error(reason);
    err.status = 409;
    throw err;
  }

  const vmId = newId('vm');
  const nowIso = new Date().toISOString();

  const { rows: inserted } = await tx.query(
    `INSERT INTO vms (id, name, tenant_id, host_id, os_image, vcpu, ram_gb, state, asg_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'Running', $8, $9, $9)
     RETURNING *`,
    [vmId, name, tenantId, host.id, osImage, vcpu, ramGb, asgId, nowIso]
  );

  const placementNote = `${reasonPrefix}Placed on ${host.id} via ${policy} policy`;
  await tx.query(
    `INSERT INTO vm_events (id, vm_id, tenant_id, event_type, to_host_id, actor, reason, created_at)
     VALUES ($1, $2, $3, 'CREATED', $4, $5, $6, $7)`,
    [newId('ev'), vmId, tenantId, host.id, actor, placementNote, nowIso]
  );
  await tx.query(
    `INSERT INTO vm_events (id, vm_id, tenant_id, event_type, to_host_id, actor, reason, created_at)
     VALUES ($1, $2, $3, 'STARTED', $4, $5, $6, $7)`,
    [newId('ev'), vmId, tenantId, host.id, actor, `${reasonPrefix}Booted on ${host.id}`, nowIso]
  );

  await recordUtilizationSnapshots(tx);

  return { vm: inserted[0], host, policy };
}

// ---------------------------------------------------------------------------
// 1. MANDATORY /health ENDPOINT (Evaluators verify live deploy + commit match)
// ---------------------------------------------------------------------------
app.get('/health', async (_req, res) => {
  try {
    await query('SELECT 1');
    return res.json({
      roll_no: HEALTH_META.roll_no,
      problem: HEALTH_META.problem,
      commit: resolvedCommit,
      status: 'ok',
      db: getDbMode(),
    });
  } catch (err) {
    return res.status(503).json({
      roll_no: HEALTH_META.roll_no,
      problem: HEALTH_META.problem,
      commit: resolvedCommit,
      status: 'error',
      error: 'Database unreachable',
    });
  }
});

// ---------------------------------------------------------------------------
// 2. AUTHENTICATION & MULTI-TENANCY
// ---------------------------------------------------------------------------
app.post('/api/auth/login', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const { rows } = await query('SELECT * FROM tenants WHERE LOWER(email) = $1', [email]);
    const tenant = rows[0];
    if (!tenant) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const match = await bcrypt.compare(password, tenant.password_hash);
    if (!match) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signToken(tenant);
    return res.json({
      token,
      user: {
        id: tenant.id,
        name: tenant.name,
        email: tenant.email,
        role: tenant.role,
        department: tenant.department,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/register', async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const department = String(req.body?.department || 'Student Group').trim();

    if (name.length < 2) {
      return res.status(400).json({ error: 'Tenant name must be at least 2 characters.' });
    }
    if (!email.includes('@')) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const { rows: existing } = await query('SELECT id FROM tenants WHERE LOWER(email) = $1', [email]);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const id = newId('tenant');
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await query(
      `INSERT INTO tenants (id, name, email, password_hash, role, department)
       VALUES ($1, $2, $3, $4, 'tenant', $5)
       RETURNING id, name, email, role, department`,
      [id, name, email, hash, department]
    );

    const tenant = rows[0];
    const token = signToken(tenant);
    return res.status(201).json({ token, user: tenant });
  } catch (err) {
    next(err);
  }
});

app.get('/api/auth/me', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await query(
      'SELECT id, name, email, role, department FROM tenants WHERE id = $1',
      [req.user.id]
    );
    if (!rows[0]) {
      return res.status(401).json({ error: 'Account not found.' });
    }
    return res.json({ user: rows[0] });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// 3. SYSTEM PARAMETERS, OS CATALOGUE & PLACEMENT POLICY
// ---------------------------------------------------------------------------
app.get('/api/config', requireAuth, async (_req, res, next) => {
  try {
    const placementPolicy = await getPlacementPolicy();
    return res.json({
      physical_hosts: SYSTEM_CONFIG.PHYSICAL_HOSTS,
      host_physical_cores: SYSTEM_CONFIG.HOST_PHYSICAL_CORES,
      host_ram_gb: SYSTEM_CONFIG.HOST_RAM_GB,
      cpu_overcommit_ratio: SYSTEM_CONFIG.CPU_OVERCOMMIT_RATIO,
      ram_overcommit_ratio: SYSTEM_CONFIG.RAM_OVERCOMMIT_RATIO,
      host_vcpu_capacity: SYSTEM_CONFIG.HOST_VCPU_CAPACITY,
      host_ram_capacity_gb: SYSTEM_CONFIG.HOST_RAM_CAPACITY_GB,
      placement_policy: placementPolicy,
      valid_placement_policies: SYSTEM_CONFIG.VALID_PLACEMENT_POLICIES,
      billing: SYSTEM_CONFIG.BILLING,
      power_model: SYSTEM_CONFIG.POWER_MODEL,
      os_images: SYSTEM_CONFIG.OS_IMAGES,
      db_mode: getDbMode(),
      commit: resolvedCommit,
      roll_no: HEALTH_META.roll_no,
    });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/settings/placement', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const policy = String(req.body?.policy || '').trim().toLowerCase();
    if (!SYSTEM_CONFIG.VALID_PLACEMENT_POLICIES.includes(policy)) {
      return res.status(400).json({
        error: `Invalid placement policy. Allowed values: ${SYSTEM_CONFIG.VALID_PLACEMENT_POLICIES.join(', ')}.`,
      });
    }

    await query(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ('placement_policy', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [policy]
    );

    await query(
      `INSERT INTO vm_events (id, event_type, actor, reason)
       VALUES ($1, 'POLICY_CHANGED', $2, $3)`,
      [newId('ev'), req.user.name, `Placement policy switched to ${policy}`]
    );

    return res.json({ placement_policy: policy });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// 4. HOSTS DASHBOARD, POWER, CONSOLIDATION & HEATMAP
// ---------------------------------------------------------------------------
app.get('/api/hosts', requireAuth, async (req, res, next) => {
  try {
    const { rows: hosts } = await query('SELECT * FROM hosts ORDER BY sort_order ASC');
    const { rows: vms } = await query(
      `SELECT v.*, t.name AS tenant_name
       FROM vms v
       JOIN tenants t ON t.id = v.tenant_id
       WHERE v.state != 'Terminated'
       ORDER BY v.created_at DESC`
    );
    const policy = await getPlacementPolicy();
    let hostStates = computeHostStates(hosts, vms);

    // Tenant isolation: tenants see pool capacity accurately,
    // but cannot inspect other tenants' VM names or details.
    if (req.user.role !== 'admin') {
      hostStates = hostStates.map((h) => ({
        ...h,
        vms: h.vms.filter((v) => v.tenant_id === req.user.id),
        other_tenant_vm_count: h.vms.filter((v) => v.tenant_id !== req.user.id).length,
      }));
    }

    const totalPhysicalCores = hostStates.reduce((s, h) => s + Number(h.physical_cores), 0);
    const totalPhysicalRamGb = hostStates.reduce((s, h) => s + Number(h.ram_gb), 0);
    const onlineHosts = hostStates.filter((h) => h.power_state === 'online');
    const totalVcpuCapacity = onlineHosts.reduce((s, h) => s + Number(h.vcpu_capacity), 0);
    const totalRamCapacityGb = onlineHosts.reduce((s, h) => s + Number(h.ram_capacity_gb), 0);
    const usedVcpu = onlineHosts.reduce((s, h) => s + Number(h.used_vcpu), 0);
    const usedRamGb = onlineHosts.reduce((s, h) => s + Number(h.used_ram_gb), 0);

    return res.json({
      placement_policy: policy,
      summary: {
        total_hosts: hostStates.length,
        online_hosts: onlineHosts.length,
        powered_off_hosts: hostStates.length - onlineHosts.length,
        total_physical_cores: totalPhysicalCores,
        total_physical_ram_gb: totalPhysicalRamGb,
        total_vcpu_capacity: totalVcpuCapacity,
        total_ram_capacity_gb: totalRamCapacityGb,
        used_vcpu: usedVcpu,
        free_vcpu: Math.max(0, totalVcpuCapacity - usedVcpu),
        used_ram_gb: usedRamGb,
        free_ram_gb: Math.max(0, totalRamCapacityGb - usedRamGb),
        running_vms: hostStates.reduce((s, h) => s + h.running_vm_count, 0),
        stopped_vms: hostStates.reduce((s, h) => s + h.stopped_vm_count, 0),
      },
      hosts: hostStates,
    });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/hosts/:id/power', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const hostId = req.params.id;
    const desired = String(req.body?.power_state || '').trim();
    if (!['online', 'powered_off'].includes(desired)) {
      return res.status(400).json({ error: "power_state must be 'online' or 'powered_off'." });
    }

    const result = await withTransaction(async (tx) => {
      const { rows: hostRows } = await tx.query('SELECT * FROM hosts WHERE id = $1 FOR UPDATE', [hostId]);
      if (!hostRows[0]) {
        const e = new Error(`Host ${hostId} not found.`);
        e.status = 404;
        throw e;
      }

      if (desired === 'powered_off') {
        const { rows: running } = await tx.query(
          "SELECT COUNT(*)::int AS cnt FROM vms WHERE host_id = $1 AND state = 'Running'",
          [hostId]
        );
        if (running[0].cnt > 0) {
          const e = new Error(
            `Cannot power off ${hostId}: ${running[0].cnt} running VM(s) are still on this host. Migrate or stop them first.`
          );
          e.status = 409;
          throw e;
        }
      }

      const { rows: updated } = await tx.query(
        'UPDATE hosts SET power_state = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
        [desired, hostId]
      );

      await tx.query(
        `INSERT INTO vm_events (id, event_type, to_host_id, actor, reason)
         VALUES ($1, 'HOST_POWER', $2, $3, $4)`,
        [
          newId('ev'),
          hostId,
          req.user.name,
          `Host ${hostId} set to ${desired}`,
        ]
      );

      await recordUtilizationSnapshots(tx);
      return updated[0];
    });

    return res.json({ host: result });
  } catch (err) {
    next(err);
  }
});

// BONUS: Cluster Consolidation (bin-packing + energy saved)
app.post('/api/hosts/consolidate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const result = await withTransaction(async (tx) => {
      const { rows: hosts } = await tx.query('SELECT * FROM hosts ORDER BY sort_order ASC FOR UPDATE');
      const { rows: vms } = await tx.query("SELECT * FROM vms WHERE state != 'Terminated' FOR UPDATE");

      const plan = planConsolidation(hosts, vms);
      if (!plan.feasible) {
        const e = new Error(plan.reason);
        e.status = 409;
        throw e;
      }

      const nowIso = new Date().toISOString();

      // Execute planned live migrations atomically
      for (const m of plan.migrations) {
        await tx.query(
          'UPDATE vms SET host_id = $1, updated_at = $2 WHERE id = $3',
          [m.to_host_id, nowIso, m.vm_id]
        );
        await tx.query(
          `INSERT INTO vm_events (id, vm_id, tenant_id, event_type, from_host_id, to_host_id, actor, reason, created_at)
           VALUES ($1, $2, $3, 'MIGRATED', $4, $5, $6, $7, $8)`,
          [
            newId('ev'),
            m.vm_id,
            m.tenant_id,
            m.from_host_id,
            m.to_host_id,
            req.user.name,
            'Cluster consolidation (bin-packing)',
            nowIso,
          ]
        );
      }

      // Power on required hosts, power off empty hosts
      for (const id of plan.hosts_online) {
        await tx.query(
          "UPDATE hosts SET power_state = 'online', updated_at = $1 WHERE id = $2",
          [nowIso, id]
        );
      }
      for (const id of plan.hosts_to_power_off) {
        await tx.query(
          "UPDATE hosts SET power_state = 'powered_off', updated_at = $1 WHERE id = $2",
          [nowIso, id]
        );
      }

      await tx.query(
        `INSERT INTO vm_events (id, event_type, actor, reason, metadata, created_at)
         VALUES ($1, 'CONSOLIDATION', $2, $3, $4, $5)`,
        [
          newId('ev'),
          req.user.name,
          `Packed VMs from ${plan.online_before} to ${plan.online_after} online hosts (${plan.migrations.length} migration(s), saved ${plan.energy_saved.watts_saved} W)`,
          JSON.stringify(plan),
          nowIso,
        ]
      );

      await recordUtilizationSnapshots(tx);
      return plan;
    });

    return res.json(result);
  } catch (err) {
    next(err);
  }
});

// BONUS: Host Utilization Heatmap time-series
app.get('/api/hosts/heatmap', requireAuth, async (req, res, next) => {
  try {
    const limit = Math.min(24, Math.max(6, Number(req.query.buckets) || 14));
    const { rows: hosts } = await query('SELECT id, name, power_state, vcpu_capacity, ram_capacity_gb FROM hosts ORDER BY sort_order ASC');

    const series = {};
    for (const h of hosts) {
      const { rows } = await query(
        `SELECT cpu_used, cpu_capacity, ram_used_gb, ram_capacity_gb, cpu_pct, ram_pct, power_state, recorded_at
         FROM utilization_snapshots
         WHERE host_id = $1
         ORDER BY recorded_at DESC
         LIMIT $2`,
        [h.id, limit]
      );
      series[h.id] = rows.reverse().map((r) => ({
        ...r,
        cpu_pct: Number(r.cpu_pct),
        ram_pct: Number(r.ram_pct),
      }));
    }

    return res.json({ hosts, series });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// 5. VIRTUAL MACHINES (LIST, CREATE, DETAIL, LIFECYCLE & LIVE MIGRATION)
// ---------------------------------------------------------------------------
app.get('/api/vms', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const tenantFilter = isAdmin ? req.query.tenant_id : req.user.id;

    let sql = `
      SELECT v.*, t.name AS tenant_name, t.email AS tenant_email, h.name AS host_name, h.power_state AS host_power_state
      FROM vms v
      JOIN tenants t ON t.id = v.tenant_id
      JOIN hosts h ON h.id = v.host_id
    `;
    const params = [];
    if (tenantFilter) {
      params.push(String(tenantFilter));
      sql += ` WHERE v.tenant_id = $1`;
    }
    sql += ' ORDER BY v.created_at DESC';

    const { rows } = await query(sql, params);
    return res.json({ vms: rows });
  } catch (err) {
    next(err);
  }
});

app.get('/api/vms/:id', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT v.*, t.name AS tenant_name, h.name AS host_name
       FROM vms v
       JOIN tenants t ON t.id = v.tenant_id
       JOIN hosts h ON h.id = v.host_id
       WHERE v.id = $1`,
      [req.params.id]
    );
    const vm = rows[0];
    if (!vm) {
      return res.status(404).json({ error: 'VM not found.' });
    }
    if (req.user.role !== 'admin' && vm.tenant_id !== req.user.id) {
      return res.status(403).json({ error: 'Tenant isolation: you can only view your own VMs.' });
    }

    const { rows: events } = await query(
      'SELECT * FROM vm_events WHERE vm_id = $1 ORDER BY created_at DESC',
      [vm.id]
    );
    return res.json({ vm, events });
  } catch (err) {
    next(err);
  }
});

app.post('/api/vms', requireAuth, async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const vcpu = Number(req.body?.vcpu);
    const ramGb = Number(req.body?.ram_gb);
    const osImage = String(req.body?.os_image || '').trim();

    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'VM name must be at least 2 characters.' });
    }
    if (!Number.isInteger(vcpu) || vcpu < 1 || vcpu > SYSTEM_CONFIG.HOST_VCPU_CAPACITY) {
      return res.status(400).json({
        error: `vCPU must be a whole number between 1 and ${SYSTEM_CONFIG.HOST_VCPU_CAPACITY} (single-host virtual limit).`,
      });
    }
    if (!Number.isInteger(ramGb) || ramGb < 1 || ramGb > SYSTEM_CONFIG.HOST_RAM_CAPACITY_GB) {
      return res.status(400).json({
        error: `RAM must be a whole number between 1 and ${SYSTEM_CONFIG.HOST_RAM_CAPACITY_GB} GB (RAM is never overcommitted).`,
      });
    }
    const validImage = SYSTEM_CONFIG.OS_IMAGES.find((img) => img.id === osImage);
    if (!validImage) {
      return res.status(400).json({
        error: `Invalid OS image. Choose one of: ${SYSTEM_CONFIG.OS_IMAGES.map((i) => i.id).join(', ')}.`,
      });
    }

    // Tenant isolation: regular tenants can only provision VMs for themselves
    let tenantId = req.user.id;
    if (req.user.role === 'admin' && req.body?.tenant_id) {
      tenantId = String(req.body.tenant_id);
      const { rows: tCheck } = await query('SELECT id FROM tenants WHERE id = $1', [tenantId]);
      if (!tCheck[0]) {
        return res.status(400).json({ error: `Tenant '${tenantId}' does not exist.` });
      }
    }

    const result = await withTransaction((tx) =>
      createVmInTransaction(tx, {
        name,
        tenantId,
        vcpu,
        ramGb,
        osImage,
        actor: req.user.name,
      })
    );

    return res.status(201).json({
      vm: result.vm,
      placed_on: result.host.id,
      placement_policy: result.policy,
      message: `VM '${result.vm.name}' placed on ${result.host.id} (${result.policy}).`,
    });
  } catch (err) {
    next(err);
  }
});

// Unified lifecycle & live migration endpoint: PATCH /api/vms/:id
// action: 'start' | 'stop' | 'terminate' | 'migrate'
app.patch('/api/vms/:id', requireAuth, async (req, res, next) => {
  try {
    const vmId = req.params.id;
    const action = String(req.body?.action || '').trim().toLowerCase();
    const targetHostId = req.body?.target_host_id ? String(req.body.target_host_id).trim() : null;

    if (!['start', 'stop', 'terminate', 'migrate'].includes(action)) {
      return res.status(400).json({
        error: "Invalid action. Allowed actions: 'start', 'stop', 'terminate', 'migrate'.",
      });
    }

    if (action === 'migrate' && req.user.role !== 'admin') {
      return res.status(403).json({
        error: 'Only admins can perform live VM migration.',
      });
    }

    const result = await withTransaction(async (tx) => {
      const { rows: vmRows } = await tx.query('SELECT * FROM vms WHERE id = $1 FOR UPDATE', [vmId]);
      const vm = vmRows[0];
      if (!vm) {
        const e = new Error('VM not found.');
        e.status = 404;
        throw e;
      }

      // Tenant isolation check
      if (req.user.role !== 'admin' && vm.tenant_id !== req.user.id) {
        const e = new Error('Tenant isolation: you cannot modify another tenant’s VM.');
        e.status = 403;
        throw e;
      }

      const { rows: hosts } = await tx.query('SELECT * FROM hosts ORDER BY sort_order ASC FOR UPDATE');
      const { rows: allVms } = await tx.query("SELECT * FROM vms WHERE state != 'Terminated'");
      const hostStates = computeHostStates(hosts, allVms);
      const currentHost = hostStates.find((h) => h.id === vm.host_id);
      const nowIso = new Date().toISOString();

      // --- STOP ---
      if (action === 'stop') {
        if (vm.state !== 'Running') {
          const e = new Error(`Cannot stop VM '${vm.name}' because it is currently ${vm.state}.`);
          e.status = 409;
          throw e;
        }
        const { rows: updated } = await tx.query(
          "UPDATE vms SET state = 'Stopped', updated_at = $1 WHERE id = $2 RETURNING *",
          [nowIso, vm.id]
        );
        await tx.query(
          `INSERT INTO vm_events (id, vm_id, tenant_id, event_type, from_host_id, actor, reason, created_at)
           VALUES ($1, $2, $3, 'STOPPED', $4, $5, $6, $7)`,
          [
            newId('ev'),
            vm.id,
            vm.tenant_id,
            vm.host_id,
            req.user.name,
            `Stopped (CPU/RAM freed; VM remains assigned to ${vm.host_id})`,
            nowIso,
          ]
        );
        await recordUtilizationSnapshots(tx);
        return {
          vm: updated[0],
          message: `VM '${vm.name}' stopped. CPU & RAM freed; remains pinned to ${vm.host_id}.`,
        };
      }

      // --- TERMINATE ---
      if (action === 'terminate') {
        if (vm.state === 'Terminated') {
          const e = new Error(`VM '${vm.name}' is already Terminated.`);
          e.status = 409;
          throw e;
        }
        const { rows: updated } = await tx.query(
          "UPDATE vms SET state = 'Terminated', updated_at = $1 WHERE id = $2 RETURNING *",
          [nowIso, vm.id]
        );
        await tx.query(
          `INSERT INTO vm_events (id, vm_id, tenant_id, event_type, from_host_id, actor, reason, created_at)
           VALUES ($1, $2, $3, 'TERMINATED', $4, $5, $6, $7)`,
          [
            newId('ev'),
            vm.id,
            vm.tenant_id,
            vm.host_id,
            req.user.name,
            vm.state === 'Running'
              ? 'Terminated while Running (billing period closed)'
              : 'Terminated while Stopped',
            nowIso,
          ]
        );
        await recordUtilizationSnapshots(tx);
        return {
          vm: updated[0],
          message: `VM '${vm.name}' permanently terminated.`,
        };
      }

      // --- START (with auto-migration if pinned host is full or powered off!) ---
      if (action === 'start') {
        if (vm.state !== 'Stopped') {
          const e = new Error(
            vm.state === 'Running'
              ? `VM '${vm.name}' is already Running.`
              : `Cannot restart VM '${vm.name}' because it is Terminated.`
          );
          e.status = 409;
          throw e;
        }

        // Wake the VM's own host if consolidation powered it off
        if (currentHost && currentHost.power_state === 'powered_off') {
          await tx.query("UPDATE hosts SET power_state = 'online' WHERE id = $1", [currentHost.id]);
          currentHost.power_state = 'online';
        }

        const fitsOnCurrent =
          currentHost &&
          currentHost.power_state === 'online' &&
          currentHost.free_vcpu >= Number(vm.vcpu) &&
          currentHost.free_ram_gb >= Number(vm.ram_gb);

        let destinationHostId = vm.host_id;
        let autoMigrated = false;

        if (!fitsOnCurrent) {
          const policy = await getPlacementPolicy(tx);
          let { host: fallbackHost, reason } = selectHostForVm(
            hostStates,
            Number(vm.vcpu),
            Number(vm.ram_gb),
            policy,
            vm.host_id
          );

          if (!fallbackHost) {
            fallbackHost = hostStates.find((h) => h.id !== vm.host_id && h.power_state === 'powered_off' && h.free_vcpu >= Number(vm.vcpu) && h.free_ram_gb >= Number(vm.ram_gb));
            if (fallbackHost) await tx.query("UPDATE hosts SET power_state = 'online' WHERE id = $1", [fallbackHost.id]);
          }

          if (!fallbackHost) {
            const currentIssue =
              currentHost?.power_state === 'powered_off'
                ? `assigned host ${vm.host_id} is powered off`
                : `assigned host ${vm.host_id} lacks room (${currentHost?.free_vcpu ?? 0} free vCPU, ${currentHost?.free_ram_gb ?? 0} GB free RAM)`;
            const e = new Error(`Cannot restart '${vm.name}': ${currentIssue} and ${reason}`);
            e.status = 409;
            throw e;
          }

          destinationHostId = fallbackHost.id;
          autoMigrated = true;

          await tx.query(
            `INSERT INTO vm_events (id, vm_id, tenant_id, event_type, from_host_id, to_host_id, actor, reason, created_at)
             VALUES ($1, $2, $3, 'MIGRATED', $4, $5, $6, $7, $8)`,
            [
              newId('ev'),
              vm.id,
              vm.tenant_id,
              vm.host_id,
              destinationHostId,
              req.user.name,
              `Auto-migrated on restart (${vm.host_id} full/offline → ${destinationHostId} via ${policy})`,
              nowIso,
            ]
          );
        }

        const { rows: updated } = await tx.query(
          "UPDATE vms SET state = 'Running', host_id = $1, updated_at = $2 WHERE id = $3 RETURNING *",
          [destinationHostId, nowIso, vm.id]
        );
        await tx.query(
          `INSERT INTO vm_events (id, vm_id, tenant_id, event_type, to_host_id, actor, reason, created_at)
           VALUES ($1, $2, $3, 'STARTED', $4, $5, $6, $7)`,
          [
            newId('ev'),
            vm.id,
            vm.tenant_id,
            destinationHostId,
            req.user.name,
            autoMigrated
              ? `Restarted after auto-migration to ${destinationHostId}`
              : `Restarted on pinned host ${destinationHostId}`,
            nowIso,
          ]
        );
        await recordUtilizationSnapshots(tx);

        return {
          vm: updated[0],
          auto_migrated: autoMigrated,
          message: autoMigrated
            ? `Host ${vm.host_id} was full/offline — '${vm.name}' auto-migrated to ${destinationHostId} and started.`
            : `VM '${vm.name}' restarted on ${destinationHostId}.`,
        };
      }

      // --- LIVE MIGRATE (Admin only, Running VMs only) ---
      if (action === 'migrate') {
        if (vm.state !== 'Running') {
          const e = new Error(
            `Live migration is only allowed for Running VMs (current state: ${vm.state}).`
          );
          e.status = 409;
          throw e;
        }
        if (!targetHostId) {
          const e = new Error('target_host_id is required for migration.');
          e.status = 400;
          throw e;
        }
        if (targetHostId === vm.host_id) {
          const e = new Error(`VM '${vm.name}' is already running on ${targetHostId}.`);
          e.status = 400;
          throw e;
        }

        const targetHost = hostStates.find((h) => h.id === targetHostId);
        if (!targetHost) {
          const e = new Error(`Target host '${targetHostId}' does not exist.`);
          e.status = 404;
          throw e;
        }
        if (targetHost.power_state !== 'online') {
          const e = new Error(`Cannot migrate to ${targetHostId}: host is powered off.`);
          e.status = 409;
          throw e;
        }
        if (targetHost.free_ram_gb < Number(vm.ram_gb)) {
          const e = new Error(
            `Cannot migrate to ${targetHostId}: only ${targetHost.free_ram_gb} GB free RAM (needs ${vm.ram_gb} GB).`
          );
          e.status = 409;
          throw e;
        }
        if (targetHost.free_vcpu < Number(vm.vcpu)) {
          const e = new Error(
            `Cannot migrate to ${targetHostId}: only ${targetHost.free_vcpu} free vCPU (needs ${vm.vcpu} vCPU).`
          );
          e.status = 409;
          throw e;
        }

        const { rows: updated } = await tx.query(
          'UPDATE vms SET host_id = $1, updated_at = $2 WHERE id = $3 RETURNING *',
          [targetHostId, nowIso, vm.id]
        );
        await tx.query(
          `INSERT INTO vm_events (id, vm_id, tenant_id, event_type, from_host_id, to_host_id, actor, reason, created_at)
           VALUES ($1, $2, $3, 'MIGRATED', $4, $5, $6, $7, $8)`,
          [
            newId('ev'),
            vm.id,
            vm.tenant_id,
            vm.host_id,
            targetHostId,
            req.user.name,
            String(req.body?.reason || `Admin live migration: ${vm.host_id} → ${targetHostId}`),
            nowIso,
          ]
        );
        await recordUtilizationSnapshots(tx);

        return {
          vm: updated[0],
          from_host_id: vm.host_id,
          to_host_id: targetHostId,
          message: `Live migrated '${vm.name}' from ${vm.host_id} to ${targetHostId} with zero downtime.`,
        };
      }
    });

    return res.json(result);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// 6. TENANTS, BILLING (EVENT-LOG ONLY) & AUDIT EVENT LOG
// ---------------------------------------------------------------------------
app.get('/api/tenants', requireAuth, async (req, res, next) => {
  try {
    if (req.user.role === 'admin') {
      const { rows } = await query(
        `SELECT t.id, t.name, t.email, t.role, t.department, t.created_at,
                COUNT(v.id) FILTER (WHERE v.state = 'Running')::int AS running_vms,
                COUNT(v.id) FILTER (WHERE v.state = 'Stopped')::int AS stopped_vms,
                COUNT(v.id) FILTER (WHERE v.state = 'Terminated')::int AS terminated_vms
         FROM tenants t
         LEFT JOIN vms v ON v.tenant_id = t.id
         GROUP BY t.id
         ORDER BY t.role ASC, t.name ASC`
      );
      return res.json({ tenants: rows });
    }

    const { rows } = await query(
      `SELECT t.id, t.name, t.email, t.role, t.department, t.created_at,
              COUNT(v.id) FILTER (WHERE v.state = 'Running')::int AS running_vms,
              COUNT(v.id) FILTER (WHERE v.state = 'Stopped')::int AS stopped_vms,
              COUNT(v.id) FILTER (WHERE v.state = 'Terminated')::int AS terminated_vms
       FROM tenants t
       LEFT JOIN vms v ON v.tenant_id = t.id
       WHERE t.id = $1
       GROUP BY t.id`,
      [req.user.id]
    );
    return res.json({ tenants: rows });
  } catch (err) {
    next(err);
  }
});

app.get('/api/tenants/:id/bill', requireAuth, async (req, res, next) => {
  try {
    const tenantId = req.params.id;
    if (req.user.role !== 'admin' && tenantId !== req.user.id) {
      return res.status(403).json({
        error: 'Tenant isolation: you can only view your own bill.',
      });
    }

    const { rows: tenantRows } = await query(
      'SELECT id, name, email, role, department FROM tenants WHERE id = $1',
      [tenantId]
    );
    if (!tenantRows[0]) {
      return res.status(404).json({ error: `Tenant '${tenantId}' not found.` });
    }

    const { rows: tenantVms } = await query(
      'SELECT * FROM vms WHERE tenant_id = $1 ORDER BY created_at DESC',
      [tenantId]
    );
    const { rows: events } = await query(
      `SELECT * FROM vm_events
       WHERE tenant_id = $1 AND event_type IN ('STARTED', 'STOPPED', 'TERMINATED')
       ORDER BY created_at ASC`,
      [tenantId]
    );

    const bill = computeTenantBillFromEventLog(tenantRows[0], tenantVms, events, new Date());
    return res.json(bill);
  } catch (err) {
    next(err);
  }
});

app.get('/api/events', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const eventType = req.query.type ? String(req.query.type).toUpperCase() : null;
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));

    const where = [];
    const params = [];

    if (!isAdmin) {
      params.push(req.user.id);
      where.push(`e.tenant_id = $${params.length}`);
    }
    if (eventType && eventType !== 'ALL') {
      params.push(eventType);
      where.push(`e.event_type = $${params.length}`);
    }

    params.push(limit);
    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const { rows } = await query(
      `SELECT e.*, v.name AS vm_name, t.name AS tenant_name
       FROM vm_events e
       LEFT JOIN vms v ON v.id = e.vm_id
       LEFT JOIN tenants t ON t.id = e.tenant_id
       ${whereClause}
       ORDER BY e.created_at DESC
       LIMIT $${params.length}`,
      params
    );

    return res.json({ events: rows });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// 7. BONUS: AUTO-SCALING GROUPS (ELASTICITY)
// ---------------------------------------------------------------------------
app.get('/api/autoscaling', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const params = [];
    let where = '';
    if (!isAdmin) {
      params.push(req.user.id);
      where = 'WHERE a.tenant_id = $1';
    }

    const { rows: groups } = await query(
      `SELECT a.*, t.name AS tenant_name,
              COUNT(v.id) FILTER (WHERE v.state = 'Running')::int AS running_vms,
              COUNT(v.id) FILTER (WHERE v.state != 'Terminated')::int AS total_vms
       FROM autoscaling_groups a
       JOIN tenants t ON t.id = a.tenant_id
       LEFT JOIN vms v ON v.asg_id = a.id
       ${where}
       GROUP BY a.id, t.name
       ORDER BY a.created_at DESC`,
      params
    );

    return res.json({ groups });
  } catch (err) {
    next(err);
  }
});

app.post('/api/autoscaling', requireAuth, async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const osImage = String(req.body?.os_image || 'ubuntu-22.04').trim();
    const vcpu = Number(req.body?.vcpu || 2);
    const ramGb = Number(req.body?.ram_gb || 4);
    const minVms = Math.max(1, Number(req.body?.min_vms || 1));
    const maxVms = Math.max(minVms, Math.min(8, Number(req.body?.max_vms || 4)));
    const cpuThresholdPct = Math.max(20, Math.min(99, Number(req.body?.cpu_threshold_pct || 75)));
    const tenantId = req.user.role === 'admin' && req.body?.tenant_id
      ? String(req.body.tenant_id)
      : req.user.id;

    if (!name) return res.status(400).json({ error: 'Auto-scaling group name is required.' });
    if (!Number.isInteger(vcpu) || vcpu < 1 || vcpu > SYSTEM_CONFIG.HOST_VCPU_CAPACITY) {
      return res.status(400).json({ error: `vCPU must be a whole number between 1 and ${SYSTEM_CONFIG.HOST_VCPU_CAPACITY}.` });
    }
    if (!Number.isInteger(ramGb) || ramGb < 1 || ramGb > SYSTEM_CONFIG.HOST_RAM_CAPACITY_GB) {
      return res.status(400).json({ error: `RAM must be a whole number between 1 and ${SYSTEM_CONFIG.HOST_RAM_CAPACITY_GB} GB.` });
    }
    if (!SYSTEM_CONFIG.OS_IMAGES.some((i) => i.id === osImage)) {
      return res.status(400).json({ error: 'Invalid OS image template.' });
    }

    const id = newId('asg');
    const { rows } = await query(
      `INSERT INTO autoscaling_groups
        (id, name, tenant_id, os_image, vcpu, ram_gb, min_vms, max_vms, cpu_threshold_pct, simulated_cpu_pct, enabled)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 45, TRUE)
       RETURNING *`,
      [id, name, tenantId, osImage, vcpu, ramGb, minVms, maxVms, cpuThresholdPct]
    );

    return res.status(201).json({ group: rows[0] });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/autoscaling/:id', requireAuth, async (req, res, next) => {
  try {
    const { rows: existingRows } = await query('SELECT * FROM autoscaling_groups WHERE id = $1', [
      req.params.id,
    ]);
    const existing = existingRows[0];
    if (!existing) return res.status(404).json({ error: 'Auto-scaling group not found.' });
    if (req.user.role !== 'admin' && existing.tenant_id !== req.user.id) {
      return res.status(403).json({ error: 'Tenant isolation: cannot modify another tenant’s ASG.' });
    }

    const threshold = req.body?.cpu_threshold_pct !== undefined
      ? Math.max(20, Math.min(99, Number(req.body.cpu_threshold_pct)))
      : existing.cpu_threshold_pct;
    const maxVms = req.body?.max_vms !== undefined
      ? Math.max(existing.min_vms, Math.min(8, Number(req.body.max_vms)))
      : existing.max_vms;
    const enabled = req.body?.enabled !== undefined ? Boolean(req.body.enabled) : existing.enabled;

    const { rows } = await query(
      `UPDATE autoscaling_groups
       SET cpu_threshold_pct = $1, max_vms = $2, enabled = $3
       WHERE id = $4 RETURNING *`,
      [threshold, maxVms, enabled, existing.id]
    );
    return res.json({ group: rows[0] });
  } catch (err) {
    next(err);
  }
});

app.post('/api/autoscaling/:id/simulate', requireAuth, async (req, res, next) => {
  try {
    const simulatedCpu = Math.max(0, Math.min(100, Math.round(Number(req.body?.cpu_pct ?? 85))));

    const result = await withTransaction(async (tx) => {
      const { rows: gRows } = await tx.query(
        'SELECT * FROM autoscaling_groups WHERE id = $1 FOR UPDATE',
        [req.params.id]
      );
      const group = gRows[0];
      if (!group) {
        const e = new Error('Auto-scaling group not found.');
        e.status = 404;
        throw e;
      }
      if (req.user.role !== 'admin' && group.tenant_id !== req.user.id) {
        const e = new Error('Tenant isolation: cannot simulate load on another tenant’s ASG.');
        e.status = 403;
        throw e;
      }

      const { rows: runningRows } = await tx.query(
        "SELECT COUNT(*)::int AS cnt FROM vms WHERE asg_id = $1 AND state = 'Running'",
        [group.id]
      );
      const runningCount = runningRows[0].cnt;

      await tx.query('UPDATE autoscaling_groups SET simulated_cpu_pct = $1 WHERE id = $2', [
        simulatedCpu,
        group.id,
      ]);

      if (!group.enabled) {
        return {
          scaled: false,
          simulated_cpu_pct: simulatedCpu,
          message: `CPU load updated to ${simulatedCpu}%, but auto-scaling is paused for '${group.name}'.`,
        };
      }

      if (simulatedCpu <= group.cpu_threshold_pct) {
        return {
          scaled: false,
          simulated_cpu_pct: simulatedCpu,
          message: `Average CPU (${simulatedCpu}%) is within threshold (${group.cpu_threshold_pct}%). No scale-out needed.`,
        };
      }

      if (runningCount >= group.max_vms) {
        return {
          scaled: false,
          simulated_cpu_pct: simulatedCpu,
          message: `Average CPU (${simulatedCpu}%) crossed ${group.cpu_threshold_pct}%, but '${group.name}' is already at max VMs (${group.max_vms}).`,
        };
      }

      const vmName = `${group.name}-${runningCount + 1}-${crypto.randomBytes(1).toString('hex')}`;
      const placed = await createVmInTransaction(tx, {
        name: vmName,
        tenantId: group.tenant_id,
        vcpu: Number(group.vcpu),
        ramGb: Number(group.ram_gb),
        osImage: group.os_image,
        actor: 'auto-scaler',
        asgId: group.id,
        reasonPrefix: `[ASG ${group.name}: CPU ${simulatedCpu}% > ${group.cpu_threshold_pct}%] `,
      });

      await tx.query(
        'UPDATE autoscaling_groups SET last_scaled_at = NOW() WHERE id = $1',
        [group.id]
      );
      await tx.query(
        `INSERT INTO vm_events (id, vm_id, tenant_id, event_type, to_host_id, actor, reason)
         VALUES ($1, $2, $3, 'AUTOSCALE', $4, 'auto-scaler', $5)`,
        [
          newId('ev'),
          placed.vm.id,
          group.tenant_id,
          placed.host.id,
          `Scaled out '${group.name}': CPU ${simulatedCpu}% > ${group.cpu_threshold_pct}% threshold. Added ${placed.vm.name} on ${placed.host.id}.`,
        ]
      );

      return {
        scaled: true,
        simulated_cpu_pct: simulatedCpu,
        vm: placed.vm,
        placed_on: placed.host.id,
        message: `Threshold breached (${simulatedCpu}% > ${group.cpu_threshold_pct}%)! Auto-scaled '${placed.vm.name}' onto ${placed.host.id}.`,
      };
    });

    return res.json(result);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/autoscaling/:id', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await query('SELECT * FROM autoscaling_groups WHERE id = $1', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Auto-scaling group not found.' });
    if (req.user.role !== 'admin' && rows[0].tenant_id !== req.user.id) {
      return res.status(403).json({ error: 'Tenant isolation: cannot delete another tenant’s ASG.' });
    }
    await query('DELETE FROM autoscaling_groups WHERE id = $1', [req.params.id]);
    return res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// 8. OPTIONAL AI BONUS: PLAIN-ENGLISH VM SIZING
// ---------------------------------------------------------------------------
app.post('/api/ai/recommend', requireAuth, async (req, res, next) => {
  try {
    const recommendation = await recommendVmSize(req.body?.prompt);
    return res.json(recommendation);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Global error handler
// ---------------------------------------------------------------------------
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) {
    console.error('[server error]', err);
  }
  return res.status(status).json({
    error: err.message || 'Internal server error',
  });
});

// ---------------------------------------------------------------------------
// Boot (works both standalone on Render/local AND serverless on Vercel)
// ---------------------------------------------------------------------------
let initPromise = null;

export async function ensureInitialized() {
  if (!initPromise) {
    initPromise = (async () => {
      await initDb();
      await seedIfEmpty();
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export { app };

async function start() {
  await ensureInitialized();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[NimbusLab API] Listening on http://localhost:${PORT} (db=${getDbMode()}, commit=${resolvedCommit})`);
  });
}

if (!process.env.VERCEL) {
  start().catch((err) => {
    console.error('[NimbusLab API] Failed to start:', err);
    process.exit(1);
  });
}
