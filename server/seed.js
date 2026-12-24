import bcrypt from 'bcryptjs';
import { query } from './db.js';
import { SYSTEM_CONFIG } from './config.js';
import { computeHostStates } from './engine.js';

/**
 * Helper to record a utilization snapshot across all hosts.
 */
export async function recordUtilizationSnapshots(executor = { query }) {
  const { rows: hosts } = await executor.query('SELECT * FROM hosts ORDER BY sort_order ASC');
  const { rows: vms } = await executor.query("SELECT * FROM vms WHERE state != 'Terminated'");
  const states = computeHostStates(hosts, vms);

  for (const h of states) {
    const id = `snap-${h.id}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    await executor.query(
      `INSERT INTO utilization_snapshots
        (id, host_id, cpu_used, cpu_capacity, ram_used_gb, ram_capacity_gb, cpu_pct, ram_pct, power_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        h.id,
        h.used_vcpu,
        h.vcpu_capacity,
        h.used_ram_gb,
        h.ram_capacity_gb,
        h.cpu_utilization_pct,
        h.ram_utilization_pct,
        h.power_state,
      ]
    );
  }
}

/**
 * Idempotent database seed.
 * Never overwrites existing user VMs, events or policy on restart/redeploy.
 */
export async function seedIfEmpty() {
  // 1. Default placement policy
  await query(
    `INSERT INTO system_settings (key, value)
     VALUES ('placement_policy', $1)
     ON CONFLICT (key) DO NOTHING`,
    [SYSTEM_CONFIG.DEFAULT_PLACEMENT_POLICY]
  );

  // 2. Physical hosts (strictly from SYSTEM_CONFIG)
  const hosts = SYSTEM_CONFIG.INITIAL_HOSTS;
  for (let i = 0; i < hosts.length; i++) {
    const h = hosts[i];
    await query(
      `INSERT INTO hosts
        (id, name, rack, zone, physical_cores, ram_gb, vcpu_capacity, ram_capacity_gb, power_state, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'online', $9)
       ON CONFLICT (id) DO NOTHING`,
      [
        h.id,
        h.name,
        h.rack,
        h.zone,
        h.physical_cores,
        h.ram_gb,
        h.vcpu_capacity,
        h.ram_capacity_gb,
        i,
      ]
    );
  }

  // 3. Seed demo tenants (Admin + 3 lab/project tenants)
  const adminEmail = process.env.ADMIN_EMAIL?.trim() || 'admin@nimbuslab.edu';
  const adminPassword = process.env.ADMIN_PASSWORD?.trim() || 'Admin@123';

  const demoUsers = [
    {
      id: 'tenant-admin',
      name: 'ABES IT Admin',
      email: adminEmail,
      password: adminPassword,
      role: 'admin',
      department: 'Central Computer Centre',
    },
    {
      id: 'tenant-cse',
      name: 'CSE Lab 1',
      email: 'cse-lab@nimbuslab.edu',
      password: 'Tenant@123',
      role: 'tenant',
      department: 'CSE · Section 1',
    },
    {
      id: 'tenant-aiml',
      name: 'AIML Project Group',
      email: 'aiml-group@nimbuslab.edu',
      password: 'Tenant@123',
      role: 'tenant',
      department: 'CSE AIML',
    },
    {
      id: 'tenant-ds',
      name: 'Data Science Club',
      email: 'ds-club@nimbuslab.edu',
      password: 'Tenant@123',
      role: 'tenant',
      department: 'CSE DS',
    },
  ];

  for (const u of demoUsers) {
    const { rows: existing } = await query('SELECT id FROM tenants WHERE id = $1 OR email = $2', [
      u.id,
      u.email,
    ]);
    if (existing.length === 0) {
      const hash = await bcrypt.hash(u.password, 10);
      await query(
        `INSERT INTO tenants (id, name, email, password_hash, role, department)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [u.id, u.name, u.email, hash, u.role, u.department]
      );
    }
  }

  // 4. Only seed sample VMs, events, ASG & heatmap if database has zero VMs yet
  const { rows: vmCountRows } = await query('SELECT COUNT(*)::int AS cnt FROM vms');
  if (vmCountRows[0].cnt > 0) {
    return;
  }

  const now = Date.now();
  const min = 60 * 1000;
  const hr = 60 * min;

  // Seed one Auto-Scaling Group
  await query(
    `INSERT INTO autoscaling_groups
      (id, name, tenant_id, os_image, vcpu, ram_gb, min_vms, max_vms, cpu_threshold_pct, simulated_cpu_pct, enabled)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE)
     ON CONFLICT (id) DO NOTHING`,
    ['asg-py-lab', 'python-lab-pool', 'tenant-cse', 'python-lab', 2, 4, 1, 4, 75, 48]
  );

  // Sample VMs respecting exact page 1 limits (4 hosts, 24 vCPU / 32 GB RAM each)
  const sampleVms = [
    {
      id: 'vm-cse-ubuntu-01',
      name: 'cse-web-lab-01',
      tenant_id: 'tenant-cse',
      host_id: 'host-01',
      os_image: 'ubuntu-22.04',
      vcpu: 4,
      ram_gb: 8,
      state: 'Running',
      asg_id: 'asg-py-lab',
      created_at: new Date(now - 6 * hr),
      events: [
        { type: 'CREATED', at: now - 6 * hr, to: 'host-01', reason: 'Placed via best-fit' },
        { type: 'STARTED', at: now - 6 * hr, to: 'host-01', reason: 'Initial boot' },
        { type: 'STOPPED', at: now - 4 * hr, from: 'host-01', reason: 'Lab break' },
        { type: 'STARTED', at: now - 2.5 * hr, to: 'host-01', reason: 'Afternoon batch started' },
      ],
    },
    {
      id: 'vm-ds-jupyter-01',
      name: 'ds-jupyter-hub',
      tenant_id: 'tenant-ds',
      host_id: 'host-01',
      os_image: 'python-lab',
      vcpu: 6,
      ram_gb: 12,
      state: 'Running',
      asg_id: null,
      created_at: new Date(now - 5 * hr),
      events: [
        { type: 'CREATED', at: now - 5 * hr, to: 'host-01', reason: 'Placed via best-fit' },
        { type: 'STARTED', at: now - 5 * hr, to: 'host-01', reason: 'Initial boot' },
      ],
    },
    {
      id: 'vm-aiml-train-01',
      name: 'aiml-vision-node',
      tenant_id: 'tenant-aiml',
      host_id: 'host-02',
      os_image: 'python-lab',
      vcpu: 8,
      ram_gb: 16,
      state: 'Running',
      asg_id: null,
      created_at: new Date(now - 8 * hr),
      events: [
        { type: 'CREATED', at: now - 8 * hr, to: 'host-02', reason: 'Placed via best-fit' },
        { type: 'STARTED', at: now - 8 * hr, to: 'host-02', reason: 'Initial boot' },
        { type: 'STOPPED', at: now - 6 * hr, from: 'host-02', reason: 'Checkpoint saved' },
        { type: 'STARTED', at: now - 3 * hr, to: 'host-02', reason: 'Resumed training run' },
      ],
    },
    {
      id: 'vm-cse-alpine-ci',
      name: 'cse-ci-runner',
      tenant_id: 'tenant-cse',
      host_id: 'host-02',
      os_image: 'alpine-3.20',
      vcpu: 2,
      ram_gb: 2,
      state: 'Running',
      asg_id: null,
      created_at: new Date(now - 3.5 * hr),
      events: [
        { type: 'CREATED', at: now - 3.5 * hr, to: 'host-02', reason: 'Placed via best-fit' },
        { type: 'STARTED', at: now - 3.5 * hr, to: 'host-02', reason: 'Initial boot' },
      ],
    },
    {
      id: 'vm-aiml-api-01',
      name: 'aiml-inference-api',
      tenant_id: 'tenant-aiml',
      host_id: 'host-03',
      os_image: 'debian-12',
      vcpu: 4,
      ram_gb: 8,
      state: 'Running',
      asg_id: null,
      created_at: new Date(now - 4.5 * hr),
      events: [
        { type: 'CREATED', at: now - 4.5 * hr, to: 'host-04', reason: 'Placed via best-fit' },
        { type: 'STARTED', at: now - 4.5 * hr, to: 'host-04', reason: 'Initial boot' },
        { type: 'MIGRATED', at: now - 2 * hr, from: 'host-04', to: 'host-03', reason: 'Load balancing by admin' },
      ],
    },
    {
      id: 'vm-ds-etl-01',
      name: 'ds-nightly-etl',
      tenant_id: 'tenant-ds',
      host_id: 'host-03',
      os_image: 'debian-12',
      vcpu: 4,
      ram_gb: 8,
      state: 'Stopped',
      asg_id: null,
      created_at: new Date(now - 10 * hr),
      events: [
        { type: 'CREATED', at: now - 10 * hr, to: 'host-03', reason: 'Placed via best-fit' },
        { type: 'STARTED', at: now - 10 * hr, to: 'host-03', reason: 'Initial boot' },
        { type: 'STOPPED', at: now - 8.5 * hr, from: 'host-03', reason: 'ETL job completed (frees CPU/RAM)' },
        { type: 'STARTED', at: now - 4 * hr, to: 'host-03', reason: 'Manual re-run' },
        { type: 'STOPPED', at: now - 3 * hr, from: 'host-03', reason: 'Paused to save tenant bill' },
      ],
    },
    {
      id: 'vm-cse-rocky-net',
      name: 'cse-networking-lab',
      tenant_id: 'tenant-cse',
      host_id: 'host-04',
      os_image: 'rocky-9',
      vcpu: 4,
      ram_gb: 8,
      state: 'Running',
      asg_id: null,
      created_at: new Date(now - 2 * hr),
      events: [
        { type: 'CREATED', at: now - 2 * hr, to: 'host-04', reason: 'Placed via best-fit' },
        { type: 'STARTED', at: now - 2 * hr, to: 'host-04', reason: 'Initial boot' },
      ],
    },
  ];

  for (const vm of sampleVms) {
    await query(
      `INSERT INTO vms (id, name, tenant_id, host_id, os_image, vcpu, ram_gb, state, asg_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)`,
      [
        vm.id,
        vm.name,
        vm.tenant_id,
        vm.host_id,
        vm.os_image,
        vm.vcpu,
        vm.ram_gb,
        vm.state,
        vm.asg_id,
        vm.created_at.toISOString(),
      ]
    );

    for (let idx = 0; idx < vm.events.length; idx++) {
      const ev = vm.events[idx];
      await query(
        `INSERT INTO vm_events (id, vm_id, tenant_id, event_type, from_host_id, to_host_id, actor, reason, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          `ev-${vm.id}-${idx}`,
          vm.id,
          vm.tenant_id,
          ev.type,
          ev.from || null,
          ev.to || null,
          ev.type === 'MIGRATED' ? 'ABES IT Admin' : 'system-seed',
          ev.reason,
          new Date(ev.at).toISOString(),
        ]
      );
    }
  }

  // Seed 12 historical heatmap buckets (10-min intervals over last 2 hours)
  const historySeries = {
    'host-01': [
      [4, 8], [4, 8], [10, 20], [10, 20], [6, 12], [6, 12], [6, 12], [10, 20], [10, 20], [10, 20], [10, 20], [10, 20],
    ],
    'host-02': [
      [8, 16], [8, 16], [8, 16], [0, 0], [2, 2], [2, 2], [10, 18], [10, 18], [10, 18], [10, 18], [10, 18], [10, 18],
    ],
    'host-03': [
      [4, 8], [4, 8], [0, 0], [0, 0], [4, 8], [4, 8], [0, 0], [4, 8], [4, 8], [4, 8], [4, 8], [4, 8],
    ],
    'host-04': [
      [4, 8], [4, 8], [4, 8], [4, 8], [4, 8], [8, 16], [8, 16], [4, 8], [4, 8], [4, 8], [4, 8], [4, 8],
    ],
  };

  for (let t = 0; t < 12; t++) {
    const recordedAt = new Date(now - (12 - t) * 10 * min).toISOString();
    for (const h of hosts) {
      const [cpuUsed, ramUsed] = historySeries[h.id]?.[t] || [0, 0];
      const cpuPct = Number(((cpuUsed / h.vcpu_capacity) * 100).toFixed(1));
      const ramPct = Number(((ramUsed / h.ram_capacity_gb) * 100).toFixed(1));
      await query(
        `INSERT INTO utilization_snapshots
          (id, host_id, cpu_used, cpu_capacity, ram_used_gb, ram_capacity_gb, cpu_pct, ram_pct, power_state, recorded_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'online', $9)`,
        [
          `snap-seed-${h.id}-${t}`,
          h.id,
          cpuUsed,
          h.vcpu_capacity,
          ramUsed,
          h.ram_capacity_gb,
          cpuPct,
          ramPct,
          recordedAt,
        ]
      );
    }
  }
}

// Allow running directly via `npm run seed`
if (process.argv[1]?.endsWith('seed.js')) {
  import('dotenv/config')
    .then(() => import('./db.js'))
    .then(async ({ initDb, closeDb }) => {
      await initDb();
      await seedIfEmpty();
      console.log('[seed] Database seeded successfully.');
      await closeDb();
    })
    .catch((err) => {
      console.error('[seed] Failed:', err);
      process.exit(1);
    });
}
