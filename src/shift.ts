import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { realpathSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { AgentWorkflowStreamEvent } from '@future-agi/omega-core';
import { GitHub, ServiceUnavailable } from './integrations.ts';
import { authorized, policySchema } from './policy.ts';
import type { Policy } from './policy.ts';
import { inside, sha } from './security.ts';
import type { Stage, Task } from './model.ts';
import type { Run, Store } from './store.ts';
import { omegaRoles, runOmegaWorkflow } from './omega-workflow.ts';
import type { OmegaHandlers, OmegaRole, OmegaStageResult } from './omega-workflow.ts';

export type ShiftRepository = Policy['repositories'][number];
export type ShiftComparison = { repository: ShiftRepository; baseSha: string; candidateSha: string; signal: AbortSignal };
export type ShiftHandlerFactory = (context: {
  store: Store; run: Run; task: Readonly<Task>; repository: ShiftRepository; signal: AbortSignal;
}) => OmegaHandlers | Promise<OmegaHandlers>;
export type ShiftOptions = {
  store: Store; policy: Policy; authorizedWorkflowId: string;
  /** Read-only GitHub integration. No PR/commit API is exposed to discovery. */
  github: Pick<GitHub, 'head' | 'contract'>;
  /** Required trusted authorization hook, called before fetching either contract. */
  approveComparison: (comparison: ShiftComparison) => Promise<boolean>;
  createHandlers: ShiftHandlerFactory;
  /** Required only for repositories with no durable cursor. Never infer a baseline. */
  initialCursors?: Record<string, string>;
  /** Resume the exact persisted run, deadline, policy and workflow identity. */
  resumeRunId?: string;
  signal?: AbortSignal;
  heartbeatMs?: number;
  onEvent?: (event: AgentWorkflowStreamEvent, task: Readonly<Task>) => void | Promise<void>;
};
export type ShiftResult = { runId: string; reason: 'duration' | 'stopped'; taskIds: string[] };
type RunState = { workflowId: string; policy: string; deadline: number };
type RetryState = { attempts: number; nextAttempt: number };
function remoteRetryDelay(error: unknown): number | undefined {
  if (error instanceof ServiceUnavailable) return error.retryAfterMs;
  if (!(error instanceof Error)) return undefined;
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return 60000;
  const cause = error.cause;
  const code = cause && typeof cause === 'object' && 'code' in cause ? String(cause.code) : '';
  return error instanceof TypeError && /^(ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET)$/.test(code) ? 60000 : undefined;
}
const roleStage: Record<OmegaRole, Stage> = {
  'Contract Sentinel': 'CONTRACT_ANALYZED', 'Impact Investigator': 'FAILURE_REPRODUCED',
  'Repair Engineer': 'REPAIR_APPLIED', 'Quality Guardian': 'QUALITY_GATE_VERIFIED'
};

/** Requests a graceful abort; pending task state and SDK checkpoints remain resumable. */
export function stopShift(store: Store, runId: string): void {
  if (!store.runs().some(run => run.id === runId)) throw new Error('Unknown shift');
  store.stop(runId);
}

/** Runs only when called. Does not wire the CLI, qualify a run, or supply specialist models.
 * State must be on a local, single-host SQLite filesystem. The PID lease has no timeout:
 * a live or inaccessible owner blocks takeover, even if stalled. Dead owners can be resumed.
 * Injected integrations must honor cancellation and use stage keys for external idempotency.
 */
export async function runShift(options: ShiftOptions): Promise<ShiftResult> {
  const { store, github, createHandlers, approveComparison } = options;
  const policy = policySchema.parse(options.policy);
  if (!options.authorizedWorkflowId?.trim() || typeof createHandlers !== 'function' ||
      typeof approveComparison !== 'function' || typeof github?.head !== 'function' || typeof github?.contract !== 'function') {
    throw new Error('Live workflow, GitHub and comparison-approval integrations required');
  }
  if (!policy.execution || !policy.repositories.length) throw new Error('Live execution policy required');
  const heartbeatMs = options.heartbeatMs ?? 1000;
  if (!Number.isInteger(heartbeatMs) || heartbeatMs < 100 || heartbeatMs > 10000) throw new Error('Invalid heartbeat interval');
  for (const repo of policy.repositories) authorized(policy, repo.name);
  if (new Set(policy.repositories.map(repo => repo.name)).size !== policy.repositories.length) throw new Error('Duplicate repository policy');
  store.db.exec(`CREATE TABLE IF NOT EXISTS nightcontract_shift_lock(id INTEGER PRIMARY KEY CHECK(id=1), owner TEXT NOT NULL, pid INTEGER NOT NULL, host TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS nightcontract_shift_state(key TEXT PRIMARY KEY, body TEXT NOT NULL);`);
  const owner = randomUUID();
  const read = <T>(key: string): T | undefined => {
    const row = store.db.prepare('SELECT body FROM nightcontract_shift_state WHERE key=?').get(key);
    return row ? JSON.parse(String(row.body)) as T : undefined;
  };
  const write = (key: string, value: unknown) => {
    store.db.prepare('INSERT OR REPLACE INTO nightcontract_shift_state VALUES(?,?)').run(key, JSON.stringify(value));
  };
  const assertOwner = () => {
    if (store.db.prepare('SELECT owner FROM nightcontract_shift_lock WHERE id=1').get()?.owner !== owner) throw new Error('Shift ownership lost');
  };
  // The liveness test and replacement are inside the same SQLite write transaction.
  store.transaction(() => {
    const lock = store.db.prepare('SELECT * FROM nightcontract_shift_lock WHERE id=1').get();
    if (lock) {
      if (lock.host !== hostname()) throw new Error('Cross-host shift takeover refused');
      let alive = true;
      try { process.kill(Number(lock.pid), 0); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ESRCH') alive = false; }
      if (alive) throw new Error('Another shift runner owns this store');
    }
    store.db.prepare('INSERT OR REPLACE INTO nightcontract_shift_lock VALUES(1,?,?,?)').run(owner, process.pid, hostname());
  });
  const controller = new AbortController();
  const signal = options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal;
  let run: Run | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let durationTimer: ReturnType<typeof setTimeout> | undefined;
  let heartbeatError: unknown;
  let activeTask: Task | undefined;
  const taskIds = new Set<string>();
  try {
    const policyIdentity = JSON.stringify(policy);
    const state = store.transaction(() => {
      assertOwner();
      let saved: RunState;
      if (options.resumeRunId) {
        run = store.runs().find(candidate => candidate.id === options.resumeRunId);
        const previous = read<RunState>(`run:${options.resumeRunId}`);
        if (!run || !previous || previous.deadline <= Date.now()) throw new Error('No resumable live shift within its original duration');
        if (previous.policy !== policyIdentity || previous.workflowId !== options.authorizedWorkflowId) throw new Error('Resume policy/workflow mismatch');
        if (store.runs().some(candidate => candidate.id !== run!.id && !candidate.endedAt)) throw new Error('Another unfinished run exists');
        // An explicit resume may clear a graceful stop, but never extends the original deadline.
        store.db.prepare('UPDATE runs SET stop=0,endedAt=NULL WHERE id=?').run(run.id);
        run.stop = 0; run.endedAt = null;
        saved = previous;
      } else {
        if (store.runs().some(candidate => !candidate.endedAt)) throw new Error('Unfinished run requires explicit resume');
        run = store.createRun();
        saved = { workflowId: options.authorizedWorkflowId, policy: policyIdentity, deadline: Date.now() + policy.durationMs };
        write(`run:${run.id}`, saved);
      }
      for (const repo of policy.repositories) {
        const identityKey = `repository:${repo.name}`;
        const identity = JSON.stringify(repo);
        const prior = read<string>(identityKey);
        if (prior && prior !== identity) throw new Error('Repository configuration differs from durable cursor');
        if (!store.cursor(repo.name)) {
          const baseline = options.initialCursors?.[repo.name];
          if (!baseline) throw new Error(`Explicit initial cursor required: ${repo.name}`);
          store.setCursor(repo.name, sha(baseline));
        }
        write(identityKey, identity);
      }
      return saved;
    });
    const currentRun = run!;
    for (const event of store.events(currentRun.id)) { if (event.taskId) taskIds.add(event.taskId); }
    const check = () => {
      assertOwner();
      if (heartbeatError) throw heartbeatError;
      if (Date.now() >= state.deadline || store.runs().find(candidate => candidate.id === currentRun.id)?.stop) controller.abort();
      signal.throwIfAborted();
    };
    heartbeat = setInterval(() => {
      try {
        assertOwner(); store.heartbeat(currentRun.id);
        if (activeTask && !store.renew(activeTask.id, owner, 60000)) throw new Error('Task lease lost');
        if (Date.now() >= state.deadline || store.runs().find(candidate => candidate.id === currentRun.id)?.stop) controller.abort();
      } catch (error) { heartbeatError = error; controller.abort(); }
    }, heartbeatMs);
    durationTimer = setTimeout(() => controller.abort(), Math.max(1, state.deadline - Date.now()));
    store.heartbeat(currentRun.id);
    const defer = (attempts: number, remoteDelay = 0) => Date.now() + Math.max(
      Math.min(60000 * 2 ** Math.min(attempts - 1, 6), 3600000), Math.min(Math.max(0, remoteDelay), 3600000));
    const discover = async (repo: ShiftRepository) => {
      const retryKey = `remote:${repo.name}`;
      const retry = read<RetryState>(retryKey) ?? { attempts: 0, nextAttempt: 0 };
      if (retry.nextAttempt > Date.now()) return;
      try {
        check();
        const baseSha = sha(store.cursor(repo.name)!);
        const candidateSha = sha(await github.head(repo.name, repo.branch));
        check();
        if (baseSha !== candidateSha) {
          if (!await approveComparison({ repository: repo, baseSha, candidateSha, signal })) {
            check();
            store.event(currentRun, null, 'scheduler', 'DISCOVERED', 'comparison-not-approved', 'BLOCKED');
            return;
          }
          check();
          const before = await github.contract(repo.name, repo.contract, baseSha);
          check();
          const after = await github.contract(repo.name, repo.contract, candidateSha);
          check();
          store.transaction(() => {
            assertOwner();
            const task = store.discover({ repository: repo.name, baseSha, candidateSha, before, after });
            write(`approval:${task.id}`, JSON.stringify(task.input));
            store.setCursor(repo.name, candidateSha);
            taskIds.add(task.id);
          });
        }
        write(retryKey, { attempts: 0, nextAttempt: 0 });
      } catch (error) {
        if (signal.aborted) throw error;
        // Malformed revisions, policy errors and rejected ownership never become remote retries.
        const delay = remoteRetryDelay(error);
        if (delay === undefined) throw error;
        retry.attempts++; retry.nextAttempt = defer(retry.attempts, delay);
        write(retryKey, retry);
        store.event(currentRun, null, 'scheduler', 'DISCOVERED', 'remote-unavailable', 'RETRY_PENDING',
          [{ kind: 'remote-retry', sha: store.cursor(repo.name)!, detail: JSON.stringify({ repository: repo.name, ...retry }) }]);
      }
    };
    const execute = async (candidate: Task, repo: ShiftRepository) => {
      if (read<string>(`approval:${candidate.id}`) !== JSON.stringify(candidate.input)) throw new Error('Task lacks persisted approved comparison');
      const task = store.claim(candidate.id, owner, 60000);
      if (!task) return;
      activeTask = task; taskIds.add(task.id);
      let remoteDelay = 0;
      const assertTask = () => {
        assertOwner();
        const live = store.get(task.id);
        if (live?.leaseOwner !== owner || live.leaseUntil <= Date.now()) throw new Error('Task ownership lost');
      };
      try {
        check();
        const supplied = await createHandlers({ store, run: currentRun, task: structuredClone(task), repository: repo, signal });
        check(); assertTask();
        if (!supplied || omegaRoles.some(role => typeof supplied[role] !== 'function')) throw new Error('All four live specialist handlers required');
        const wrap = (role: OmegaRole): OmegaHandlers[OmegaRole] => async context => {
          check(); assertTask();
          try { return await supplied[role](context); }
          catch (error) { remoteDelay = remoteRetryDelay(error) ?? 0; throw error; }
        };
        const handlers: OmegaHandlers = {
          'Contract Sentinel': wrap('Contract Sentinel'), 'Impact Investigator': wrap('Impact Investigator'),
          'Repair Engineer': wrap('Repair Engineer'), 'Quality Guardian': wrap('Quality Guardian')
        };
        if (!/^[a-f0-9]{64}$/.test(task.id)) throw new Error('Invalid durable task identity');
        const root = realpathSync(store.directory);
        const omegaDirectory = join(root, 'omega');
        await mkdir(omegaDirectory, { recursive: true });
        inside(root, omegaDirectory);
        const directory = join(omegaDirectory, task.id);
        await mkdir(directory, { recursive: true });
        inside(root, directory);
        const result = await runOmegaWorkflow({ authorizedWorkflowId: options.authorizedWorkflowId,
          taskId: task.id, input: task.input, directory, handlers, signal,
          operations: {
            operation: key => { assertTask(); return store.operation(key); },
            recordOperation: (key, value) => {
              const committed = store.transaction(() => {
                assertTask();
                if (store.operation(key) !== undefined) return undefined;
                const role = omegaRoles.find(candidateRole => JSON.stringify([options.authorizedWorkflowId, task.id, candidateRole]) === key);
                if (!role) throw new Error('Unknown specialist operation');
                const stageResult = value as OmegaStageResult; // validated by runOmegaWorkflow before this callback
                const updated = { ...task, stage: roleStage[role], evidence: [...task.evidence, ...stageResult.evidence] };
                store.save(updated, owner); store.recordOperation(key, value);
                store.event(currentRun, updated, role, updated.stage, 'omega-stage-committed', stageResult.outcome ?? 'completed', stageResult.evidence);
                return updated;
              });
              if (committed) Object.assign(task, committed);
            }
          },
          onEvent: async event => {
            assertTask();
            // Only genuine delivered SDK identities; no synthesized SDK receipts or qualification flags.
            store.event(currentRun, task, 'Omega SDK', task.stage, event.kind, event.step?.status ?? event.kind, [{
              kind: 'omega-sdk-event', sha: task.input.candidateSha,
              detail: JSON.stringify({ kind: event.kind, timestamp: event.timestamp, workflowId: event.workflowId,
                workflowRunId: event.workflowRunId, traceId: event.traceId, nodeId: event.nodeId,
                superstep: event.superstep, checkpointId: event.checkpoint?.id, attempt: event.attempt })
            }]);
            await options.onEvent?.(event, structuredClone(task));
          }
        });
        assertTask();
        if (!result.output) throw new Error('Omega execution did not return successful domain output');
        if (result.output.status === 'COMPLETED') task.stage = 'COMPLETED';
        store.release(task, owner, result.output.status);
      } catch (error) {
        assertTask();
        if (!signal.aborted) {
          task.attempts++;
          task.nextAttempt = defer(task.attempts, remoteDelay || remoteRetryDelay(error) || 0);
        }
        const status = !signal.aborted && task.attempts >= policy.maxAttempts ? 'FAILED' : 'RETRY_PENDING';
        // Do not persist model/transport exception messages, credentials, or fabricated evidence.
        store.event(currentRun, task, 'scheduler', task.stage, signal.aborted ? 'interrupted' : 'execution-failed', status);
        store.release(task, owner, status);
        if (signal.aborted) throw error;
      } finally { activeTask = undefined; }
    };
    try {
      while (true) {
        check();
        for (const repo of policy.repositories) { check(); await discover(repo); }
        const eligible = store.tasks().filter(task => policy.repositories.some(repo => repo.name === task.input.repository) &&
          ['QUEUED', 'RUNNING', 'RETRY_PENDING'].includes(task.status) && task.nextAttempt <= Date.now() && task.leaseUntil <= Date.now());
        // Oldest first avoids starving recovered tasks when a source remains busy.
        for (const task of eligible.reverse().slice(0, policy.maxTasksPerPoll)) {
          check();
          await execute(task, authorized(policy, task.input.repository));
        }
        await sleep(Math.min(policy.pollIntervalMs, Math.max(1, state.deadline - Date.now())), undefined, { signal });
      }
    } catch (error) { if (!signal.aborted) throw error; }
    if (heartbeatError) throw heartbeatError;
    assertOwner();
    store.heartbeat(currentRun.id); store.finish(currentRun.id);
    return { runId: currentRun.id, reason: Date.now() >= state.deadline ? 'duration' : 'stopped', taskIds: [...taskIds] };
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    if (durationTimer) clearTimeout(durationTimer);
    controller.abort();
    store.db.prepare('DELETE FROM nightcontract_shift_lock WHERE id=1 AND owner=?').run(owner);
  }
}
