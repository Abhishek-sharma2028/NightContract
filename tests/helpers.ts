import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { contract } from '../reference/contracts.ts';
export const input = { repository: 'authorized/reference', baseSha: 'a'.repeat(40), candidateSha: 'b'.repeat(40), before: contract(), after: contract('renamed') };
export function temporary() {
  mkdirSync('.test-state', { recursive: true }); const path = mkdtempSync(resolve('.test-state', 'test-'));
  return { path, cleanup: () => rmSync(path, { recursive: true, force: true }) };
}
