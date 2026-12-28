import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SentinelLauncher } from '../dist/sentinel.js';

function silentLog() {
  return { debug() {}, info() {}, warn() {}, error() {}, child() { return this; } };
}

test('concurrent Sentinel launches cannot exceed the cap of 2', async () => {
  let runJobCalls = 0;
  const listed = [];

  const jobs = {
    async runJob() {
      runJobCalls++;
      const name = `executions/${runJobCalls}`;
      // Simulate Cloud Run lag: the new execution is not immediately listable.
      setTimeout(() => listed.push({ name, completionTime: null }), 30);
      await new Promise((resolve) => setTimeout(resolve, 20));
      return [{ metadata: { name } }];
    },
  };

  const executions = {
    async listExecutions() {
      await new Promise((resolve) => setTimeout(resolve, 15));
      return [listed.filter((e) => !e.completionTime)];
    },
    async cancelExecution({ name }) {
      const row = listed.find((e) => e.name === name);
      if (row) row.completionTime = new Date().toISOString();
    },
  };

  const launcher = new SentinelLauncher(
    { jobName: 'projects/demo/locations/us/jobs/sentinel' },
    silentLog(),
    jobs,
    executions,
  );

  const results = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      launcher.launch({
        runId: `run-${i}`,
        sourceId: `00000000-0000-4000-8000-00000000000${i}`,
        watchMinutes: 5,
      }),
    ),
  );

  const launched = results.filter((r) => r.executionName);
  const refused = results.filter((r) => !r.executionName);
  assert.equal(runJobCalls, 2, 'RunJob must not be called more than twice');
  assert.equal(launched.length, 2);
  assert.equal(refused.length, 4);
  assert.equal(await launcher.runningCount() >= 2, true);
});
