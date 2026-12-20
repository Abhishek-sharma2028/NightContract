import { writeFileSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { compareContracts, digest, object } from './contracts.ts';
import { passed, failedNormally } from './execution.ts';
import { createIsolatedRunner, privateDirectory } from './isolated-runtime.ts';
import type { IsolatedRunner } from './isolated-runtime.ts';
import { worktreeManager } from './worktrees.ts';
import { repairWithTirionCli } from './tirion-cli.ts';
import { inside } from './security.ts';
import { HttpFailure } from './integrations.ts';
import type { OmegaHandlers, OmegaStageResult } from './omega-workflow.ts';
import type { ShiftHandlerFactory } from './shift.ts';
import type { Policy } from './policy.ts';
import type { Operator } from './operator.ts';
import { comparisonApproved } from './operator.ts';
import type { GitHub, Sonar, CandidateCommit, CandidateSource } from './integrations.ts';
import { verifyCandidate, requiredChecks } from './quality.ts';
import type { Evidence } from './model.ts';
export type LiveDependencies = {
  policy: Policy; operator: Operator;
  github: Pick<GitHub, 'source' | 'publishCandidate' | 'ensureDraft' | 'head'>;
  sonar: Pick<Sonar, 'gate'> | null;
  /** Test injection only. CLI always constructs the verified launcher and native adapter. */
  runner?: IsolatedRunner; repair?: typeof repairWithTirionCli;
};
type RepairArtifact = { commit: CandidateCommit; files: CandidateSource[]; diff: Evidence };
export function liveSpecialistFactory(dependencies: LiveDependencies): ShiftHandlerFactory {
  const { policy, operator, github, sonar } = dependencies;
  return async ({ store, run, task, repository, signal }) => {
    if (!comparisonApproved(operator, repository.name, task.input.baseSha, task.input.candidateSha)) throw new Error('Task comparison no longer operator-approved');
    const runtime = operator.runtime, config = runtime?.repositories.find(r => r.name === repository.name);
    const directory = privateDirectory(store.directory, `evidence/${task.id}`);
    const artifact = (kind: string, revision: string, value: unknown, detail: string, success?: boolean): Evidence => {
      const file = join(directory, `${kind}-${digest(value)}.json`);
      writeFileSync(file, JSON.stringify(value, null, 2), { mode: 0o600 });
      return { kind, sha: revision, path: relative(store.directory, file).replaceAll('\\', '/'), detail, ...(success === undefined ? {} : { passed: success }) };
    };
    const blocked = (detail: string, evidence: Evidence[] = []): OmegaStageResult => ({ outcome: 'BLOCKED', evidence: [...evidence, { kind: 'prerequisite', sha: task.input.candidateSha, detail }] });
    const initialize = () => {
      if (!runtime || !config || !policy.execution) throw new Error('Isolated repair prerequisites missing');
      const runner = dependencies.runner ?? createIsolatedRunner(policy, operator);
      return { runner, trees: worktreeManager(runner, runtime.gitExecutable, repository, task) };
    };
    const allChecks = async (workspace: string, revision: string): Promise<Evidence[]> => {
      if (!config) throw new Error('Independent checks missing');
      const { runner, trees } = initialize(), evidence: Evidence[] = [];
      for (const kind of requiredChecks) {
        signal.throwIfAborted();
        const index = config.checks.find(check => check.kind === kind)?.commandIndex;
        const command = index === undefined ? undefined : repository.tests[index];
        if (!command) throw new Error('Independent check command missing');
        await trees.clean(workspace, revision, signal);
        const result = await runner.run(command, workspace, revision, signal);
        await trees.clean(workspace, revision, signal);
        evidence.push(artifact(kind, revision, { revision, command, result }, `Independent ${kind} at exact candidate revision`, passed(result)));
        if (!passed(result)) break;
      }
      return evidence;
    };
    const handlers: OmegaHandlers = {
      'Contract Sentinel': async () => {
        const findings = compareContracts(task.input.before, task.input.after);
        store.recordOperation(`live-findings:${task.id}`, findings);
        const evidence = [artifact('contract-comparison', task.input.candidateSha, { before: task.input.before, after: task.input.after, findings }, 'Immutable approved contract snapshots compared')];
        if (!findings.some(f => f.severity === 'breaking') || findings.some(f => f.severity === 'review')) return { evidence, outcome: 'NEEDS_HUMAN_REVIEW', data: { classification: findings.length ? 'review' : 'compatible' } };
        return { evidence };
      },
      'Impact Investigator': async () => {
        const findings = compareContracts(task.input.before, task.input.after);
        const endpoints = Object.keys(object(object(task.input.before).paths)).filter(path => findings.some(f => f.location.includes(` ${path}`)));
        const references: { file: string; revision: string; blobSha: string; line: number; endpoint: string }[] = [];
        for (const file of repository.consumerFiles) {
          signal.throwIfAborted();
          const source = await github.source(repository.name, file, task.input.candidateSha);
          const lines = source.content.split('\n');
          for (const endpoint of endpoints) lines.forEach((line, index) => { if (line.includes(endpoint)) references.push({ file, revision: task.input.candidateSha, blobSha: source.blobSha, line: index + 1, endpoint }); });
        }
        const evidence = [artifact('consumer-reference', task.input.candidateSha, references, 'Literal endpoint references at the approved immutable revision; no inferred transitive impact')];
        if (!references.length) return { evidence, outcome: 'NEEDS_HUMAN_REVIEW' };
        if (operator.mode === 'discovery' || !runtime || !config || !policy.execution) return blocked('Discovery/classification only: no isolated test runtime; qualification is not authorized', evidence);
        const { runner, trees } = initialize();
        const baseline = await trees.prepare('baseline', task.input.baseSha, signal), changed = await trees.prepare('changed', task.input.candidateSha, signal);
        const index = config.checks.find(check => check.kind === 'consumer')?.commandIndex;
        const command = index === undefined ? undefined : repository.tests[index];
        if (!command) return blocked('Independent consumer command missing', evidence);
        await trees.clean(baseline, task.input.baseSha, signal); await trees.clean(changed, task.input.candidateSha, signal);
        const before = await runner.run(command, baseline, task.input.baseSha, signal);
        await trees.clean(baseline, task.input.baseSha, signal);
        const after = await runner.run(command, changed, task.input.candidateSha, signal);
        await trees.clean(changed, task.input.candidateSha, signal);
        const reproduced = passed(before) && failedNormally(after) && `${after.stdout}\n${after.stderr}`.includes(config.consumerFailureMarker);
        evidence.push(artifact('consumer-reproduction', task.input.candidateSha, { command, baseSha: task.input.baseSha, candidateSha: task.input.candidateSha, before, after }, 'Baseline must pass and changed consumer must fail its configured compatibility assertion', reproduced));
        return reproduced ? { evidence } : { evidence, outcome: 'NEEDS_HUMAN_REVIEW' };
      },
      'Repair Engineer': async () => {
        if (operator.mode !== 'repair' || !runtime || !config || !policy.execution) return blocked('Repair not authorized');
        const key = `live-repair:${task.id}`, saved = store.operation(key) as RepairArtifact | undefined;
        const { trees } = initialize();
        if (saved) { const path = await trees.prepare('repair', saved.commit.revision, signal); await trees.clean(path, saved.commit.revision, signal); return { evidence: [saved.diff], data: { revision: saved.commit.revision } }; }
        if (store.operation(`${key}:started`)) return blocked('Interrupted repair without a committed receipt; reconcile the isolated worktree manually, do not repeat model edits');
        const path = await trees.prepare('repair', task.input.candidateSha, signal); await trees.clean(path, task.input.candidateSha, signal);
        store.recordOperation(`${key}:started`, { candidateSha: task.input.candidateSha, at: new Date().toISOString() });
        const repair = await (dependencies.repair ?? repairWithTirionCli)({ taskId: task.id, candidateSha: task.input.candidateSha, workspace: path, maxAttempts: policy.maxAttempts, modelBudget: policy.execution.modelBudget,
          failureEvidence: [JSON.stringify(compareContracts(task.input.before, task.input.after)).slice(0, 4096), `Independent consumer failed: ${config.consumerFailureMarker}`] },
          { ...runtime.tirion, authorizedWorkspaceRoot: path, attempt: Math.min(task.attempts + 1, policy.maxAttempts) }, signal);
        if (repair.status !== 'completed') return blocked(`Native Tirion adapter did not complete: ${repair.reason}`);
        const files = await trees.changes(path, config.editableFiles, signal);
        const diffText = await trees.git(path, task.input.candidateSha, ['diff', 'HEAD', '--', ...files.map(file => file.path)], signal);
        const revision = await trees.commit(path, files.map(file => file.path), signal), commit = await trees.describe(path, signal);
        const diff = artifact('tirion-diff', revision, { originalSha: task.input.candidateSha, revision, diff: diffText, adapter: repair }, 'Actual Tirion diff; adapter success alone is not verification');
        store.recordOperation(key, { commit, files, diff } satisfies RepairArtifact);
        return { evidence: [diff], data: { revision } };
      },
      'Quality Guardian': async () => {
        const repair = store.operation(`live-repair:${task.id}`) as RepairArtifact | undefined;
        if (!repair || !runtime || !config) return blocked('No actual repair commit/receipt');
        const { trees } = initialize();
        const path = await trees.prepare('verify', repair.commit.revision, signal);
        const testKey = `live-tests:${task.id}:${repair.commit.revision}`;
        const cached = store.operation(testKey) as Evidence[] | undefined;
        if (cached) for (const check of cached) {
          const data: unknown = JSON.parse(readFileSync(inside(store.directory, check.path ?? ''), 'utf8'));
          if (!check.path?.endsWith(`${check.kind}-${digest(data)}.json`) || object(data).revision !== repair.commit.revision) throw new Error('Independent test artifact identity mismatch');
        }
        const evidence = cached ? [...cached] : await allChecks(path, repair.commit.revision);
        if (!cached) store.recordOperation(testKey, evidence);
        if (evidence.length !== requiredChecks.length || evidence.some(e => e.passed !== true)) return blocked('Independent candidate checks failed; draft publication refused', evidence);
        if (!operator.allowExternalWrites) return blocked('Candidate tests passed, but external writes are not operator-authorized', evidence);
        if (await github.head(repository.name, repository.branch) !== task.input.candidateSha) return blocked('Target branch advanced after approved comparison; rebase/review required', evidence);
        const branch = `nightcontract/${task.id.slice(0, 16)}`;
        await github.publishCandidate(repository.name, branch, repair.commit, repair.files);
        const pr = await github.ensureDraft(repository.name, branch, repository.branch, task.id, `Task ${task.id}\n\nCandidate ${repair.commit.revision}\n\nIndependent checks passed. SonarQube exact-SHA verification PENDING. Human review required. Never auto-merge.`, repair.commit.revision);
        store.recordOperation(`live-published:${task.id}`, { ...pr, revision: repair.commit.revision, branch });
        evidence.push(artifact('pull-request', repair.commit.revision, pr, 'Actual reconciled draft PR; not approval'));
        if (!sonar) return blocked('Draft remains pending: Sonar credentials/access unavailable', evidence);
        const deadline = Date.now() + runtime.sonar.timeoutMs;
        do {
          signal.throwIfAborted();
          let gate;
          try { gate = await sonar.gate(repair.commit.revision, runtime.sonar.pullRequestAnalysis ? pr.number : undefined); }
          catch (error) { if (error instanceof HttpFailure) return blocked('Sonar analysis access or capability unavailable; draft remains pending', evidence); throw error; }
          if (gate) {
            const decision = verifyCandidate(repair.commit.revision, [...evidence, repair.diff], gate, runtime.sonar.project);
            evidence.push(artifact('sonar-analysis', repair.commit.revision, gate, `Exact analysis ${gate.analysisId}: ${gate.status}`, decision.approved));
            if (!decision.approved) return blocked('Exact candidate Sonar gate did not pass; draft remains pending', evidence);
            if (await github.head(repository.name, branch) !== repair.commit.revision || await github.head(repository.name, repository.branch) !== task.input.candidateSha) return blocked('Remote candidate/base changed while awaiting Sonar; human reconciliation required', evidence);
            store.recordOperation(`live-quality:${task.id}`, { revision: repair.commit.revision, gate, evidence: [...evidence, repair.diff], project: runtime.sonar.project, pullRequest: pr, humanApproval: 'PENDING' });
            return { evidence, data: { revision: repair.commit.revision, pullRequest: pr.url, humanApproval: 'PENDING' } };
          }
          if (Date.now() >= deadline) break;
          await sleep(Math.min(runtime.sonar.pollIntervalMs, deadline - Date.now()), undefined, { signal });
        } while (Date.now() <= deadline);
        store.event(run, null, 'Quality Guardian', 'TESTS_VERIFIED', 'candidate-awaiting-sonar', 'BLOCKED');
        return blocked('No exact candidate analysis within poll deadline. Draft stays pending; unrelated main analysis is never used.', evidence);
      }
    };
    return handlers;
  };
}
