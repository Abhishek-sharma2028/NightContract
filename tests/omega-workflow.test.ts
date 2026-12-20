import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { runOmegaWorkflow } from '../src/omega-workflow.ts';
import type { OmegaHandlers } from '../src/omega-workflow.ts';
import { Store } from '../src/store.ts';
import { runShift, stopShift } from '../src/shift.ts';
import type { ShiftOptions } from '../src/shift.ts';
function roleHandlers(handler: OmegaHandlers['Contract Sentinel']): OmegaHandlers {
  return { 'Contract Sentinel': handler, 'Impact Investigator': handler,
    'Repair Engineer': handler, 'Quality Guardian': handler };
}
const input = { repository: 'local/test', baseSha: 'a'.repeat(40), candidateSha: 'b'.repeat(40), before: {}, after: {} };

test('SDK-only smoke: real checkpoints, stable output and terminal propagation (not qualification)', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nightcontract-omega-'));
  try {
    let calls = 0;
    const handlers = roleHandlers(async ({ role }) => {
      calls++;
      return { evidence: [{ kind: 'test', sha: input.candidateSha, detail: role }], outcome: 'NEEDS_HUMAN_REVIEW' as const };
    });
    const events: string[] = [];
    const options = { authorizedWorkflowId: 'authorized-smoke', taskId: 'smoke', input, directory, handlers,
      onEvent: (event: Parameters<NonNullable<Parameters<typeof runOmegaWorkflow>[0]['onEvent']>>[0]) => {
        assert.equal(event.workflowId, 'authorized-smoke');
        assert.ok(event.workflowRunId); assert.ok(event.traceId);
        if (event.kind === 'workflow.checkpointed') { assert.ok(event.checkpoint); events.push(event.checkpoint.id); }
      } };
    const first = await runOmegaWorkflow(options);
    assert.equal(first.run.status, 'succeeded'); assert.equal(first.output?.status, 'NEEDS_HUMAN_REVIEW');
    assert.equal(calls, 1); assert.ok(events.length > 0);
    assert.deepEqual((await runOmegaWorkflow(options)).output, first.output);
    assert.equal(calls, 1);
    await assert.rejects(runOmegaWorkflow({ ...options, taskId: 'different' }), /identity mismatch/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('blocked outcomes stop later handlers; handler failures never yield successful domain output', async () => {
  for (const invalid of [false, true]) {
    const directory = await mkdtemp(join(tmpdir(), 'nightcontract-omega-outcome-'));
    try {
      let calls = 0;
      const handlers = roleHandlers(async ({ role }) => {
        calls++;
        if (invalid) throw new Error('specialist failed');
        return { evidence: [{ kind: 'test', sha: input.candidateSha, detail: role }], outcome: 'BLOCKED' as const };
      });
      const result = await runOmegaWorkflow({ authorizedWorkflowId: 'outcomes', taskId: 'outcomes', input, directory, handlers });
      assert.equal(calls, 1);
      if (invalid) { assert.equal(result.run.status, 'failed'); assert.equal(result.output, undefined); }
      else { assert.equal(result.output?.status, 'BLOCKED'); assert.equal(Object.keys(result.output.stages).length, 1); }
    } finally { await rm(directory, { recursive: true, force: true }); }
  }
});

test('scheduled SDK execution uses approved SHA cursors, rejects concurrent runners and explicitly resumes', { timeout: 15000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nightcontract-shift-'));
  const store = new Store(directory);
  let pending: ReturnType<typeof runShift> | undefined;
  try {
    let approvals = 0, contracts = 0, calls = 0;
    const options: ShiftOptions = {
      store, authorizedWorkflowId: 'scheduled-sdk-test', heartbeatMs: 100,
      policy: {
        repositories: [{ name: 'local/test', branch: 'main', contract: 'contract.json', localRoot: '.', consumerFiles: [], tests: [{ executable: 'node', args: [] }] }],
        durationMs: 10000, pollIntervalMs: 1000, maxAttempts: 2, maxTasksPerPoll: 1,
        execution: { isolationLauncher: { executable: 'node', args: [] }, timeoutMs: 1000, maxOutputBytes: 1024, modelBudget: 1 }
      },
      initialCursors: { 'local/test': input.baseSha },
      github: {
        head: async () => input.candidateSha,
        contract: async (_repository, _path, revision) => { contracts++; return { revision }; }
      },
      approveComparison: async comparison => {
        approvals++;
        assert.equal(comparison.baseSha, input.baseSha); assert.equal(comparison.candidateSha, input.candidateSha);
        return true;
      },
      createHandlers: () => roleHandlers(async ({ role }) => {
        calls++;
        return { evidence: [{ kind: 'deterministic-scheduler-test', sha: input.candidateSha, detail: role }] };
      }),
      onEvent: event => { if (event.kind === 'workflow.finished') stopShift(store, store.runs()[0]!.id); }
    };
    pending = runShift(options);
    await assert.rejects(runShift(options), /Another shift runner/);
    const first = await pending;
    assert.equal(first.reason, 'stopped'); assert.equal(first.taskIds.length, 1);
    assert.equal(approvals, 1); assert.equal(contracts, 2); assert.equal(calls, 4);
    assert.equal(store.cursor('local/test'), input.candidateSha);
    const task = store.get(first.taskIds[0]!)!;
    assert.equal(task.status, 'COMPLETED'); assert.equal(task.evidence.length, 4);
    assert.ok(store.events(first.runId).some(event => event.action === 'workflow.checkpointed' && event.evidence[0]?.kind === 'omega-sdk-event'));
    const resumed = await runShift({ ...options, initialCursors: undefined, resumeRunId: first.runId, signal: AbortSignal.abort() });
    assert.equal(resumed.runId, first.runId); assert.deepEqual(resumed.taskIds, first.taskIds);
    assert.equal(calls, 4); assert.equal(store.tasks().length, 1);
    assert.equal(store.db.prepare('SELECT COUNT(*) AS count FROM nightcontract_shift_lock').get()?.count, 0);
    await assert.rejects(runShift({ ...options, policy: { ...options.policy, execution: null } }), /Live execution policy required/);
  } finally {
    const run = store.runs().find(candidate => !candidate.endedAt);
    if (run) stopShift(store, run.id);
    await pending?.catch(() => {});
    store.close(); await rm(directory, { recursive: true, force: true });
  }
});

test('real process termination resumes same task after substantive completed specialist', { timeout: 45000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nightcontract-omega-kill-'));
  const worker = fileURLToPath(new URL('./omega-worker.ts', import.meta.url));
  const start = (mode: string) => spawn(process.execPath, [worker, directory, mode], { stdio: 'ignore' });
  let child = start('interrupt');
  let exited = once(child, 'exit');
  try {
    const deadline = Date.now() + 20000;
    for (;;) {
      try { await access(join(directory, 'interrupted')); break; } catch { /* bounded wait */ }
      if (child.exitCode !== null || Date.now() > deadline) throw new Error('Worker did not reach interrupted substantive stage');
      await delay(50);
    }
    assert.equal(await readFile(join(directory, 'calls-0'), 'utf8'), 'called\n');
    const checkpoint = JSON.parse(await readFile(join(directory, 'checkpoint.json'), 'utf8'));
    assert.ok(checkpoint.completedNodeIds.includes('specialist-0'));
    child.kill('SIGKILL'); await exited;
    child = start('resume'); exited = once(child, 'exit');
    const timer = setTimeout(() => child.kill('SIGKILL'), 20000);
    try { const [code] = await exited; assert.equal(code, 0); } finally { clearTimeout(timer); }
    const result = JSON.parse(await readFile(join(directory, 'result.json'), 'utf8'));
    assert.equal(result.run.status, 'succeeded'); assert.equal(result.output.taskId, 'same-task');
    assert.equal(result.output.status, 'COMPLETED');
    assert.equal(await readFile(join(directory, 'calls-0'), 'utf8'), 'called\n');
    assert.equal(await readFile(join(directory, 'calls-1'), 'utf8'), 'called\ncalled\n');
    assert.equal(Object.keys(result.output.stages).length, 4);
  } finally {
    if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await exited; }
    await rm(directory, { recursive: true, force: true });
  }
});
