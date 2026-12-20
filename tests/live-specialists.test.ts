import { test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IsolatedRunner } from '../src/isolated-runtime.ts';
import { runtimeFixture } from './runtime-fixture.ts';
import assert from 'node:assert/strict';
import { Store } from '../src/store.ts';
import { operatorSchema, comparisonApproved, validateOperatorPolicy } from '../src/operator.ts';
import { policySchema } from '../src/policy.ts';
import { discoverAuthorized } from '../src/discovery.ts';
import { liveSpecialistFactory } from '../src/live-specialists.ts';
import { repairVerification } from '../src/repair-evidence.ts';
import { temporary, input } from './helpers.ts';

// All Git/test/model/service results below are explicit test doubles, never runtime proof.
test('live repair reproduces compatibility failure, commits once, reuses receipts and refuses unauthorized publication', async () => {
  const temp = temporary(), store = new Store(temp.path);
  try {
    const { policy, operator } = runtimeFixture(temp.path), task = store.discover(input), run = store.createRun();
    const repaired = 'e'.repeat(40), heads = new Map<string, string>(); let edits = 0;
    const runner: IsolatedRunner = { run: async (command, cwd, revision, _signal, purpose) => {
      let stdout = '', exitCode = 0;
      if (purpose === 'git') {
        const args = command.args.slice(6);
        if (args[0] === 'worktree' && args[1] === 'add') {
          const path = args[3]!; mkdirSync(join(path, 'src'), { recursive: true });
          writeFileSync(join(path, 'src/consumer.ts'), 'export const fixture = true;\n'); heads.set(path, args[4]!);
        } else if (args[0] === 'worktree') {
          stdout = [...heads.keys()].map(path => `worktree ${path}\0`).join('');
        } else if (args[0] === 'rev-parse') stdout = heads.get(cwd) ?? revision;
        else if (args[0] === 'status') stdout = edits && heads.get(cwd) === input.candidateSha && cwd.endsWith('repair') ? ' M src/consumer.ts\0' : '';
        else if (args[0] === 'ls-tree') stdout = `100644 blob ${'c'.repeat(40)}\tsrc/consumer.ts\n`;
        else if (args.includes('commit')) heads.set(cwd, repaired);
        else if (args[0] === 'show') stdout = [repaired, 'f'.repeat(40), input.candidateSha, 'fixture repair', 'Fixture', 'fixture@localhost', '2026-01-01T00:00:00Z', 'Fixture', 'fixture@localhost', '2026-01-01T00:00:00Z'].join('\0');
        else if (args[0] === 'diff' && !args.includes('--summary')) stdout = 'fixture source diff';
      } else if (revision === input.candidateSha) { exitCode = 1; stdout = 'fixture consumer mismatch'; }
      return { stdout, stderr: '', exitCode, signal: null, timedOut: false, truncated: false, durationMs: 1, revision };
    } };
    const handlers = await liveSpecialistFactory({ policy, operator, runner, sonar: null,
      repair: async () => { edits++; return { status: 'completed', reason: 'review-required', applied: false, reviewRequired: true, attempt: 1 }; },
      github: { source: async () => ({ content: 'fetch("/api/profile")', blobSha: 'c'.repeat(40) }), head: async () => input.candidateSha,
        publishCandidate: async () => { throw new Error('Must not publish'); }, ensureDraft: async () => { throw new Error('Must not publish'); } }
    })({ store, run, task, repository: policy.repositories[0]!, signal: new AbortController().signal });
    const context = { taskId: task.id, workflowId: 'fixture', role: 'Impact Investigator' as const, idempotencyKey: 'fixture', input, previous: {} };
    const impact = await handlers['Impact Investigator'](context);
    assert.equal(impact.outcome, undefined); assert.ok(impact.evidence?.some(item => item.kind === 'consumer-reproduction' && item.passed));
    const repair = await handlers['Repair Engineer']({ ...context, role: 'Repair Engineer' });
    assert.equal(repair.outcome, undefined); assert.ok(store.operation(`live-repair:${task.id}`));
    await handlers['Repair Engineer']({ ...context, role: 'Repair Engineer' }); assert.equal(edits, 1);
    for (let attempt = 0; attempt < 2; attempt++) {
      const quality = await handlers['Quality Guardian']({ ...context, role: 'Quality Guardian' });
      assert.equal(quality.outcome, 'BLOCKED');
      assert.ok(quality.evidence?.some(item => item.detail.includes('external writes are not operator-authorized')));
    }
    assert.equal(repairVerification(store, task.id), null);
  } finally { store.close(); temp.cleanup(); }
});
const policy = policySchema.parse({ repositories: [{ name: input.repository, branch: 'main', contract: 'openapi.json', localRoot: '.', consumerFiles: ['src/consumer.ts'], tests: [{ executable: 'node', args: ['consumer.ts'] }] }], pollIntervalMs: 1000, durationMs: 1000, maxAttempts: 1, maxTasksPerPoll: 1, execution: null });
const configuration = { workflowId: 'integration-only', mode: 'discovery', allowExternalWrites: false, initialCursors: { [input.repository]: input.baseSha }, approvals: [{ repository: input.repository, baseSha: input.baseSha, candidateSha: input.candidateSha }], runtime: null };
test('operator approval binds repository and both immutable revisions; no implicit approvals', () => {
  const operator = operatorSchema.parse(configuration);
  assert.equal(comparisonApproved(operator, input.repository, input.baseSha, input.candidateSha), true);
  assert.equal(comparisonApproved(operator, input.repository, input.candidateSha, input.baseSha), false);
  assert.equal(comparisonApproved(operator, 'other/repository', input.baseSha, input.candidateSha), false);
  assert.throws(() => operatorSchema.parse({ ...configuration, mode: 'repair' }));
  assert.throws(() => operatorSchema.parse({ ...configuration, allowExternalWrites: true }));
  assert.throws(() => validateOperatorPolicy(operator, { ...policy, repositories: [] }));
});
test('real Omega discovery/classification persists blocked source evidence without any test runtime (mocked GitHub only)', async () => {
  const temp = temporary(), store = new Store(temp.path);
  try {
    let reads = 0;
    const github = { head: async () => input.candidateSha, contract: async (_repo: string, _path: string, revision: string) => { reads++; return revision === input.baseSha ? input.before : input.after; },
      source: async () => ({ content: 'const endpoint = "/api/profile";', blobSha: 'c'.repeat(40) }) };
    const result = await discoverAuthorized(store, policy, operatorSchema.parse(configuration), github, new AbortController().signal);
    assert.equal(reads, 2); assert.equal(result.qualification, false); assert.equal(result.taskIds.length, 1);
    const task = store.get(result.taskIds[0]!)!;
    assert.equal(task.status, 'BLOCKED'); assert.ok(task.findings.some(f => f.kind === 'property-removed'));
    assert.ok(task.evidence.some(e => e.kind === 'consumer-reference' && !!e.path));
    assert.ok(store.events(result.runId).some(e => e.agent === 'Omega SDK' && e.action === 'workflow.checkpointed'));
    assert.equal(store.operation(`live-repair:${task.id}:started`), undefined);
    assert.equal(repairVerification(store, task.id), null);
  } finally { store.close(); temp.cleanup(); }
});
test('unapproved remote revision never fetches contracts or invokes specialist execution', async () => {
  const temp = temporary(), store = new Store(temp.path);
  try {
    let contracts = 0;
    const result = await discoverAuthorized(store, policy, operatorSchema.parse({ ...configuration, approvals: [] }), {
      head: async () => input.candidateSha, contract: async () => { contracts++; throw new Error('Must not read'); }, source: async () => { throw new Error('Must not read'); }
    }, new AbortController().signal);
    assert.equal(contracts, 0); assert.deepEqual(result.taskIds, []); assert.equal(store.tasks().length, 0);
  } finally { store.close(); temp.cleanup(); }
});
test('classification and impact require actual breaking changes and literal source references', async () => {
  const temp = temporary(), store = new Store(temp.path);
  try {
    for (const variant of ['compatible', 'breaking-without-reference'] as const) {
      const task = store.discover({ ...input, repository: input.repository, baseSha: variant === 'compatible' ? 'd'.repeat(40) : input.baseSha,
        after: variant === 'compatible' ? input.before : input.after });
      const operator = operatorSchema.parse({ ...configuration, approvals: [{ repository: input.repository, baseSha: task.input.baseSha, candidateSha: task.input.candidateSha }] });
      const handlers = await liveSpecialistFactory({ policy, operator, sonar: null, github: {
        source: async () => ({ content: 'no endpoint reference', blobSha: 'c'.repeat(40) }),
        head: async () => input.candidateSha, publishCandidate: async () => { throw new Error('Must not publish'); }, ensureDraft: async () => { throw new Error('Must not publish'); }
      } })({ store, run: store.createRun(), task, repository: policy.repositories[0]!, signal: new AbortController().signal });
      const context = { taskId: task.id, workflowId: 'fixture', role: 'Contract Sentinel' as const, idempotencyKey: variant, input: task.input, previous: {} };
      const classified = await handlers['Contract Sentinel'](context);
      assert.equal(classified.outcome, variant === 'compatible' ? 'NEEDS_HUMAN_REVIEW' : undefined);
      assert.ok(store.operation(`live-findings:${task.id}`));
      assert.equal((await handlers['Impact Investigator']({ ...context, role: 'Impact Investigator' })).outcome, 'NEEDS_HUMAN_REVIEW');
    }
    const task = store.discover(input);
    await assert.rejects(async () => liveSpecialistFactory({ policy, operator: operatorSchema.parse({ ...configuration, approvals: [] }), sonar: null,
      github: { source: async () => { throw new Error('Must not read'); }, head: async () => input.candidateSha,
        publishCandidate: async () => {}, ensureDraft: async () => { throw new Error('Must not publish'); } }
    })({ store, run: store.createRun(), task, repository: policy.repositories[0]!, signal: new AbortController().signal }), /no longer operator-approved/);
  } finally { store.close(); temp.cleanup(); }
});

test('missing runtime cannot call repair, tests, external writes or produce a verified certificate', async () => {
  const temp = temporary(), store = new Store(temp.path);
  try {
    const task = store.discover(input), run = store.createRun(); let writes = 0;
    const noWrite = async (): Promise<never> => { writes++; throw new Error('Must not write'); };
    const handlers = await liveSpecialistFactory({ policy, operator: operatorSchema.parse(configuration), sonar: null, github: {
      source: async () => ({ content: 'GET /api/profile', blobSha: 'c'.repeat(40) }), head: async () => input.candidateSha, publishCandidate: noWrite, ensureDraft: noWrite
    } })({ store, run, task, repository: policy.repositories[0]!, signal: new AbortController().signal });
    const context = { taskId: task.id, workflowId: 'test', role: 'Repair Engineer' as const, idempotencyKey: 'test-only', input, previous: {} };
    assert.equal((await handlers['Repair Engineer'](context)).outcome, 'BLOCKED');
    assert.equal((await handlers['Quality Guardian']({ ...context, role: 'Quality Guardian' })).outcome, 'BLOCKED');
    assert.equal(writes, 0); assert.equal(repairVerification(store, task.id), null);
  } finally { store.close(); temp.cleanup(); }
});
