import { execFileSync } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { Operator } from './operator.ts';
import { sha } from './security.ts';

/** Diagnostic provenance is the actual checkout HEAD, not a fabricated fixture SHA.
 * The private operator configuration owns executable selection, as for isolated Git.
 */
export function diagnosticRevision(operator: Operator): string {
  const configured = operator.runtime?.gitExecutable;
  if (!configured || !isAbsolute(configured)) throw new Error('Diagnostic requires an operator-owned absolute Git executable');
  const executable = realpathSync(configured);
  if (!statSync(executable).isFile() || /\.(?:cmd|bat|ps1|sh)$/i.test(executable)) throw new Error('Trusted native Git executable required');
  return sha(execFileSync(executable, ['rev-parse', '--verify', 'HEAD^{commit}'], {
    cwd: process.cwd(), encoding: 'utf8', timeout: 5000, maxBuffer: 4096, shell: false,
    env: { SystemRoot: process.env.SystemRoot, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' }
  }).trim());
}
