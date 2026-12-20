import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { execute, passed } from './execution.ts';
import type { Command, Execution } from './execution.ts';
import { inside, sha } from './security.ts';
import type { Policy } from './policy.ts';
import type { Operator } from './operator.ts';
import { object } from './contracts.ts';
export type IsolatedResult = Execution & { revision: string };
export type IsolatedRunner = { run(command: Command, workspace: string, revision: string, signal?: AbortSignal, purpose?: 'git' | 'test'): Promise<IsolatedResult> };
export function privateDirectory(root: string, path: string): string {
  const base = realpathSync(root);
  if (isAbsolute(path) || path.split(/[\\/]/).some(p => p === '..' || p === '.')) throw new Error('Invalid private directory');
  let current = base;
  for (const part of path.split(/[\\/]/).filter(Boolean)) {
    current = join(current, part);
    try { mkdirSync(current); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    if (lstatSync(current).isSymbolicLink() || !lstatSync(current).isDirectory()) throw new Error('Private directory must not be a link');
    inside(base, current);
  }
  return current;
}
function hashFile(path: string): string { return createHash('sha256').update(readFileSync(path)).digest('hex'); }
/** Our launcher protocol, not an Omega/Tirion API. Only an operator-reviewed OS launcher may implement it. */
export function createIsolatedRunner(policy: Policy, operator: Operator): IsolatedRunner {
  const execution = policy.execution, runtime = operator.runtime;
  if (!execution || !runtime || !isAbsolute(execution.isolationLauncher.executable)) throw new Error('No configured isolated runtime');
  const files = [{ path: execution.isolationLauncher.executable, sha256: runtime.launcherSha256 }, ...runtime.launcherFiles];
  return { run: async (command, workspace, revision, signal, purpose = 'test') => {
    sha(revision); signal?.throwIfAborted();
    for (const file of files) if (hashFile(file.path) !== file.sha256) throw new Error('Isolation launcher identity changed');
    const cwd = inside(process.cwd(), workspace), nonce = randomUUID();
    // Credentials remain in the orchestration process; execute() does not forward them.
    const transport = await execute(execution.isolationLauncher, { cwd, timeoutMs: execution.timeoutMs + 3000,
      maxOutputBytes: Math.min(4 * 1048576, execution.maxOutputBytes * 2 + 16384), signal,
      input: JSON.stringify({ protocol: 'nightcontract-exec-v1', nonce, workspace: cwd, revision, command,
        timeoutMs: execution.timeoutMs, maxOutputBytes: execution.maxOutputBytes, purpose,
        required: { filesystem: 'workspace-only', network: 'deny', memoryLimit: true, environment: 'narrowed', processTree: true, sourceAndGitReadOnly: purpose === 'test' } }) });
    if (!passed(transport) || signal?.aborted) throw new Error('Isolated launcher transport failed');
    let receipt: Record<string, unknown>;
    try { receipt = object(JSON.parse(transport.stdout)); } catch { throw new Error('Invalid isolated launcher receipt'); }
    const protection = object(receipt.isolation), result = object(receipt.result);
    if (receipt.protocol !== 'nightcontract-exec-v1' || receipt.nonce !== nonce || receipt.workspace !== cwd || receipt.revision !== revision ||
      protection.filesystem !== 'workspace-only' || protection.network !== 'deny' || protection.memoryLimit !== true || protection.environment !== 'narrowed' || protection.processTree !== true || protection.degraded !== false || (purpose === 'test' && protection.sourceAndGitReadOnly !== true) || receipt.purpose !== purpose ||
      JSON.stringify(receipt.command) !== JSON.stringify(command) || !Number.isSafeInteger(result.exitCode) || Number(result.exitCode) < 0 ||
      typeof result.stdout !== 'string' || typeof result.stderr !== 'string' || typeof result.timedOut !== 'boolean' || typeof result.truncated !== 'boolean' ||
      (result.signal !== null && typeof result.signal !== 'string') || typeof result.durationMs !== 'number' || !Number.isFinite(result.durationMs) || result.durationMs < 0 ||
      Buffer.byteLength(result.stdout) + Buffer.byteLength(result.stderr) > execution.maxOutputBytes) throw new Error('Missing effective isolation/command evidence');
    return { exitCode: Number(result.exitCode), stdout: result.stdout, stderr: result.stderr, timedOut: result.timedOut, truncated: result.truncated, signal: result.signal as string | null, durationMs: result.durationMs, revision };
  } };
}
export function relativeFile(root: string, file: string): string { return relative(realpathSync(root), inside(root, file)).replaceAll('\\', '/'); }
