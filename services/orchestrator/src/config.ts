import { parseEnvBoolean } from '@apex/core';
import { z } from 'zod';

/**
 * Configuration is validated once at boot and then frozen. A container that
 * cannot serve correctly should refuse to start rather than fail later on a
 * request path, where the failure is harder to attribute.
 */

const envBoolean = (defaultValue: boolean) =>
  z.preprocess((value) => {
    try {
      return parseEnvBoolean(value, defaultValue);
    } catch {
      return value;
    }
  }, z.boolean());

const optionalUrl = z.preprocess((value) => {
  if (value === undefined || value === null) return undefined;
  const trimmed = String(value).trim();
  return trimmed === '' ? undefined : trimmed;
}, z.string().url().optional());

const schema = z.object({
  APEX_ENV: z.enum(['dev', 'staging', 'prod']).default('dev'),
  PORT: z.coerce.number().int().default(8080),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  DATABASE_URL: z.string().min(1),
  DATABASE_CA_REQUIRED: envBoolean(true),
  /** Only needed for a Postgres host whose cert doesn't chain to a public CA. */
  DATABASE_CA_BUNDLE_PATH: z.string().optional(),
  DB_NAME: z.string().default('apex'),

  EVIDENCE_BUCKET: z.string().min(1),
  GCP_KMS_KEY_NAME: z.string().min(1),

  /**
   * Comma-separated dashboard origins. Wildcards are rejected: credentialed
   * CORS must name the exact browser origins that may call this API.
   */
  DASHBOARD_ORIGIN: z.string().default(''),

  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  BEAST_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),

  /** Ceiling any single Beast run may request. Operators cannot exceed it. */
  BEAST_MAX_BUDGET_USD: z.coerce.number().default(50),
  BEAST_MAX_DURATION_MINUTES: z.coerce.number().int().default(120),
  BEAST_MAX_CONCURRENT_TASKS: z.coerce.number().int().default(24),

  /** Optional one-way Apex ingest webhook. Unset means the emitter is a no-op. */
  APEX_INGEST_WEBHOOK_URL: optionalUrl,
  APEX_INGEST_WEBHOOK_SECRET: z.preprocess((value) => {
    if (value === undefined || value === null) return undefined;
    const trimmed = String(value).trim();
    return trimmed === '' ? undefined : trimmed;
  }, z.string().min(1).optional()),
});

export type Config = Readonly<z.infer<typeof schema>>;

let cached: Config | null = null;

export function resetConfigCache(): void {
  cached = null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  if (env === process.env && cached) return cached;
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration — refusing to start:\n${detail}`);
  }
  const value = parsed.data;
  if (env === process.env) {
    cached = Object.freeze(value);
    return cached;
  }
  return Object.freeze(value);
}

/** Explicit origins allowed to make credentialed browser calls. Empty/`*` fail closed. */
export function parseDashboardOrigins(dashboardOrigin: string): string[] {
  const origins = dashboardOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (origins.includes('*')) return [];
  return origins;
}
