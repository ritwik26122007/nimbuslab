import pg from 'pg';
import path from 'path';
import { fileURLToPath } from 'url';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

let pool = null;
let pglite = null;
let dbMode = 'uninitialized';

export function getDbMode() {
  return dbMode;
}

/**
 * Initialize PostgreSQL connection.
 * - Production (Neon / Supabase Postgres): connects via DATABASE_URL with pg.Pool.
 * - Local dev only (when DATABASE_URL is unset and NODE_ENV !== 'production'):
 *   falls back to PGlite (embedded WASM Postgres) so local testing works immediately.
 *   Production strictly refuses to start without DATABASE_URL to guarantee statelessness.
 */
export async function initDb() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

  if (databaseUrl) {
    const needsSsl =
      databaseUrl.includes('neon.tech') ||
      databaseUrl.includes('supabase.co') ||
      databaseUrl.includes('sslmode=require') ||
      isProd;

    pool = new Pool({
      connectionString: databaseUrl,
      ssl: needsSsl && !databaseUrl.includes('localhost') && !databaseUrl.includes('127.0.0.1')
        ? { rejectUnauthorized: false }
        : false,
      max: process.env.VERCEL ? 5 : 15,
      idleTimeoutMillis: process.env.VERCEL ? 15000 : 30000,
      connectionTimeoutMillis: 10000,
    });

    await pool.query('SELECT 1');
    dbMode = 'postgres';
    console.log('[db] Connected to cloud PostgreSQL database.');
  } else {
    if (isProd) {
      throw new Error(
        'DATABASE_URL is required in production. Connect Neon or Supabase Postgres and set DATABASE_URL.'
      );
    }
    const { PGlite } = await import('@electric-sql/pglite');
    const dataDir = path.join(__dirname, '.local-pgdata');
    pglite = new PGlite(dataDir);
    await pglite.waitReady;
    dbMode = 'pglite-dev';
    console.warn(
      '[db] DATABASE_URL not set — using local dev-only PGlite database (.local-pgdata).'
    );
    console.warn(
      '[db] Set DATABASE_URL (Neon/Supabase Postgres) for cloud deployment.'
    );
  }

  await runMigrations();
}

export async function query(text, params = []) {
  if (pool) {
    return pool.query(text, params);
  }
  if (pglite) {
    const res = await pglite.query(text, params);
    return { rows: res.rows || [], rowCount: res.affectedRows ?? res.rows?.length ?? 0 };
  }
  throw new Error('Database is not initialized.');
}

/**
 * Runs a callback inside a PostgreSQL transaction.
 * Used for atomic VM placement, migration, restart and consolidation
 * so concurrent requests cannot over-allocate a host.
 */
export async function withTransaction(fn) {
  if (pool) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn({
        query: (text, params = []) => client.query(text, params),
      });
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  if (pglite) {
    return pglite.transaction(async (tx) => {
      return fn({
        query: async (text, params = []) => {
          const res = await tx.query(text, params);
          return { rows: res.rows || [], rowCount: res.affectedRows ?? res.rows?.length ?? 0 };
        },
      });
    });
  }

  throw new Error('Database is not initialized.');
}

async function runMigrations() {
  await query(`
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'tenant')),
      department TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS hosts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      rack TEXT NOT NULL,
      zone TEXT NOT NULL,
      physical_cores INTEGER NOT NULL,
      ram_gb INTEGER NOT NULL,
      vcpu_capacity INTEGER NOT NULL,
      ram_capacity_gb INTEGER NOT NULL,
      power_state TEXT NOT NULL DEFAULT 'online' CHECK (power_state IN ('online', 'powered_off')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS autoscaling_groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      tenant_id TEXT NOT NULL REFERENCES tenants(id),
      os_image TEXT NOT NULL,
      vcpu INTEGER NOT NULL,
      ram_gb INTEGER NOT NULL,
      min_vms INTEGER NOT NULL DEFAULT 1,
      max_vms INTEGER NOT NULL DEFAULT 4,
      cpu_threshold_pct INTEGER NOT NULL DEFAULT 75,
      simulated_cpu_pct INTEGER NOT NULL DEFAULT 42,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      last_scaled_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS vms (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      tenant_id TEXT NOT NULL REFERENCES tenants(id),
      host_id TEXT NOT NULL REFERENCES hosts(id),
      os_image TEXT NOT NULL,
      vcpu INTEGER NOT NULL CHECK (vcpu >= 1),
      ram_gb INTEGER NOT NULL CHECK (ram_gb >= 1),
      state TEXT NOT NULL CHECK (state IN ('Running', 'Stopped', 'Terminated')),
      asg_id TEXT REFERENCES autoscaling_groups(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS vm_events (
      id TEXT PRIMARY KEY,
      vm_id TEXT REFERENCES vms(id) ON DELETE CASCADE,
      tenant_id TEXT REFERENCES tenants(id),
      event_type TEXT NOT NULL,
      from_host_id TEXT,
      to_host_id TEXT,
      actor TEXT NOT NULL,
      reason TEXT,
      metadata JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS utilization_snapshots (
      id TEXT PRIMARY KEY,
      host_id TEXT NOT NULL REFERENCES hosts(id) ON DELETE CASCADE,
      cpu_used INTEGER NOT NULL,
      cpu_capacity INTEGER NOT NULL,
      ram_used_gb INTEGER NOT NULL,
      ram_capacity_gb INTEGER NOT NULL,
      cpu_pct NUMERIC(5, 2) NOT NULL,
      ram_pct NUMERIC(5, 2) NOT NULL,
      power_state TEXT NOT NULL,
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`CREATE INDEX IF NOT EXISTS idx_vms_tenant_id ON vms(tenant_id);`);
  await query(`CREATE INDEX IF NOT EXISTS idx_vms_host_id ON vms(host_id);`);
  await query(`CREATE INDEX IF NOT EXISTS idx_vm_events_vm_id ON vm_events(vm_id, created_at);`);
  await query(`CREATE INDEX IF NOT EXISTS idx_vm_events_tenant_id ON vm_events(tenant_id, created_at DESC);`);
  await query(`CREATE INDEX IF NOT EXISTS idx_snapshots_host_time ON utilization_snapshots(host_id, recorded_at DESC);`);
}

export async function closeDb() {
  if (pool) {
    await pool.end();
    pool = null;
  }
  if (pglite) {
    await pglite.close();
    pglite = null;
  }
}
