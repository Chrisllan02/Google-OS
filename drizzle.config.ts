import { defineConfig } from 'drizzle-kit';
import { resolveNeonMigrationUrl } from './db/env.ts';

const migrationUrl = resolveNeonMigrationUrl(process.env);

export default defineConfig({
  schema: './db/schema.ts',
  out: './db/migrations',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: {
    url: migrationUrl || 'postgresql://placeholder:placeholder@localhost:5432/placeholder',
  },
  verbose: true,
  strict: true,
});
