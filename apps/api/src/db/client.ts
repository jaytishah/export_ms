import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, types } from 'pg';
import { config } from '../config';
import * as schema from './schema';

// Keep numerics and dates as strings: money never becomes a JS float, dates never shift time zones.
types.setTypeParser(types.builtins.NUMERIC, (v) => v);
types.setTypeParser(types.builtins.DATE, (v) => v);

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

let app: { pool: Pool; db: Db } | undefined;
let sys: { pool: Pool; db: Db } | undefined;

/** App-role database (RLS enforced). */
export function appDb(): Db {
  app ??= (() => {
    const pool = new Pool({ connectionString: config.databaseUrl, max: 20 });
    return { pool, db: drizzle(pool, { schema }) };
  })();
  return app.db;
}

/** Owner database. Bypasses RLS for identity, background job claims, clock sweeps, seed and migrations. */
export function sysDb(): Db {
  sys ??= (() => {
    const pool = new Pool({ connectionString: config.sysDatabaseUrl, max: 5 });
    return { pool, db: drizzle(pool, { schema }) };
  })();
  return sys.db;
}

export async function closeDb() {
  await Promise.all([app?.pool.end(), sys?.pool.end()]);
  app = sys = undefined;
}
