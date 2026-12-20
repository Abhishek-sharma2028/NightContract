import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createIsolatedRunner, privateDirectory, relativeFile } from '../src/isolated-runtime.ts';
import { runtimeFixture } from './runtime-fixture.ts';
import { temporary, input } from './helpers.ts';
const launcher = resolve('tests/isolation-launcher-fixture.ts');
const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

test('private workspace directories reject traversal, absolute paths, files and symlinks', () => {
  const temp = temporary();
  try {
    const nested = privateDirectory(temp.path, 'evidence/task');
    assert.equal(privateDirectory(temp.path, 'evidence/task'), nested);
    const file = join(nested, 'artifact.json'); writeFileSync(file, '{}');
    assert.equal(relativeFile(temp.path, file), 'evidence/task/artifact.json');
    for (const path of ['../escape', './relative', 'a/../escape', temp.path]) assert.throws(() => privateDirectory(temp.path, path), /Invalid private/);
    assert.throws(() => privateDirectory(temp.path, 'evidence/task/artifact.json'), /must not be a link/);
    symlinkSync(nested, join(temp.path, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => privateDirectory(temp.path, 'link'), /must not be a link/);
    assert.throws(() => relativeFile(temp.path, '..'), /outside/);
  } finally { temp.cleanup(); }
});

test('isolation transport validates bound receipts, command purpose and pinned launcher files', async () => {
  const temp = temporary();
  try {
    const { policy, operator } = runtimeFixture(temp.path);
    operator.runtime!.launcherSha256 = hash(process.execPath);
    operator.runtime!.launcherFiles = [{ path: launcher, sha256: hash(launcher) }];
    const command = { executable: 'fixture-test-command', args: ['literal;not-a-shell'] };
    const configure = (mode: string) => {
      policy.execution!.isolationLauncher.args = [launcher, mode];
      return createIsolatedRunner(policy, operator);
    };
    const result = await configure('valid').run(command, temp.path, input.candidateSha);
    assert.equal(result.stdout, 'fixture output'); assert.equal(result.revision, input.candidateSha); assert.equal(result.exitCode, 0);
    for (const mode of ['nonce', 'revision', 'workspace', 'command', 'purpose', 'network', 'degraded', 'writable', 'exit', 'duration', 'overflow']) {
      await assert.rejects(configure(mode).run(command, temp.path, input.candidateSha), /Missing effective isolation\/command evidence/);
    }
    assert.equal((await configure('writable').run(command, temp.path, input.candidateSha, undefined, 'git')).exitCode, 0);
    await assert.rejects(configure('invalid-json').run(command, temp.path, input.candidateSha), /Invalid isolated launcher receipt/);
    await assert.rejects(configure('transport-failure').run(command, temp.path, input.candidateSha), /transport failed/);
    const controller = new AbortController(); controller.abort();
    await assert.rejects(configure('valid').run(command, temp.path, input.candidateSha, controller.signal));
    await assert.rejects(configure('valid').run(command, temp.path, 'not-a-revision'), /SHA/);
    operator.runtime!.launcherSha256 = '0'.repeat(64);
    await assert.rejects(configure('valid').run(command, temp.path, input.candidateSha), /identity changed/);
    operator.runtime!.launcherSha256 = hash(process.execPath);
    const script = join(temp.path, 'launcher.txt'); writeFileSync(script, 'original');
    operator.runtime!.launcherFiles = [{ path: script, sha256: hash(script) }]; writeFileSync(script, 'modified');
    await assert.rejects(configure('valid').run(command, temp.path, input.candidateSha), /identity changed/);
    assert.throws(() => createIsolatedRunner({ ...policy, execution: null }, operator), /No configured/);
    assert.throws(() => createIsolatedRunner(policy, { ...operator, runtime: null }), /No configured/);
  } finally { temp.cleanup(); }
});
