import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.ts';
import { operatorSchema, comparisonApproved, validateOperatorPolicy } from '../src/operator.ts';
import { policySchema } from '../src/policy.ts';
import { discoverAuthorized } from '../src/discovery.ts';
import { liveSpecialistFactory } from '../src/live-specialists.ts';
import { repairVerification } from '../src/repair-evidence.ts';
import { temporary, input } from './helpers.ts';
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
