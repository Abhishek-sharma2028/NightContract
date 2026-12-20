import { spawn } from 'node:child_process';
import { redact } from './security.ts';
import { join, isAbsolute } from 'node:path';
export type Command = { executable: string; args: string[] };
export type Execution = { exitCode: number | null; signal: string | null; timedOut: boolean; truncated: boolean; stdout: string; stderr: string; durationMs: number };
export async function execute(command: Command, options: { cwd: string; timeoutMs: number; maxOutputBytes: number; input?: string; signal?: AbortSignal }): Promise<Execution> {
  if (options.signal?.aborted) throw new Error('Cancelled before execution');
  const start = Date.now();
  return new Promise((resolve, reject) => {
    // No inherited provider tokens, SSH agent, user profile, or shell. OS isolation is the launcher's responsibility.
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' };
    // Node copies Windows TEMP from the parent when omitted, even with an explicit env.
    if (process.platform === 'win32') Object.assign(env, { TEMP: '', TMP: '', TMPDIR: '' });
    const child = spawn(command.executable, command.args, { cwd: options.cwd, env, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', bytes = 0, timedOut = false, truncated = false;
    const killTree = () => {
      if (!child.pid) return;
      if (process.platform === 'win32') {
        const root = process.env.SystemRoot;
        if (!root || !isAbsolute(root)) { child.kill('SIGKILL'); return; }
        const killer = spawn(join(root, 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { shell: false, windowsHide: true, stdio: 'ignore', env });
        killer.on('error', () => { /* Direct-child cancellation below remains available. */ });
        killer.unref();
        child.kill('SIGKILL');
      } else { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } }
    };
    const capture = (kind: 'stdout' | 'stderr', chunk: Buffer) => {
      const remaining = Math.max(0, options.maxOutputBytes - bytes); bytes += chunk.length;
      const text = chunk.subarray(0, remaining).toString('utf8');
      if (kind === 'stdout') stdout += text; else stderr += text;
      if (bytes > options.maxOutputBytes) { truncated = true; killTree(); }
    };
    child.stdout.on('data', (b: Buffer) => capture('stdout', b));
    child.stderr.on('data', (b: Buffer) => capture('stderr', b));
    child.stdin.on('error', () => { /* Closing early is reported by the exit status. */ });
    const abort = () => killTree();
    options.signal?.addEventListener('abort', abort, { once: true });
    let terminationTimer: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      timedOut = true; killTree();
      // Some restricted hosts cannot confirm process-tree termination. Never hang or
      // report success: close transport and return an explicitly unsuccessful result.
      terminationTimer = setTimeout(() => {
        child.stdout.destroy(); child.stderr.destroy(); child.stdin.destroy(); child.unref();
        cleanup(); resolve({ exitCode: null, signal: 'TERMINATION_UNCONFIRMED', timedOut: true, truncated, stdout: redact(stdout), stderr: redact(stderr), durationMs: Date.now() - start });
      }, 2000);
    }, options.timeoutMs);
    const cleanup = () => { clearTimeout(timer); if (terminationTimer) clearTimeout(terminationTimer); options.signal?.removeEventListener('abort', abort); };
    child.once('error', error => { cleanup(); reject(new Error(redact(error.message))); });
    child.once('close', (exitCode, signal) => { cleanup(); resolve({ exitCode, signal, timedOut, truncated, stdout: redact(stdout), stderr: redact(stderr), durationMs: Date.now() - start }); });
    child.stdin.end(options.input ?? '');
  });
}
export function passed(result: Execution): boolean { return result.exitCode === 0 && !result.signal && !result.timedOut && !result.truncated; }
export function failedNormally(result: Execution): boolean { return result.exitCode !== null && result.exitCode > 0 && !result.signal && !result.timedOut && !result.truncated; }
