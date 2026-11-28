import { defineConfig } from 'drizzle-kit';
import { config } from './src/config';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  schemaFilter: ['core', 'mdm', 'sales'],
  dbCredentials: { url: config.sysDatabaseUrl },
});
