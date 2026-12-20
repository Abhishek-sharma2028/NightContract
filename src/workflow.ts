import { randomUUID } from 'node:crypto';
import { compareContracts } from './contracts.ts';
import { stages } from './model.ts';
import type { Task, Evidence, Stage, Status } from './model.ts';
import type { Store, Run } from './store.ts';
import { redact } from './security.ts';

export type StageResult = { evidence: Evidence[]; outcome?: 'BLOCKED' | 'NEEDS_HUMAN_REVIEW' };
export type Specialists = {
  investigate(task: Task): Promise<StageResult>;
  reproduce(task: Task): Promise<StageResult>;
  plan(task: Task): Promise<StageResult>;
  repair(task: Task): Promise<StageResult>;
  tests(task: Task): Promise<StageResult>;
  quality(task: Task): Promise<StageResult>;
  pullRequest(task: Task): Promise<StageResult>;
};
const agents: Record<Stage, string> = { DISCOVERED: 'Contract Sentinel', CONTRACT_ANALYZED: 'Contract Sentinel', IMPACT_CONFIRMED: 'Impact Investigator', FAILURE_REPRODUCED: 'Impact Investigator', REPAIR_PLANNED: 'Repair Engineer', REPAIR_APPLIED: 'Repair Engineer', TESTS_VERIFIED: 'Quality Guardian', QUALITY_GATE_VERIFIED: 'Quality Guardian', PULL_REQUEST_CREATED: 'Quality Guardian', COMPLETED: 'Quality Guardian' };
/** Local durable stage harness. Deliberately NOT labeled Omega execution. */
export async function processTask(store: Store, run: Run, id: string, specialists: Specialists, maxAttempts = 2, leaseTtlMs = 60000): Promise<Task | undefined> {
  const owner = randomUUID(), task = store.claim(id, owner, leaseTtlMs);
  if (!task) return undefined;
  const recovering = store.events().some(e => e.taskId === id && e.action === 'checkpoint');
  store.event(run, task, 'scheduler', task.stage, recovering ? 'recovery' : 'claim', 'running');
  const timer = setInterval(() => store.renew(id, owner, leaseTtlMs), Math.max(50, Math.floor(leaseTtlMs / 3)));
  try {
    for (const stage of stages) {
      if (store.completed(id, stage)) continue;
      if (store.runs().find(r => r.id === run.id)?.stop) { store.release(task, owner, 'CANCELLED'); return task; }
      let result: StageResult = { evidence: [] };
      if (stage === 'CONTRACT_ANALYZED') {
        task.findings = compareContracts(task.input.before, task.input.after);
        result.evidence = [{ kind: 'contract-comparison', sha: task.input.candidateSha, detail: `${task.findings.length} findings` }];
        if (!task.findings.some(f => f.severity === 'breaking')) result.outcome = 'NEEDS_HUMAN_REVIEW';
      } else {
        const handlers: Partial<Record<Stage, (task: Task) => Promise<StageResult>>> = {
          IMPACT_CONFIRMED: specialists.investigate, FAILURE_REPRODUCED: specialists.reproduce,
          REPAIR_PLANNED: specialists.plan, REPAIR_APPLIED: specialists.repair,
          TESTS_VERIFIED: specialists.tests, QUALITY_GATE_VERIFIED: specialists.quality,
          PULL_REQUEST_CREATED: specialists.pullRequest
        };
        const handler = handlers[stage]; if (handler) result = await handler(task);
      }
      if (result.outcome) {
        task.evidence.push(...result.evidence);
        store.event(run, task, agents[stage], stage, 'review-required', result.outcome, result.evidence);
        store.release(task, owner, result.outcome); return task;
      }
      store.checkpoint(task, owner, stage, result.evidence, run, agents[stage]);
    }
    store.release(task, owner, 'COMPLETED'); return task;
  } catch (error) {
    task.attempts++;
    task.nextAttempt = Date.now() + Math.min(60000 * 2 ** (task.attempts - 1), 3600000);
    const status: Status = task.attempts >= maxAttempts ? 'FAILED' : 'RETRY_PENDING';
    store.event(run, task, 'scheduler', task.stage, 'exception', status, [{ kind: 'error', sha: task.input.candidateSha, detail: redact(error instanceof Error ? error.message : 'Unknown error') }]);
    store.release(task, owner, status); return task;
  } finally { clearInterval(timer); }
}
