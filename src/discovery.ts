import { randomUUID } from 'node:crypto';
import { runOmegaWorkflow } from './omega-workflow.ts';
import { liveSpecialistFactory } from './live-specialists.ts';
import { authorized } from './policy.ts';
import type { Policy } from './policy.ts';
import { comparisonApproved, validateOperatorPolicy } from './operator.ts';
import type { Operator } from './operator.ts';
import type { GitHub } from './integrations.ts';
import type { Store } from './store.ts';
import { privateDirectory } from './isolated-runtime.ts';
import { sha } from './security.ts';
/** A bounded read-only diagnostic in its own store; never promotes a qualification run. */
export async function discoverAuthorized(store: Store, policy: Policy, operator: Operator, github: Pick<GitHub, 'head' | 'contract' | 'source'>, signal: AbortSignal) {
  validateOperatorPolicy(operator, policy);
  if (operator.mode !== 'discovery' || operator.allowExternalWrites) throw new Error('Read-only discovery authorization required');
  const run = store.transaction(() => { if (store.runs().some(r => !r.endedAt)) throw new Error('Unfinished diagnostic requires reconciliation'); return store.createRun(); });
  const ids: string[] = [];
  try {
    for (const repo of policy.repositories) {
      signal.throwIfAborted(); authorized(policy, repo.name);
      const baseSha = sha(operator.initialCursors[repo.name] ?? ''), candidateSha = sha(await github.head(repo.name, repo.branch));
      store.event(run, null, 'Contract Sentinel', 'DISCOVERED', 'repository-check', 'observed', [{ kind: 'remote-head', sha: candidateSha, detail: repo.name }]);
      if (baseSha === candidateSha) continue;
      if (!comparisonApproved(operator, repo.name, baseSha, candidateSha)) { store.event(run, null, 'Contract Sentinel', 'DISCOVERED', 'comparison-not-approved', 'BLOCKED'); continue; }
      const before = await github.contract(repo.name, repo.contract, baseSha), after = await github.contract(repo.name, repo.contract, candidateSha);
      const task = store.discover({ repository: repo.name, baseSha, candidateSha, before, after }), owner = randomUUID();
      const claimed = store.claim(task.id, owner); if (!claimed) continue;
      const renewal = setInterval(() => store.renew(task.id, owner), 15000);
      try {
        const noWrites = async (): Promise<never> => { throw new Error('External writes refused in discovery'); };
        const handlers = await liveSpecialistFactory({ policy, operator, github: { head: (...args) => github.head(...args), source: (...args) => github.source(...args), publishCandidate: noWrites, ensureDraft: noWrites }, sonar: null })({ store, run, task: claimed, repository: repo, signal });
        const result = await runOmegaWorkflow({ authorizedWorkflowId: `${operator.workflowId}.discovery`, taskId: task.id, input: task.input,
          directory: privateDirectory(store.directory, `omega/${task.id}`), handlers, signal, operations: store,
          onEvent: event => { store.event(run, claimed, 'Omega SDK', claimed.stage, event.kind, event.step?.status ?? event.kind, [{ kind: 'omega-sdk-event', sha: candidateSha, detail: JSON.stringify({ kind: event.kind, workflowId: event.workflowId, workflowRunId: event.workflowRunId, traceId: event.traceId, checkpointId: event.checkpoint?.id }) }]); } });
        claimed.evidence.push(...Object.values(result.output?.stages ?? {}).flatMap(stage => stage?.evidence ?? []));
        claimed.stage = 'CONTRACT_ANALYZED';
        store.release(claimed, owner, result.output?.status === 'NEEDS_HUMAN_REVIEW' ? 'NEEDS_HUMAN_REVIEW' : 'BLOCKED');
        ids.push(task.id);
      } catch (error) { store.release(claimed, owner, 'BLOCKED'); throw error; }
      finally { clearInterval(renewal); }
    }
    return { runId: run.id, taskIds: ids, qualification: false, mode: 'read-only-discovery' };
  } finally { store.heartbeat(run.id); store.finish(run.id); store.export(run.id); }
}
