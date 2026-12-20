import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { inside, redact } from '../src/security.ts';
import { execute, passed, failedNormally } from '../src/execution.ts';
import { temporary } from './helpers.ts';
test('workspace containment rejects traversal and cross-root paths', () => {
  const temp = temporary();
  try {
    assert.equal(inside(temp.path, '.'), temp.path);
    assert.throws(() => inside(temp.path, '..'), /outside/);
    mkdirSync(join(temp.path, 'a')); assert.equal(inside(temp.path, 'a'), join(temp.path, 'a'));
    if (process.platform !== 'win32') { symlinkSync(process.cwd(), join(temp.path, 'link')); assert.throws(() => inside(temp.path, 'link'), /outside/); }
  } finally { temp.cleanup(); }
});
test('bounded execution succeeds without shell interpolation', async () => {
  const result = await execute({ executable: process.execPath, args: ['-e', 'console.log(process.argv[1])', 'x; echo injected'] }, { cwd: process.cwd(), timeoutMs: 5000, maxOutputBytes: 4096 });
  assert.ok(passed(result)); assert.equal(result.stdout.trim(), 'x; echo injected');
});
test('timeouts and output overflow cannot count as passing tests', async () => {
  const options = { cwd: process.cwd(), timeoutMs: 200, maxOutputBytes: 1024 };
  const timeout = await execute({ executable: process.execPath, args: ['-e', 'setInterval(()=>{},1000)'] }, options);
  assert.equal(timeout.timedOut, true); assert.equal(passed(timeout), false);
  const overflow = await execute({ executable: process.execPath, args: ['-e', 'console.log("a".repeat(20000))'] }, { ...options, timeoutMs: 5000 });
  assert.ok(overflow.truncated); assert.equal(passed(overflow), false);
});
test('child environment does not copy public temporary-directory overrides or provider credentials', async t => {
  for (const name of ['TEMP', 'TMP', 'TMPDIR', 'GITHUB_TOKEN']) {
    const previous = process.env[name];
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
    process.env[name] = name === 'GITHUB_TOKEN' ? 'private-test-token' : 'untrusted-public-temp';
  }
  const result = await execute({ executable: process.execPath, args: ['-e', 'console.log(JSON.stringify([process.env.TEMP, process.env.TMP, process.env.TMPDIR, process.env.GITHUB_TOKEN]))'] }, { cwd: process.cwd(), timeoutMs: 5000, maxOutputBytes: 4096 });
  assert.ok(passed(result));
  const [temp, tmp, tmpdir, token] = JSON.parse(result.stdout);
  assert.deepEqual([temp || null, tmp || null, tmpdir || null, token], [null, null, null, null]);
  const failure = await execute({ executable: process.execPath, args: ['-e', 'process.exitCode=2'] }, { cwd: process.cwd(), timeoutMs: 5000, maxOutputBytes: 4096 });
  assert.ok(failedNormally(failure)); assert.equal(passed(failure), false);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(execute({ executable: process.execPath, args: [] }, { cwd: process.cwd(), timeoutMs: 5000, maxOutputBytes: 4096, signal: controller.signal }), /Cancelled/);
  await assert.rejects(execute({ executable: 'nightcontract-nonexistent-fixture-executable', args: [] }, { cwd: process.cwd(), timeoutMs: 5000, maxOutputBytes: 4096 }), /ENOENT/);
});

test('redacts credential-shaped strings and authorization fields', () => {
  assert.equal(redact('token=abc password=def ghp_example123'), 'token=[REDACTED] password=[REDACTED] [REDACTED]');
});
