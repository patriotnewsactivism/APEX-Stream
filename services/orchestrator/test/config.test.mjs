import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, parseDashboardOrigins, resetConfigCache } from '../dist/config.js';

const baseEnv = {
  DATABASE_URL: 'postgresql://apex:apex@localhost:5432/apex_test',
  EVIDENCE_BUCKET: 'apex-test-evidence',
  GCP_KMS_KEY_NAME: 'projects/demo/locations/us/keyRings/apex/cryptoKeys/evidence',
};

test.beforeEach(() => {
  resetConfigCache();
});

test('DATABASE_CA_REQUIRED=false parses as false', () => {
  const config = loadConfig({ ...baseEnv, DATABASE_CA_REQUIRED: 'false' });
  assert.equal(config.DATABASE_CA_REQUIRED, false);
});

test('DATABASE_CA_REQUIRED defaults to true when unset', () => {
  const config = loadConfig({ ...baseEnv });
  assert.equal(config.DATABASE_CA_REQUIRED, true);
});

test('DATABASE_CA_REQUIRED=true parses as true', () => {
  const config = loadConfig({ ...baseEnv, DATABASE_CA_REQUIRED: 'true' });
  assert.equal(config.DATABASE_CA_REQUIRED, true);
});

test('DASHBOARD_ORIGIN=* is treated as no allowed credentialed origins', () => {
  assert.deepEqual(parseDashboardOrigins('*'), []);
  assert.deepEqual(parseDashboardOrigins('https://dash.example, *'), []);
});

test('DASHBOARD_ORIGIN accepts an explicit comma-separated allowlist', () => {
  assert.deepEqual(parseDashboardOrigins('https://dash.example, http://localhost:5173'), [
    'https://dash.example',
    'http://localhost:5173',
  ]);
});

test('credentialed CORS fails closed when DASHBOARD_ORIGIN is * or empty', async () => {
  const { corsOriginOption } = await import('../dist/server.js');
  assert.equal(corsOriginOption({ DASHBOARD_ORIGIN: '*' }), false);
  assert.equal(corsOriginOption({ DASHBOARD_ORIGIN: '' }), false);
  assert.deepEqual(corsOriginOption({ DASHBOARD_ORIGIN: 'http://localhost:5173' }), [
    'http://localhost:5173',
  ]);
});
