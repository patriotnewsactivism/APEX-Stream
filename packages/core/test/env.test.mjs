import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnvBoolean } from '../dist/index.js';

test('parseEnvBoolean treats "false" as false, unlike Boolean() / z.coerce.boolean()', () => {
  assert.equal(parseEnvBoolean('false', true), false);
  assert.equal(parseEnvBoolean('FALSE', true), false);
  assert.equal(parseEnvBoolean('0', true), false);
  assert.equal(parseEnvBoolean('off', true), false);
  assert.equal(parseEnvBoolean('no', true), false);
});

test('parseEnvBoolean accepts common truthy spellings', () => {
  assert.equal(parseEnvBoolean('true', false), true);
  assert.equal(parseEnvBoolean('TRUE', false), true);
  assert.equal(parseEnvBoolean('1', false), true);
  assert.equal(parseEnvBoolean('yes', false), true);
  assert.equal(parseEnvBoolean('on', false), true);
  assert.equal(parseEnvBoolean(true, false), true);
});

test('parseEnvBoolean uses the default for unset or blank values', () => {
  assert.equal(parseEnvBoolean(undefined, true), true);
  assert.equal(parseEnvBoolean(undefined, false), false);
  assert.equal(parseEnvBoolean('', true), true);
  assert.equal(parseEnvBoolean('   ', false), false);
});

test('parseEnvBoolean rejects unrecognised values', () => {
  assert.throws(() => parseEnvBoolean('maybe', true), /Invalid boolean/);
});
