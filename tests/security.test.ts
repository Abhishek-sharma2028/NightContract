import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { inside, redact } from '../src/security.ts';
import { execute, passed } from '../src/execution.ts';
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
test('redacts credential-shaped strings and authorization fields', () => {
  assert.equal(redact('token=abc password=def ghp_example123'), 'token=[REDACTED] password=[REDACTED] [REDACTED]');
});
