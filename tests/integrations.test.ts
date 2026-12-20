import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { GitHub, Sonar } from '../src/integrations.ts';
const revision = 'b'.repeat(40), taskId = 'c'.repeat(64), repository = 'authorized/reference';
// All HTTP responses in this file are explicit isolated fixtures. No live network is permitted.
function response(value: unknown) { return new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
test('GitHub source rejects content that contradicts the immutable blob identity', async () => {
  const previous = globalThis.fetch, bytes = Buffer.from('real fixture content');
  try {
    globalThis.fetch = async () => response({ type: 'file', encoding: 'base64', sha: 'a'.repeat(40), content: bytes.toString('base64') });
    await assert.rejects(new GitHub('test-only', [repository]).source(repository, 'src/consumer.ts', revision), /blob identity/);
    globalThis.fetch = async () => response({ type: 'file', encoding: 'base64', sha: createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'), content: bytes.toString('base64') });
    assert.equal((await new GitHub('test-only', [repository]).source(repository, 'src/consumer.ts', revision)).content, bytes.toString());
  } finally { globalThis.fetch = previous; }
});
test('draft reconciliation never creates another PR or accepts an unrelated/closed head', async () => {
  const previous = globalThis.fetch, branch = `nightcontract/${taskId.slice(0, 16)}`; let calls = 0;
  const fixture = { html_url: `https://github.com/${repository}/pull/1`, number: 1, draft: true, state: 'open', body: `Task ${taskId}`, base: { ref: 'main' }, head: { ref: branch, sha: revision } };
  try {
    globalThis.fetch = async (_url, init) => { calls++; assert.equal(init?.method, undefined); return response([fixture]); };
    await new GitHub('test-only', [repository]).ensureDraft(repository, branch, 'main', taskId, `Task ${taskId}`, revision);
    assert.equal(calls, 1);
    globalThis.fetch = async () => response([{ ...fixture, state: 'closed' }]);
    await assert.rejects(new GitHub('test-only', [repository]).ensureDraft(repository, branch, 'main', taskId, `Task ${taskId}`, revision), /reconciliation/);
  } finally { globalThis.fetch = previous; }
});
test('automatic analysis without credentials never substitutes an unrelated main revision', async () => {
  const previous = globalThis.fetch; let calls = 0;
  try {
    globalThis.fetch = async (_url, init) => { calls++; assert.equal('Authorization' in (init?.headers ?? {}), false); return response({ analyses: [{ key: 'unrelated-fixture', revision: 'a'.repeat(40) }] }); };
    assert.equal(await new Sonar().gate(revision), null); assert.equal(calls, 1);
  } finally { globalThis.fetch = previous; }
});
