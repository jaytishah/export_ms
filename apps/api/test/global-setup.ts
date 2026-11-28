import { Pool } from 'pg';

/** Fresh schema + seed for the test database on every run. */
export default async function setup() {
  const url = process.env.SYS_DATABASE_URL!;
  const pool = new Pool({ connectionString: url, max: 1 });
  await pool.query('drop schema if exists core cascade; drop schema if exists mdm cascade; drop schema if exists drizzle cascade;');
  await pool.end();
  const { runMigrations } = await import('../src/db/migrate');
  await runMigrations(url);
  const { ensureBucket } = await import('../src/core/files');
  await ensureBucket();
  const { seedReference, seedTenant, DEMO_TENANT, TENANT_B } = await import('../src/seed/seed');
  await seedReference();
  await seedTenant(DEMO_TENANT);
  await seedTenant(TENANT_B);
  const { closeDb } = await import('../src/db/client');
  await closeDb();
}
