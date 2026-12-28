import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ??= 'postgresql://apex:apex@localhost:5432/apex_test';
process.env.DATABASE_CA_REQUIRED = 'false';
process.env.EVIDENCE_BUCKET ??= 'apex-test-evidence';
process.env.GCP_KMS_KEY_NAME ??= 'projects/demo/locations/us/keyRings/apex/cryptoKeys/evidence';
process.env.DASHBOARD_ORIGIN = 'http://localhost:5173';
process.env.RATE_LIMIT_MAX = '5';
process.env.BEAST_RATE_LIMIT_MAX = '2';
process.env.APEX_ENV = 'dev';

const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
  test('orchestrator server (skipped: no DATABASE_URL)', () => {});
} else {
  const { resetConfigCache } = await import('../dist/config.js');
  const { buildServerParts } = await import('../dist/server.js');

  /** @type {Awaited<ReturnType<typeof buildServerParts>> | null} */
  let built = null;

  test.before(async () => {
    process.env.DATABASE_CA_REQUIRED = 'false';
    process.env.DASHBOARD_ORIGIN = 'http://localhost:5173';
    process.env.RATE_LIMIT_MAX = '5';
    process.env.BEAST_RATE_LIMIT_MAX = '2';
    resetConfigCache();
    built = await buildServerParts();
    await built.app.ready();
  });

  test.after(async () => {
    if (!built) return;
    await built.app.close();
    await built.db.close();
  });

  test('CORS reflects an explicitly allowed dashboard origin with credentials', async () => {
    const res = await built.app.inject({
      method: 'OPTIONS',
      url: '/api/me',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'GET',
      },
    });
    assert.equal(res.statusCode, 204);
    assert.equal(res.headers['access-control-allow-origin'], 'http://localhost:5173');
    assert.equal(res.headers['access-control-allow-credentials'], 'true');
  });

  test('CORS does not reflect a disallowed origin', async () => {
    const res = await built.app.inject({
      method: 'OPTIONS',
      url: '/api/me',
      headers: {
        origin: 'https://evil.example',
        'access-control-request-method': 'GET',
      },
    });
    assert.notEqual(res.headers['access-control-allow-origin'], 'https://evil.example');
    assert.notEqual(res.headers['access-control-allow-origin'], '*');
  });

  test('general rate limit allows RATE_LIMIT_MAX requests then returns 429', async () => {
    const statuses = [];
    for (let i = 0; i < 6; i++) {
      const res = await built.app.inject({ method: 'GET', url: '/health' });
      statuses.push(res.statusCode);
    }
    assert.deepEqual(statuses.slice(0, 5), [200, 200, 200, 200, 200]);
    assert.equal(statuses[5], 429);
  });

  test('Beast routes enforce the stricter BEAST_RATE_LIMIT_MAX bucket', async () => {
    const statuses = [];
    for (let i = 0; i < 3; i++) {
      const res = await built.app.inject({
        method: 'POST',
        url: '/api/beast/activate',
        headers: { 'content-type': 'application/json' },
        payload: {},
      });
      statuses.push(res.statusCode);
    }
    // First two are unauthenticated (401); the third must be rate-limited, not 401.
    assert.deepEqual(statuses.slice(0, 2), [401, 401]);
    assert.equal(statuses[2], 429);
  });
}
