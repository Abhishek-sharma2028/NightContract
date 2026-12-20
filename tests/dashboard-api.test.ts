import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certificateId, readCertificate, readState, readSettings, readJsonReport, readMarkdownReport } from '../apps/web/src/api.ts';

test('dashboard uses only explicit authenticated read endpoints and refuses redirects', async t => {
  const calls: { url: unknown; options: RequestInit | undefined }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: unknown, options?: RequestInit) => {
    calls.push({ url, options }); return new Response('{}');
  });
  for (const operation of [readState, readSettings, readJsonReport, readMarkdownReport]) await operation('page-memory-token');
  assert.deepEqual(calls.map(call => call.url), ['/api/state', '/api/settings', '/api/report.json', '/api/report.md']);
  for (const call of calls) assert.deepEqual(call.options, { method: 'GET', headers: { Authorization: 'Bearer page-memory-token' }, cache: 'no-store', redirect: 'error', credentials: 'same-origin' });
});

test('certificate export uses a fixed URL with authenticated JSON and preserves the response', async t => {
  const calls: { url: unknown; options: RequestInit | undefined }[] = [];
  const response = new Response('{"verified":false}', { headers: { 'Content-Type': 'application/json' } });
  t.mock.method(globalThis, 'fetch', async (url: unknown, options?: RequestInit) => {
    calls.push({ url, options }); return response;
  });
  for (const id of ['a'.repeat(64), 'b'.repeat(64)]) {
    assert.equal(await readCertificate('page-memory-token', certificateId(id)), response);
    assert.deepEqual(calls.at(-1), {
      url: '/api/certificates/lookup',
      options: {
        method: 'POST', headers: { Authorization: 'Bearer page-memory-token', 'Content-Type': 'application/json' },
        cache: 'no-store', redirect: 'error', credentials: 'same-origin', body: JSON.stringify({ id })
      }
    });
  }
});

test('certificate IDs reject URL injection and non-identities before any network access', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  for (const value of ['', '../state', '//evil.invalid', 'https://evil.invalid', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'a'.repeat(64) + '?x', 'a'.repeat(64) + '\n', null, 42, {}]) {
    assert.throws(() => certificateId(value), /Invalid certificate ID/);
    await assert.rejects(readCertificate('secret', value as ReturnType<typeof certificateId>), /Invalid certificate ID/);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('all dashboard endpoints propagate HTTP and transport failures without response bodies', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('private response', { status: 401 }));
  const operations = [() => readState('secret'), () => readSettings('secret'), () => readJsonReport('secret'), () => readMarkdownReport('secret'), () => readCertificate('secret', certificateId('b'.repeat(64)))];
  for (const operation of operations) await assert.rejects(operation(), { message: 'Request failed (401)' });
  t.mock.restoreAll();
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Network unavailable'); });
  for (const operation of operations) await assert.rejects(operation(), /Network unavailable/);
});
