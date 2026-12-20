import { realpathSync } from 'node:fs';
import { relative, isAbsolute, resolve } from 'node:path';
export function inside(root: string, path: string): string {
  const base = realpathSync(root), target = realpathSync(resolve(base, path)), rel = relative(base, target);
  if (rel === '..' || rel.startsWith('..\\') || rel.startsWith('../') || isAbsolute(rel)) throw new Error('Path outside authorized workspace');
  return target;
}
export function redact(value: string): string {
  return value.replace(/(?:gh[pousr]_[\w]+|github_pat_[\w]+|sk-[\w-]+|squ_[\w]+)/gi, '[REDACTED]')
    .replace(/(authorization["'\s:=]+(?:bearer\s+|basic\s+)?)[^\s,"'}]+/gi, '$1[REDACTED]')
    .replace(/((?:token|password|secret|api[_-]?key)["'\s:=]+)[^\s,"'}]+/gi, '$1[REDACTED]');
}
export function sha(value: string): string { if (!/^[a-f0-9]{40}$/.test(value)) throw new Error('Expected full commit SHA'); return value; }
