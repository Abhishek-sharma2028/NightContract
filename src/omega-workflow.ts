import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AgentWorkflowRunner, OmegaRuntime, ToolRegistry, defineWorkflow, inputStep, outputStep, tool, toolStep } from '@future-agi/omega-core';
import type { AgentWorkflowCheckpoint, AgentWorkflowRunOutput, AgentWorkflowStreamEvent, JsonObject } from '@future-agi/omega-core';
import type { Evidence, TaskInput } from './model.ts';

export const omegaRoles = ['Contract Sentinel', 'Impact Investigator', 'Repair Engineer', 'Quality Guardian'] as const;
export type OmegaRole = typeof omegaRoles[number];
export type OmegaStageResult = { evidence: Evidence[]; outcome?: 'BLOCKED' | 'NEEDS_HUMAN_REVIEW'; data?: JsonObject };
export type OmegaOutput = { taskId: string; status: 'COMPLETED' | 'BLOCKED' | 'NEEDS_HUMAN_REVIEW'; stages: Partial<Record<OmegaRole, OmegaStageResult>> };
export type OmegaHandlerContext = {
  taskId: string; workflowId: string; role: OmegaRole; idempotencyKey: string;
  input: TaskInput; previous: Readonly<Partial<Record<OmegaRole, OmegaStageResult>>>; signal?: AbortSignal;
};
/** Handlers may call live specialist models, but must return only tool-grounded evidence.
 * Use idempotencyKey in the existing SQLite operation/evidence transaction for external effects.
 * A crash BEFORE a handler result is committed can repeat that handler; no exactly-once claim.
 */
export type OmegaHandlers = Record<OmegaRole, (context: OmegaHandlerContext) => Promise<OmegaStageResult>>;
export type OmegaWorkflowOptions = {
  authorizedWorkflowId: string; taskId: string; input: TaskInput; handlers: OmegaHandlers;
  /** Private directory unique to this task. Caller must serialize executions (e.g. Store lease). */
  directory: string;
  signal?: AbortSignal;
  onEvent?: (event: AgentWorkflowStreamEvent) => void | Promise<void>;
  /** Existing Store.operation/recordOperation adapter; persists ahead of SDK checkpoints. */
  operations?: { operation(key: string): unknown; recordOperation(key: string, result: unknown): void };
};
async function load<T>(path: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(path, 'utf8')) as T; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
}
async function atomic(path: string, value: unknown): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
  await rename(temporary, path);
}
function checkedResult(value: unknown): OmegaStageResult {
  if (!value || typeof value !== 'object') throw new Error('Invalid specialist result');
  const result = value as OmegaStageResult;
  if (!Array.isArray(result.evidence) || result.evidence.some(e => !e || typeof e.kind !== 'string' || typeof e.sha !== 'string' || typeof e.detail !== 'string') ||
      (result.outcome !== undefined && result.outcome !== 'BLOCKED' && result.outcome !== 'NEEDS_HUMAN_REVIEW')) throw new Error('Invalid specialist evidence or outcome');
  return JSON.parse(JSON.stringify(result)) as OmegaStageResult;
}
/** Genuine SDK tool DAG. SDK execution is not a live-model qualification receipt. */
export async function runOmegaWorkflow(options: OmegaWorkflowOptions): Promise<{ run: AgentWorkflowRunOutput; output?: OmegaOutput }> {
  const { authorizedWorkflowId: workflowId, taskId, input, directory, handlers, operations } = options;
  if (!workflowId.trim() || !taskId.trim()) throw new Error('Authorized workflow and task identities required');
  await mkdir(directory, { recursive: true });
  const identity = { workflowId, taskId, input };
  const identityPath = join(directory, 'identity.json');
  const existing = await load<typeof identity>(identityPath);
  if (existing && JSON.stringify(existing) !== JSON.stringify(identity)) throw new Error('Workflow/task/input identity mismatch');
  if (!existing) await atomic(identityPath, identity);
  const results: Partial<Record<OmegaRole, OmegaStageResult>> = {};
  let terminal: OmegaStageResult['outcome'];
  // Read the independent result ledger even when the SDK checkpoint lags a completed tool.
  for (const [index, role] of omegaRoles.entries()) {
    const key = JSON.stringify([workflowId, taskId, role]);
    const saved = operations?.operation(key) ?? await load<OmegaStageResult>(join(directory, `stage-${index}.json`));
    if (saved !== undefined) { results[role] = checkedResult(saved); terminal ??= results[role]?.outcome; }
  }
  const registry = new ToolRegistry();
  const steps = omegaRoles.map((role, index) => {
    const specialist = tool({
      name: `nightcontract_stage_${index}`, description: role,
      inputSchema: { type: 'object', additionalProperties: true },
      execute: async () => {
        if (!terminal && !results[role]) {
          const idempotencyKey = JSON.stringify([workflowId, taskId, role]);
          options.signal?.throwIfAborted();
          const result = checkedResult(await handlers[role]({ taskId, workflowId, role, idempotencyKey, input, previous: structuredClone(results), signal: options.signal }));
          operations?.recordOperation(idempotencyKey, result);
          await atomic(join(directory, `stage-${index}.json`), result);
          results[role] = result; terminal = result.outcome;
        }
        return { taskId, status: terminal ?? 'COMPLETED', stages: results } as unknown as JsonObject;
      }
    });
    registry.register(specialist);
    return toolStep(`specialist-${index}`, specialist, { label: role, arguments: {} });
  });
  const definition = defineWorkflow({ id: workflowId, name: 'NightContract specialists', version: '1',
    steps: [inputStep('input'), ...steps, outputStep('output')], outputNodeId: 'output' });
  const checkpointPath = join(directory, 'checkpoint.json');
  const checkpoint = await load<AgentWorkflowCheckpoint>(checkpointPath);
  const runner = new AgentWorkflowRunner({ runtime: new OmegaRuntime({ tools: registry }), journal: false,
    onEvent: async event => {
      if (event.kind === 'workflow.checkpointed' && event.checkpoint) await atomic(checkpointPath, event.checkpoint);
      await options.onEvent?.(event);
    }
  });
  const run = checkpoint
    ? await runner.resume(definition.workflow, { input: checkpoint.state.input ?? identity as unknown as JsonObject, signal: options.signal }, { checkpoint })
    : await runner.run(definition.workflow, { input: identity as unknown as JsonObject, signal: options.signal });
  // Failed/waiting SDK runs must never masquerade as successful domain output.
  const output: OmegaOutput | undefined = run.status === 'succeeded' ? { taskId, status: terminal ?? 'COMPLETED', stages: structuredClone(results) } : undefined;
  return { run, output };
}
