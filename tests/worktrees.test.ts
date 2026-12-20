import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { worktreeManager } from '../src/worktrees.ts';
import type { IsolatedRunner } from '../src/isolated-runtime.ts';
import { Store } from '../src/store.ts';
import { policySchema } from '../src/policy.ts';
import { temporary, input } from './helpers.ts';

// Mocked isolated Git receipts only: no Git process, model, network or OS-isolation proof.
function fixture() {
  const temp = temporary(), store = new Store(temp.path), task = store.discover(input);
  const repository = policySchema.parse({ repositories: [{ name: input.repository, branch: 'main', contract: 'openapi.json', localRoot: temp.path, consumerFiles: ['src/consumer.ts'], tests: [{ executable: 'node', args: ['consumer.ts'] }] }], pollIntervalMs: 1000, durationMs: 1000, maxAttempts: 1, maxTasksPerPoll: 1, execution: null }).repositories[0]!;
  mkdirSync(join(temp.path, 'src'));
  writeFileSync(join(temp.path, 'src/consumer.ts'), 'export const repaired = true;\n');
  const calls: { args: string[]; cwd: string; revision: string; purpose: string | undefined; signal: AbortSignal | undefined }[] = [];
  const state = { head: input.candidateSha, status: ' M src/consumer.ts\0', summary: '', mode: '100644', exitCode: 0 };
  const runner: IsolatedRunner = { run: async (command, cwd, revision, signal, purpose) => {
    calls.push({ args: command.args, cwd, revision, purpose, signal });
    const args = command.args.slice(6);
    const stdout = args[0] === 'rev-parse' ? state.head : args[0] === 'status' ? state.status : args[0] === 'diff' ? state.summary : args[0] === 'ls-tree' ? `${state.mode} blob ${'c'.repeat(40)}\tsrc/consumer.ts\n` : '';
    return { stdout, stderr: '', exitCode: state.exitCode, signal: null, timedOut: false, truncated: false, durationMs: 1, revision };
  } };
  return { temp, state, calls, trees: worktreeManager(runner, 'git', repository, task), cleanup: () => { store.close(); temp.cleanup(); } };
}

test('worktree changes accept only the three modified-file status prefixes and preserve source/mode', async () => {
  const f = fixture(), signal = new AbortController().signal;
  try {
    for (const status of [' M ', 'M  ', 'MM ']) {
      f.state.status = `${status}src/consumer.ts\0`;
      f.state.mode = status === 'MM ' ? '100755' : '100644';
      assert.deepEqual(await f.trees.changes(f.temp.path, ['src/consumer.ts'], signal), [{ path: 'src/consumer.ts', content: 'export const repaired = true;\n', mode: f.state.mode }]);
    }
    assert.ok(f.calls.length > 0);
    for (const call of f.calls) {
      assert.equal(call.cwd, f.temp.path); assert.equal(call.revision, input.candidateSha);
      assert.equal(call.purpose, 'git'); assert.equal(call.signal, signal);
      assert.deepEqual(call.args.slice(0, 6), ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'commit.gpgsign=false']);
    }
  } finally { f.cleanup(); }
});

test('worktree changes reject empty, untracked, renamed, deleted, conflicted and unapproved paths', async () => {
  const f = fixture();
  try {
    for (const status of ['', '?? src/consumer.ts\0', 'R  src/consumer.ts\0old.ts\0', ' D src/consumer.ts\0', 'UU src/consumer.ts\0', ' M src/protected.ts\0', ' M src/consumer.ts\0?? extra.ts\0']) {
      f.state.status = status;
      await assert.rejects(f.trees.changes(f.temp.path, ['src/consumer.ts']), /Missing diff or protected\/untracked change/);
    }
    assert.equal(f.calls.some(call => call.args.includes('ls-tree')), false);
  } finally { f.cleanup(); }
});

test('worktree changes fail closed on wrong HEAD, failed Git, metadata changes and invalid source bytes', async () => {
  const f = fixture();
  try {
    f.state.head = input.baseSha;
    await assert.rejects(f.trees.changes(f.temp.path, ['src/consumer.ts']), /HEAD unexpectedly/);
    f.state.head = input.candidateSha; f.state.exitCode = 1;
    await assert.rejects(f.trees.changes(f.temp.path, ['src/consumer.ts']), /Isolated Git command failed/);
    f.state.exitCode = 0; f.state.summary = ' mode change 100644 => 100755';
    await assert.rejects(f.trees.changes(f.temp.path, ['src/consumer.ts']), /Mode, symlink, rename/);
    f.state.summary = ''; f.state.mode = '120000';
    await assert.rejects(f.trees.changes(f.temp.path, ['src/consumer.ts']), /Unsupported tracked source mode/);
    f.state.mode = '100644';
    for (const [bytes, message] of [[Buffer.from([0]), /publication bounds/], [Buffer.alloc(262145, 65), /publication bounds/], [Buffer.from([0xff]), /valid UTF-8/]] as const) {
      writeFileSync(join(f.temp.path, 'src/consumer.ts'), bytes);
      await assert.rejects(f.trees.changes(f.temp.path, ['src/consumer.ts']), message);
    }
  } finally { f.cleanup(); }
});
