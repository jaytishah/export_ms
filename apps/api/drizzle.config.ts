import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  schemaFilter: ['core', 'mdm'],
  dbCredentials: { url: process.env.SYS_DATABASE_URL ?? 'postgres://jahaaz:jahaaz@localhost:5433/jahaaz' },
});
