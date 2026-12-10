/**
 * Neon (PostgreSQL serverless) environment & branching resolver.
 *
 * Keeps credentials strictly server-side (process.env only, never exposed to client bundles)
 * and selects the right Neon branch connection string per runtime environment:
 * - test       -> DATABASE_URL_TEST (isolated copy-on-write test branch)
 * - preview    -> DATABASE_URL_PREVIEW || DATABASE_URL (ephemeral preview branch per PR/release)
 * - production -> DATABASE_URL (main production branch with pooled endpoint)
 *
 * Migrations and DDL commands prefer DATABASE_URL_UNPOOLED (direct Neon endpoint) when available.
 */

export type NeonRuntimeEnv = 'production' | 'preview' | 'development' | 'test';

export interface NeonEnvSource {
  NODE_ENV?: string;
  VERCEL_ENV?: string;
  NEON_ENV?: string;
  NEON_BRANCH?: string;
  DATABASE_URL?: string;
  DATABASE_URL_UNPOOLED?: string;
  DATABASE_URL_PREVIEW?: string;
  DATABASE_URL_TEST?: string;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_OAUTH_REDIRECT_URI?: string;
  OAUTH_TOKEN_ENCRYPTION_KEY?: string;
  OAUTH_STATE_SECRET?: string;
  GEMINI_MODEL?: string;
}

export interface NeonConfigSummary {
  configured: boolean;
  environment: NeonRuntimeEnv;
  branchName: string;
  transport: 'neon-http';
  sourceVar: 'DATABASE_URL' | 'DATABASE_URL_PREVIEW' | 'DATABASE_URL_TEST' | 'DATABASE_URL_UNPOOLED' | null;
}

const VALID_POSTGRES_PROTOCOL = /^postgres(?:ql)?:\/\/.+/i;

export function isValidPostgresConnectionUrl(value: string | undefined | null): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || !VALID_POSTGRES_PROTOCOL.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return Boolean(parsed.hostname && parsed.pathname && parsed.pathname !== '/');
  } catch {
    return false;
  }
}

export function detectNeonRuntimeEnv(env: NeonEnvSource = process.env): NeonRuntimeEnv {
  const explicit = (env.NEON_ENV || '').trim().toLowerCase();
  if (explicit === 'test' || explicit === 'preview' || explicit === 'development' || explicit === 'production') {
    return explicit;
  }
  if ((env.NODE_ENV || '').trim().toLowerCase() === 'test') return 'test';
  const vercelEnv = (env.VERCEL_ENV || '').trim().toLowerCase();
  if (vercelEnv === 'preview') return 'preview';
  if (vercelEnv === 'production') return 'production';
  if ((env.NODE_ENV || '').trim().toLowerCase() === 'production') return 'production';
  return 'development';
}

export function resolveNeonBranchName(env: NeonEnvSource = process.env): string {
  const custom = (env.NEON_BRANCH || '').trim();
  if (custom) return custom;
  const runtime = detectNeonRuntimeEnv(env);
  if (runtime === 'test') return 'test';
  if (runtime === 'preview') return 'preview';
  if (runtime === 'development') return 'dev';
  return 'main';
}

export function resolveNeonConnectionUrl(env: NeonEnvSource = process.env): {
  url: string | null;
  sourceVar: NeonConfigSummary['sourceVar'];
} {
  const runtime = detectNeonRuntimeEnv(env);

  if (runtime === 'test') {
    if (isValidPostgresConnectionUrl(env.DATABASE_URL_TEST)) {
      return { url: env.DATABASE_URL_TEST.trim(), sourceVar: 'DATABASE_URL_TEST' };
    }
    return { url: null, sourceVar: null };
  }

  if (runtime === 'preview') {
    if (isValidPostgresConnectionUrl(env.DATABASE_URL_PREVIEW)) {
      return { url: env.DATABASE_URL_PREVIEW.trim(), sourceVar: 'DATABASE_URL_PREVIEW' };
    }
  }

  if (isValidPostgresConnectionUrl(env.DATABASE_URL)) {
    return { url: env.DATABASE_URL.trim(), sourceVar: 'DATABASE_URL' };
  }

  if (isValidPostgresConnectionUrl(env.DATABASE_URL_UNPOOLED)) {
    return { url: env.DATABASE_URL_UNPOOLED.trim(), sourceVar: 'DATABASE_URL_UNPOOLED' };
  }

  return { url: null, sourceVar: null };
}

export function resolveNeonMigrationUrl(env: NeonEnvSource = process.env): string | null {
  const runtime = detectNeonRuntimeEnv(env);
  if (runtime === 'test') {
    return isValidPostgresConnectionUrl(env.DATABASE_URL_TEST) ? env.DATABASE_URL_TEST.trim() : null;
  }
  if (runtime === 'preview' && isValidPostgresConnectionUrl(env.DATABASE_URL_PREVIEW)) {
    return env.DATABASE_URL_PREVIEW.trim();
  }
  if (isValidPostgresConnectionUrl(env.DATABASE_URL_UNPOOLED)) {
    return env.DATABASE_URL_UNPOOLED.trim();
  }
  if (isValidPostgresConnectionUrl(env.DATABASE_URL)) {
    return env.DATABASE_URL.trim();
  }
  return null;
}

/**
 * Returns safe, non-sensitive status metadata (never includes credentials, hostnames, or secrets).
 */
export function getNeonConfigSummary(env: NeonEnvSource = process.env): NeonConfigSummary {
  const environment = detectNeonRuntimeEnv(env);
  const { url, sourceVar } = resolveNeonConnectionUrl(env);
  return {
    configured: Boolean(url),
    environment,
    branchName: resolveNeonBranchName(env),
    transport: 'neon-http',
    sourceVar,
  };
}
