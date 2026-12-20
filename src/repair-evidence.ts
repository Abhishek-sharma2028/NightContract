import { readFileSync } from 'node:fs';
import { digest, object } from './contracts.ts';
import { inside } from './security.ts';
import { verifyCandidate } from './quality.ts';
import type { Gate } from './quality.ts';
import type { Evidence } from './model.ts';
import type { Store } from './store.ts';
/** Read model only. Never manufactures a gate, PR or passing test from task status. */
export function repairVerification(store: Store, taskId: string) {
  const task = store.get(taskId), result = object(store.operation(`live-quality:${taskId}`));
  if (!task || task.status !== 'COMPLETED' || typeof result.revision !== 'string' || typeof result.project !== 'string' || !Array.isArray(result.evidence)) return null;
  const gate = object(result.gate), pr = object(result.pullRequest);
  if (typeof gate.analysisId !== 'string' || typeof gate.project !== 'string' || typeof gate.status !== 'string' || typeof gate.revision !== 'string' || typeof gate.url !== 'string' ||
      typeof pr.url !== 'string' || !pr.url.startsWith(`https://github.com/${task.input.repository}/pull/`) || pr.draft !== true || !Number.isSafeInteger(pr.number)) return null;
  const evidence = result.evidence as Evidence[];
  if (!verifyCandidate(result.revision, evidence, gate as Gate, result.project).approved) return null;
  try {
    for (const entry of evidence) {
      if (entry.sha !== result.revision || !entry.path) return null;
      const value: unknown = JSON.parse(readFileSync(inside(store.directory, entry.path), 'utf8'));
      if (!entry.path.endsWith(`${entry.kind}-${digest(value)}.json`)) return null;
    }
  } catch { return null; }
  return { revision: result.revision, gate: gate as Gate, pullRequest: { url: pr.url, number: Number(pr.number), draft: true }, humanApproval: 'PENDING' as const };
}
