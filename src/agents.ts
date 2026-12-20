import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execute, passed, failedNormally } from './execution.ts';
import { inside } from './security.ts';
import { digest } from './contracts.ts';
import type { Specialists } from './workflow.ts';
import type { StageResult } from './workflow.ts';
import type { Task } from './model.ts';
import type { Store } from './store.ts';

/** Executes ONLY the checked-in controlled reference, never untrusted target code. */
export function referenceSpecialists(store: Store): Specialists {
  const blocked = async (task: Task): Promise<StageResult> => ({ outcome: 'BLOCKED', evidence: [{ kind: 'integration-unavailable', sha: task.input.candidateSha, detail: 'Production repair requires verified Omega API, documented Tirion CLI adapter and OS isolation. No model was invoked.' }] });
  return {
    investigate: async task => {
      const path = inside(process.cwd(), 'reference/consumer.ts'), source = readFileSync(path, 'utf8');
      const lines = source.split('\n');
      const line = lines.findIndex(text => text.includes('/api/profile')) + 1;
      if (!line) return { evidence: [], outcome: 'NEEDS_HUMAN_REVIEW' };
      return { evidence: [{ kind: 'consumer-reference', sha: task.input.candidateSha, path: 'reference/consumer.ts', detail: `Controlled local application, line ${line}: literal GET /api/profile; this is not a production incident.` }] };
    },
    reproduce: async task => {
      const options = { cwd: process.cwd(), timeoutMs: 10000, maxOutputBytes: 16384 };
      const baseline = await execute({ executable: process.execPath, args: ['reference/check.ts', 'compatible'] }, options);
      const changed = await execute({ executable: process.execPath, args: ['reference/check.ts', 'renamed'] }, options);
      const result = { context: 'Controlled reference reproduction, not runtime repair or qualification', baseline, changed };
      const filename = `${digest(result)}.json`, directory = join(store.directory, 'evidence');
      mkdirSync(directory, { recursive: true }); writeFileSync(join(directory, filename), JSON.stringify(result, null, 2));
      const reproduced = passed(baseline) && failedNormally(changed) && changed.stderr.includes('Consumer requires response.name:string');
      return { evidence: [{ kind: 'consumer-reproduction', sha: task.input.candidateSha, path: `evidence/${filename}`, detail: reproduced ? 'Baseline passed; renamed response failed the actual HTTP consumer assertion' : 'Reproduction incomplete', passed: reproduced }], ...(reproduced ? {} : { outcome: 'NEEDS_HUMAN_REVIEW' as const }) };
    },
    plan: blocked, repair: blocked, tests: blocked, quality: blocked, pullRequest: blocked
  };
}
