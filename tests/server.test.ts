import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serve } from '../src/server.ts';
import { Store } from '../src/store.ts';
import { certificate } from '../src/reports.ts';
import { temporary, input } from './helpers.ts';

test('actual Fastify certificate export is authenticated, strictly validated and read-only', async t => {
  const temp = temporary(), store = new Store(temp.path);
  const previousToken = process.env.NIGHTCONTRACT_TOKEN, previousPort = process.env.NIGHTCONTRACT_PORT;
  let app: Awaited<ReturnType<typeof serve>> | undefined;
  try {
    for (const token of [undefined, '', 'short', 'replace-with-a-long-placeholder-token']) {
      if (token === undefined) delete process.env.NIGHTCONTRACT_TOKEN;
      else process.env.NIGHTCONTRACT_TOKEN = token;
      await assert.rejects(serve(store), /at least 24 random characters/);
    }
    const token = 'server-test-only-token-not-a-real-secret';
    process.env.NIGHTCONTRACT_TOKEN = token; process.env.NIGHTCONTRACT_PORT = '0';
    const task = store.discover(input), run = store.createRun();
    store.event(run, task, 'fixture', 'DISCOVERED', 'recovery', 'observed');
    store.setCursor(input.repository, input.baseSha);
    store.recordOperation('fixture', { unchanged: true });
    const snapshot = () => ({ tasks: store.tasks(), runs: store.runs(), events: store.events(),
      cursor: store.cursor(input.repository), operation: store.operation('fixture'),
      changes: store.db.prepare('SELECT total_changes() AS changes').get() });
    const before = snapshot();
    const server = app = await serve(store);
    const headers = { authorization: `Bearer ${token}` };
    const url = '/api/certificates/lookup';

    await t.test('POST matches the existing GET certificate without changing persisted state', async () => {
      const expected = certificate(store, task.id);
      const post = await server.inject({ method: 'POST', url, headers, payload: { id: task.id } });
      assert.equal(post.statusCode, 200); assert.deepEqual(post.json(), expected);
      assert.equal(post.json().humanApproval, 'PENDING'); assert.equal(post.json().verified, false);
      assert.equal(post.json().recoveryHistory.length, 1);
      const get = await server.inject({ method: 'GET', url: `/api/certificates/${task.id}`, headers });
      assert.equal(get.statusCode, 200); assert.deepEqual(get.json(), post.json());
      assert.match(String(post.headers['content-type']), /application\/json/);
      assert.equal(post.headers['cache-control'], 'no-store');
      assert.equal(post.headers['x-content-type-options'], 'nosniff');
      assert.equal(post.headers['referrer-policy'], 'no-referrer');
      assert.match(String(post.headers['content-security-policy']), /frame-ancestors 'none'/);
      assert.deepEqual(snapshot(), before);
    });

    await t.test('authentication and origin checks run before certificate access', async t => {
      const get = t.mock.method(store, 'get');
      for (const authorization of [undefined, 'Bearer wrong', `Bearer ${'x'.repeat(token.length)}`]) {
        const response = await server.inject({ method: 'POST', url,
          headers: authorization ? { authorization } : {}, payload: { id: task.id } });
        assert.equal(response.statusCode, 401);
        assert.deepEqual(response.json(), { error: 'Authentication required' });
      }
      const rejected = await server.inject({ method: 'POST', url,
        headers: { ...headers, origin: 'https://evil.invalid', host: 'localhost' }, payload: { id: task.id } });
      assert.equal(rejected.statusCode, 403);
      assert.deepEqual(rejected.json(), { error: 'Cross-origin operation refused' });
      assert.equal(get.mock.callCount(), 0);
      const allowed = await server.inject({ method: 'POST', url,
        headers: { ...headers, origin: 'http://localhost', host: 'localhost' }, payload: { id: task.id } });
      assert.equal(allowed.statusCode, 200);
      const legacy = await server.inject({ method: 'GET', url: `/api/certificates/${task.id}` });
      assert.equal(legacy.statusCode, 401);
    });

    await t.test('invalid bodies never reach the store and cannot select another endpoint', async t => {
      const get = t.mock.method(store, 'get');
      const invalid = [null, [], [task.id], task.id, 42, true, {}, { other: task.id },
        { id: task.id, extra: true }, { id: null }, { id: 42 }, { id: [] }, { id: {} },
        ...['', '../state', '//evil.invalid', 'https://evil.invalid', 'a'.repeat(63), 'a'.repeat(65),
          'A'.repeat(64), task.id + '?x', task.id + '\n'].map(id => ({ id }))];
      for (const body of invalid) {
        const response = await server.inject({ method: 'POST', url,
          headers: { ...headers, 'content-type': 'application/json' }, payload: JSON.stringify(body) });
        assert.equal(response.statusCode, 400, JSON.stringify(body));
        assert.deepEqual(response.json(), { error: 'Invalid certificate lookup' });
      }
      for (const request of [
        { method: 'POST' as const, url, headers },
        { method: 'POST' as const, url: `${url}?id=${task.id}`, headers }
      ]) assert.equal((await server.inject(request)).statusCode, 400);
      const malformed = await server.inject({ method: 'POST', url,
        headers: { ...headers, 'content-type': 'application/json' }, payload: '{"id":' });
      assert.equal(malformed.statusCode, 400);
      const oversized = await server.inject({ method: 'POST', url, headers, payload: { id: 'a'.repeat(17000) } });
      assert.equal(oversized.statusCode, 413);
      const unsupported = await server.inject({ method: 'POST', url,
        headers: { ...headers, 'content-type': 'application/octet-stream' }, payload: task.id });
      assert.equal(unsupported.statusCode, 415);
      assert.equal(get.mock.callCount(), 0);
    });

    await t.test('unknown identities return 404 and legacy GET validation is preserved', async () => {
      const missing = '0'.repeat(64); assert.notEqual(missing, task.id);
      for (const request of [
        { method: 'POST' as const, url, headers, payload: { id: missing } },
        { method: 'GET' as const, url: `/api/certificates/${missing}`, headers },
        { method: 'GET' as const, url: '/api/certificates/not-an-id', headers }
      ]) {
        const response = await server.inject(request);
        assert.equal(response.statusCode, 404); assert.deepEqual(response.json(), { error: 'Task not found' });
      }
    });

    await t.test('existing authenticated diagnostic read endpoints still return real store data', async () => {
      const state = await server.inject({ url: '/api/state', headers });
      assert.equal(state.statusCode, 200);
      assert.deepEqual(state.json().tasks, JSON.parse(JSON.stringify(before.tasks)));
      assert.deepEqual(state.json().runs, JSON.parse(JSON.stringify(before.runs)));
      assert.deepEqual(state.json().events, JSON.parse(JSON.stringify(before.events)));
      const settings = await server.inject({ url: '/api/settings', headers });
      assert.equal(settings.statusCode, 200);
      assert.deepEqual(settings.json(), JSON.parse(readFileSync('nightcontract.config.json', 'utf8')));
      const report = await server.inject({ url: '/api/report.json', headers });
      assert.equal(report.statusCode, 200); assert.equal(report.json().run.id, run.id);
      const markdown = await server.inject({ url: '/api/report.md', headers });
      assert.equal(markdown.statusCode, 200); assert.match(String(markdown.headers['content-type']), /text\/markdown/);
      assert.ok(markdown.body.includes(task.id));
      const root = await server.inject('/'); assert.equal(root.statusCode, 200);
    });

    await t.test('rate limiting rejects exports and resets after the one-minute window', async t => {
      const now = Date.now(), clock = t.mock.method(Date, 'now', () => now);
      let response = await server.inject({ method: 'POST', url, headers, payload: { id: task.id } });
      for (let count = 0; count < 240 && response.statusCode !== 429; count++) {
        assert.equal(response.statusCode, 200);
        response = await server.inject({ method: 'POST', url, headers, payload: { id: task.id } });
      }
      assert.equal(response.statusCode, 429);
      assert.deepEqual(response.json(), { error: 'Rate limit exceeded' });
      clock.mock.mockImplementation(() => now + 61000);
      assert.equal((await server.inject({ method: 'POST', url, headers, payload: { id: task.id } })).statusCode, 200);
    });
    assert.deepEqual(snapshot(), before, 'exports, failures and diagnostic reads must perform zero database writes');
  } finally {
    if (app) await app.close(); else store.close();
    temp.cleanup();
    if (previousToken === undefined) delete process.env.NIGHTCONTRACT_TOKEN; else process.env.NIGHTCONTRACT_TOKEN = previousToken;
    if (previousPort === undefined) delete process.env.NIGHTCONTRACT_PORT; else process.env.NIGHTCONTRACT_PORT = previousPort;
  }
});
