import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GitHub, Sonar } from '../src/integrations.ts';
const revision = 'b'.repeat(40), taskId = 'c'.repeat(64), repository = 'authorized/reference';
// All HTTP responses in this file are explicit isolated fixtures. No live network is permitted.
function response(value: unknown) { return new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
test('GitHub source requires authenticated Contents and Git Blobs identity and exact-byte agreement', async t => {
  const bytes = Buffer.from('real fixture content'), identity = 'a'.repeat(40);
  const blob = { encoding: 'base64', sha: identity, size: bytes.length, content: bytes.toString('base64') };
  let contents: Record<string, unknown> = { ...blob, type: 'file' }, remote: Record<string, unknown> = blob;
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL, init?: RequestInit) => {
    calls.push(url.pathname + url.search);
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer test-only');
    assert.equal(url.origin, 'https://api.github.com'); assert.equal(init?.redirect, 'error');
    return response(url.pathname.includes('/contents/') ? contents : remote);
  });
  const source = () => new GitHub('test-only', [repository]).source(repository, 'src/consumer.ts', revision);
  assert.deepEqual(await source(), { content: bytes.toString(), blobSha: identity });
  assert.deepEqual(calls, [`/repos/${repository}/contents/src/consumer.ts?ref=${revision}`, `/repos/${repository}/git/blobs/${identity}`]);
  for (const invalid of [
    { ...blob, sha: 'd'.repeat(40) }, { ...blob, sha: null },
    { ...blob, content: Buffer.alloc(bytes.length, 65).toString('base64') },
    { ...blob, encoding: 'utf-8' }, { ...blob, size: bytes.length + 1 },
    { ...blob, content: blob.content + '!' }
  ]) {
    remote = invalid; await assert.rejects(source);
  }
  remote = blob;
  for (const invalid of [{ ...blob, type: 'dir' }, { ...blob, type: 'file', sha: 'invalid' },
    { ...blob, type: 'file', size: -1 }, { ...blob, type: 'file', content: '!' }]) {
    contents = invalid; await assert.rejects(source);
  }
  const invalidUtf8 = { ...blob, content: '/w==', size: 1 };
  contents = { ...invalidUtf8, type: 'file' }; remote = invalidUtf8;
  await assert.rejects(source, /UTF-8/);
  contents = { ...blob, type: 'file', content: blob.content + '\n' }; remote = blob;
  assert.equal((await source()).content, bytes.toString());
});

test('GitHub publication verifies uploaded blob identity and bytes before creating a tree', async t => {
  const identity = 'a'.repeat(40), tree = 'd'.repeat(40), content = 'fixture source';
  const blob = { sha: identity, encoding: 'base64', size: Buffer.byteLength(content), content: Buffer.from(content).toString('base64') };
  let remote = blob, createdTrees = 0;
  t.mock.method(globalThis, 'fetch', async (url: URL, init?: RequestInit) => {
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer test-only');
    assert.equal(init?.redirect, 'error');
    const suffix = url.pathname.split(`/repos/${repository}/`)[1];
    if ((suffix === `git/commits/${revision}` && !init?.method) || suffix?.startsWith('git/ref/heads/')) return new Response('', { status: 404 });
    if (suffix === `git/commits/${taskId.slice(0, 40)}`) return response({ tree: { sha: tree } });
    if (suffix === 'git/blobs') return response({ sha: identity });
    if (suffix === `git/blobs/${identity}`) return response(remote);
    if (suffix === 'git/trees') { createdTrees++; return response({ sha: tree }); }
    if (suffix === 'git/commits') return response({ sha: revision });
    assert.equal(suffix, 'git/refs'); return response({});
  });
  const publish = () => new GitHub('test-only', [repository]).publishCandidate(repository, `nightcontract/${taskId.slice(0, 16)}`,
    { revision, parent: taskId.slice(0, 40), tree, message: 'fixture', author: { name: 'Fixture', email: 'fixture@localhost', date: '2026-01-01T00:00:00Z' }, committer: { name: 'Fixture', email: 'fixture@localhost', date: '2026-01-01T00:00:00Z' } },
    [{ path: 'src/consumer.ts', content, mode: '100644' }]);
  for (const invalid of [{ ...blob, sha: 'e'.repeat(40) }, { ...blob, content: Buffer.alloc(Buffer.byteLength(content), 65).toString('base64') }]) {
    remote = invalid; await assert.rejects(publish, /blob identity/); assert.equal(createdTrees, 0);
  }
  remote = blob; await publish(); assert.equal(createdTrees, 1);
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
