import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { config } from '../config';

const root = join(__dirname, '..', '..');

/** Apply schema migrations, then the idempotent RLS/audit/grants script. Runs as the owner role. */
export async function runMigrations(url = config.sysDatabaseUrl) {
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await pool.query('create extension if not exists pg_trgm; create extension if not exists vector;');
    await migrate(drizzle(pool), { migrationsFolder: join(root, 'drizzle') });
    await pool.query(readFileSync(join(root, 'db', 'post-migrate.sql'), 'utf8'));
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  runMigrations()
    .then(() => console.log(JSON.stringify({ level: 'info', msg: 'migrations applied' })))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
