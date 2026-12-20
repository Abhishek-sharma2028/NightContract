import { policySchema } from '../src/policy.ts';
import { operatorSchema } from '../src/operator.ts';
import { requiredChecks } from '../src/quality.ts';
import { input } from './helpers.ts';

/** Explicit test configuration, not an effective isolation or remote-service attestation. */
export function runtimeFixture(root: string) {
  const policy = policySchema.parse({ repositories: [{ name: input.repository, branch: 'main', contract: 'openapi.json', localRoot: root,
    consumerFiles: ['src/consumer.ts'], tests: requiredChecks.map(kind => ({ executable: process.execPath, args: [kind] })) }],
    pollIntervalMs: 1000, durationMs: 1000, maxAttempts: 1, maxTasksPerPoll: 1,
    execution: { isolationLauncher: { executable: process.execPath, args: [] }, timeoutMs: 1000, maxOutputBytes: 4096, modelBudget: 1 } });
  const operator = operatorSchema.parse({ workflowId: 'fixture-only', mode: 'repair', allowExternalWrites: false,
    initialCursors: { [input.repository]: input.baseSha }, approvals: [{ repository: input.repository, baseSha: input.baseSha, candidateSha: input.candidateSha }],
    runtime: { launcherSha256: '0'.repeat(64), launcherFiles: [], gitExecutable: process.execPath,
      tirion: { executable: process.execPath, timeoutSeconds: 1, maxModelRequests: 1 },
      repositories: [{ name: input.repository, editableFiles: ['src/consumer.ts'], checks: requiredChecks.map((kind, commandIndex) => ({ kind, commandIndex })), consumerFailureMarker: 'fixture consumer mismatch' }],
      sonar: { project: 'fixture-only', analysisMode: 'ci', pullRequestAnalysis: true, pollIntervalMs: 1000, timeoutMs: 1000 } } });
  return { policy, operator };
}
