import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PgExecutor, TaskQueue } from '@apex/agent-runtime';
import { Dispatcher } from '../dist/dispatcher.js';

const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
  test('orchestrator dispatch (skipped: no DATABASE_URL)', () => {});
} else {
  const db = new PgExecutor(DATABASE_URL, false);
  const dispatcher = new Dispatcher(db);

  test.after(async () => {
    await db.close();
  });

  test.beforeEach(async () => {
    await db.query('TRUNCATE agent_tasks');
  });

  test('Dispatcher enqueues a collect task that the target agent can claim', async () => {
    const task = await dispatcher.dispatch({
      agent: 'aria',
      kind: 'collect',
      runId: '11111111-1111-4111-8111-111111111111',
      issuedBy: 'orchestrator',
      payload: { sourceId: 'src-dispatch-1', mode: 'single' },
      ttlSeconds: 120,
    });

    assert.equal(task.targetAgent, 'aria');
    assert.equal(task.kind, 'collect');
    assert.equal(task.payload.sourceId, 'src-dispatch-1');
    assert.ok(task.expiresAt);

    const queue = new TaskQueue('aria', db);
    const received = await queue.receive(5, 1);
    assert.equal(received.length, 1);
    assert.equal(received[0].task.taskId, task.taskId);
    assert.equal(received[0].task.runId, task.runId);

    const depth = await dispatcher.fleetDepth();
    assert.equal(depth.aria.inFlight, 1);
    assert.equal(depth.atlas.visible, 0);
  });
}
