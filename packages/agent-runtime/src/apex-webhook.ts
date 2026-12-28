import { createHash, createHmac } from 'node:crypto';
import { rootLogger, type Logger } from '@apex/core';

/** Event types forwarded one-way to Apex. Other bus events stay local. */
export const APEX_FORWARD_EVENT_TYPES = new Set(['anomaly.detected', 'comment.flagged']);

export const APEX_INGEST_PATH = '/api/ingest/apex-stream-event';

export interface ApexWebhookEmitInput {
  sourceEventId: string;
  eventType: string;
  source: string;
  detail: Record<string, unknown>;
  occurredAt?: string;
}

export interface ApexStreamEventPayload {
  source_event_id: string;
  event_type: string;
  evidence_hash: string;
  idempotency_key: string;
  occurred_at: string;
  source: string;
  detail: Record<string, unknown>;
}

export interface ApexWebhookEmitterOptions {
  url?: string;
  secret?: string;
  fetchImpl?: typeof fetch;
  log?: Logger;
  timeoutMs?: number;
}

/**
 * One-way, HMAC-SHA256-signed emitter for Apex's ingest route.
 *
 * Unset `APEX_INGEST_WEBHOOK_URL` is a clean no-op. Delivery failures are
 * swallowed so Apex downtime cannot stall APEX-Stream's evidence chain.
 */
export class ApexWebhookEmitter {
  private readonly url: string;
  private readonly secret: string;
  private readonly fetchImpl: typeof fetch;
  private readonly log: Logger;
  private readonly timeoutMs: number;

  constructor(options: ApexWebhookEmitterOptions = {}) {
    this.url = (options.url ?? process.env.APEX_INGEST_WEBHOOK_URL ?? '').trim();
    this.secret = (options.secret ?? process.env.APEX_INGEST_WEBHOOK_SECRET ?? '').trim();
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.log = options.log ?? rootLogger.child({ component: 'apex-webhook' });
    this.timeoutMs = options.timeoutMs ?? 5_000;
  }

  get enabled(): boolean {
    return this.url.length > 0;
  }

  async emit(input: ApexWebhookEmitInput): Promise<void> {
    try {
      if (!this.url) return;
      if (!APEX_FORWARD_EVENT_TYPES.has(input.eventType)) return;
      if (!this.secret) {
        this.log.warn('apex ingest webhook skipped: APEX_INGEST_WEBHOOK_SECRET is unset');
        return;
      }

      const target = resolveIngestUrl(this.url);
      if (!target) {
        this.log.warn('apex ingest webhook skipped: URL must be HTTPS, or HTTP on localhost for tests');
        return;
      }

      const payload = buildPayload(input);
      const body = JSON.stringify(payload);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = signApexStreamPayload(this.secret, timestamp, body);

      const response = await this.fetchImpl(target, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': payload.idempotency_key,
          'x-apex-stream-timestamp': timestamp,
          'x-apex-stream-signature': `sha256=${signature}`,
        },
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!response.ok) {
        this.log.warn('apex ingest webhook rejected', {
          status: response.status,
          eventType: input.eventType,
          sourceEventId: input.sourceEventId,
        });
      }
    } catch (err) {
      this.log.warn('apex ingest webhook failed', {
        error: err,
        eventType: input.eventType,
        sourceEventId: input.sourceEventId,
      });
    }
  }
}

export function buildPayload(input: ApexWebhookEmitInput): ApexStreamEventPayload {
  const sourceEventId = input.sourceEventId;
  return {
    source_event_id: sourceEventId,
    event_type: input.eventType,
    evidence_hash: evidenceHashFor(input.detail),
    idempotency_key: `apex-stream:${input.eventType}:${sourceEventId}`,
    occurred_at: input.occurredAt ?? new Date().toISOString(),
    source: input.source,
    detail: input.detail,
  };
}

export function evidenceHashFor(detail: Record<string, unknown>): string {
  for (const key of ['evidence_hash', 'evidenceHash', 'sha256', 'input_hash', 'inputHash', 'content_hash', 'contentHash']) {
    const value = detail[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return createHash('sha256').update(canonicalJson(detail)).digest('hex');
}

export function signApexStreamPayload(secret: string, timestamp: string, body: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

export function resolveIngestUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  if (parsed.pathname === '/' || parsed.pathname === '') {
    parsed.pathname = APEX_INGEST_PATH;
  }

  const localHttp =
    parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (parsed.protocol !== 'https:' && !localHttp) return null;
  return parsed.toString();
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return Object.fromEntries(entries.map(([k, v]) => [k, sortValue(v)]));
  }
  return value;
}
