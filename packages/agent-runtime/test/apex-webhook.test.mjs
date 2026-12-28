import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import {
  ApexWebhookEmitter,
  EventBus,
  evidenceHashFor,
  resolveIngestUrl,
  signApexStreamPayload,
} from '../dist/index.js';

test('resolveIngestUrl appends the Apex ingest path and requires HTTPS except localhost', () => {
  assert.equal(
    resolveIngestUrl('https://apex.example'),
    'https://apex.example/api/ingest/apex-stream-event',
  );
  assert.equal(
    resolveIngestUrl('https://apex.example/api/ingest/apex-stream-event'),
    'https://apex.example/api/ingest/apex-stream-event',
  );
  assert.equal(resolveIngestUrl('http://apex.example/api/ingest/apex-stream-event'), null);
  assert.equal(
    resolveIngestUrl('http://127.0.0.1:9876/api/ingest/apex-stream-event'),
    'http://127.0.0.1:9876/api/ingest/apex-stream-event',
  );
});

test('evidenceHashFor prefers an explicit hash and otherwise hashes canonical detail', () => {
  assert.equal(evidenceHashFor({ sha256: 'abc123', score: 9 }), 'abc123');
  const hashed = evidenceHashFor({ b: 2, a: 1 });
  assert.equal(hashed, evidenceHashFor({ a: 1, b: 2 }));
  assert.equal(hashed.length, 64);
});

test('unset webhook URL is a clean no-op', async () => {
  let called = 0;
  const emitter = new ApexWebhookEmitter({
    url: '',
    secret: 'unused',
    fetchImpl: async () => {
      called++;
      return new Response('nope', { status: 500 });
    },
  });
  await emitter.emit({
    sourceEventId: '1',
    eventType: 'anomaly.detected',
    source: 'apex.aria',
    detail: { anomalyId: 'a-1' },
  });
  assert.equal(called, 0);
});

test('webhook delivery failures never throw', async () => {
  const emitter = new ApexWebhookEmitter({
    url: 'https://apex.example/api/ingest/apex-stream-event',
    secret: 'test-secret',
    fetchImpl: async () => {
      throw new Error('apex down');
    },
  });
  await emitter.emit({
    sourceEventId: '9',
    eventType: 'comment.flagged',
    source: 'apex.warden',
    detail: { commentId: 'c-1' },
  });
});

test('signed webhook POST carries source_event_id, event_type, evidence_hash, and idempotency key', async () => {
  const secret = 'stream-to-apex-secret';
  /** @type {{ headers: Record<string, string>, body: any } | null} */
  let received = null;

  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      received = {
        headers: /** @type {Record<string, string>} */ (req.headers),
        body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
        raw: Buffer.concat(chunks).toString('utf8'),
      };
      res.writeHead(202);
      res.end('ok');
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());

  try {
    const emitter = new ApexWebhookEmitter({
      url: `http://127.0.0.1:${port}`,
      secret,
    });
    await emitter.emit({
      sourceEventId: '42',
      eventType: 'anomaly.detected',
      source: 'apex.sentinel',
      detail: { anomalyId: 'a-42', sha256: 'deadbeef' },
    });

    assert.ok(received, 'Apex ingest endpoint should have been called');
    assert.equal(received.body.source_event_id, '42');
    assert.equal(received.body.event_type, 'anomaly.detected');
    assert.equal(received.body.evidence_hash, 'deadbeef');
    assert.equal(received.body.idempotency_key, 'apex-stream:anomaly.detected:42');
    assert.equal(received.headers['idempotency-key'], 'apex-stream:anomaly.detected:42');

    const timestamp = received.headers['x-apex-stream-timestamp'];
    const expected = signApexStreamPayload(secret, timestamp, received.raw);
    assert.equal(received.headers['x-apex-stream-signature'], `sha256=${expected}`);
    const independent = createHmac('sha256', secret).update(`${timestamp}.${received.raw}`).digest('hex');
    assert.equal(expected, independent);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
  test('EventBus Apex forwarding (skipped: no DATABASE_URL)', () => {});
} else {
  const { PgExecutor } = await import('../dist/index.js');
  const db = new PgExecutor(DATABASE_URL, false);

  test.after(async () => {
    await db.close();
  });

  test('EventBus persists anomaly.detected even when the Apex webhook fails', async () => {
    await db.query('TRUNCATE agent_events');
    let attempts = 0;
    const bus = new EventBus(
      db,
      new ApexWebhookEmitter({
        url: 'https://apex.example/api/ingest/apex-stream-event',
        secret: 'test-secret',
        fetchImpl: async () => {
          attempts++;
          throw new Error('apex unavailable');
        },
      }),
    );

    await bus.publish('anomaly.detected', 'aria', { anomalyId: 'a-persist' });

    const rows = await db.query(
      `SELECT event_type, detail FROM agent_events WHERE detail->>'anomalyId' = 'a-persist'`,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].event_type, 'anomaly.detected');
    assert.equal(rows[0].detail.anomalyId, 'a-persist');

    // emit() is fire-and-forget; give the rejected fetch a tick to settle.
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(attempts, 1);
  });
}
