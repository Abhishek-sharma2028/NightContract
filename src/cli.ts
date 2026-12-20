import { readFileSync, mkdirSync } from 'node:fs';
import { policySchema } from './policy.ts';
import { loadOperator, comparisonApproved, validateOperatorPolicy } from './operator.ts';
import { privateDirectory } from './isolated-runtime.ts';
import { resolve, relative, isAbsolute } from 'node:path';
import { diagnosticRevision } from './diagnostic.ts';
import { Store } from './store.ts';
import { exportReport, verifyRun } from './reports.ts';
import { contract } from '../reference/contracts.ts';
import { digest } from './contracts.ts';
import { processTask } from './workflow.ts';
import { referenceSpecialists } from './agents.ts';
const command = process.argv[2] ?? 'doctor';
const directory = resolve(process.env.NIGHTCONTRACT_DATA ?? 'runs/local');
const rel = relative(process.cwd(), directory);
if (isAbsolute(rel) || rel === '..' || rel.startsWith('../') || rel.startsWith('..\\')) throw new Error('Data directory must be inside this workspace');
mkdirSync(directory, { recursive: true });
const { inside } = await import('./security.ts'); inside(process.cwd(), directory);
const store = new Store(directory);
try {
  if (command === 'doctor') {
    console.log(JSON.stringify({ node: process.version, nodeSupported: Number(process.versions.node.split('.')[0]) >= 24,
      database: 'SQLite opened', dataDirectory: rel, runtime: 'Local diagnostics only; not qualification-ready',
      blockers: ['Explicit operator approval and effective isolated runtime required for repair', 'Latest wiring requires independent checks; no shell used in this session', 'Live end-to-end repair and exact-SHA Sonar evidence required before qualification', 'No six-hour qualification run claimed; SDK process-kill proof is deterministic integration only'] }, null, 2));
  } else if (command === 'serve') {
    const { serve } = await import('./server.ts');
    await serve(store); // Fastify owns the open database for the server lifetime.
  } else if (command === 'status') {
    console.log(JSON.stringify({ runs: store.runs(), tasks: store.tasks() }, null, 2));
  } else if (command === 'stop') {
    const run = store.runs().find(r => !r.endedAt); if (run) store.stop(run.id);
    console.log(run ? `Stop requested: ${run.id}` : 'No active shift');
  } else if (command === 'report') console.log(exportReport(store));
  else if (command === 'verify') {
    const run = store.runs()[0]; const result = run ? verifyRun(store, run.id) : { valid: false, reasons: ['No run recorded'] };
    console.log(JSON.stringify(result, null, 2)); if (!result.valid) process.exitCode = 1;
  } else if (command === 'diagnostic') {
    // The operator selects the trusted native Git binary; never resolve it through PATH.
    if (process.argv.length !== 5 || process.argv[3] !== '--operator') throw new Error('Use diagnostic --operator <private-config> with an absolute trusted Git executable');
    const revision = diagnosticRevision(loadOperator(process.argv[4]!));
    const run = store.createRun();
    const task = store.discover({ repository: 'authorized/reference', baseSha: revision, candidateSha: revision, before: contract(), after: contract('renamed') });
    store.event(run, task, 'diagnostic', 'DISCOVERED', 'controlled-reference-start', 'not-qualification');
    await processTask(store, run, task.id, referenceSpecialists(store));
    store.heartbeat(run.id); store.finish(run.id); store.export(run.id);
    console.log(JSON.stringify({ runId: run.id, task: store.get(task.id), report: exportReport(store) }, null, 2));
  } else if (command === 'start' || command === 'resume') {
    const options = new Map<string, string>();
    for (let index = 3; index < process.argv.length; index += 2) {
      const key = process.argv[index], value = process.argv[index + 1];
      if (!key || !['--operator', '--run'].includes(key) || !value || value.startsWith('--') || options.has(key)) throw new Error('Use --operator <private-config> and, for resume, --run <exact-run-id>');
      options.set(key, value);
    }
    if (!options.get('--operator') || (command === 'resume' && !options.get('--run')) || (command === 'start' && options.has('--run'))) throw new Error('Explicit operator configuration and exact resume identity required');
    const policy = policySchema.parse(JSON.parse(readFileSync(inside(process.cwd(), process.env.NIGHTCONTRACT_POLICY ?? 'nightcontract.config.json'), 'utf8')));
    const operator = loadOperator(options.get('--operator')!); validateOperatorPolicy(operator, policy);
    if (!process.env.GITHUB_TOKEN) throw new Error('Host GITHUB_TOKEN required for approved repository reads');
    const { GitHub, Sonar } = await import('./integrations.ts');
    const github = new GitHub(process.env.GITHUB_TOKEN, policy.repositories.map(repo => repo.name));
    const controller = new AbortController(), abort = () => controller.abort();
    process.once('SIGINT', abort); process.once('SIGTERM', abort);
    try {
      if (operator.mode === 'discovery') {
        if (command === 'resume') throw new Error('Discovery is a bounded diagnostic, not a resumable qualification shift');
        const { discoverAuthorized } = await import('./discovery.ts');
        const diagnostic = new Store(privateDirectory(store.directory, 'discovery'));
        try { console.log(JSON.stringify(await discoverAuthorized(diagnostic, policy, operator, github, controller.signal), null, 2)); exportReport(diagnostic); }
        finally { diagnostic.close(); }
      } else {
        const { runShift } = await import('./shift.ts');
        const { liveSpecialistFactory } = await import('./live-specialists.ts');
        const sonar = operator.runtime ? new Sonar(process.env.SONAR_TOKEN ?? '', operator.runtime.sonar.project) : null;
        const result = await runShift({ store, policy, authorizedWorkflowId: `${operator.workflowId}.${digest(operator).slice(0, 24)}`, initialCursors: operator.initialCursors,
          resumeRunId: options.get('--run'), signal: controller.signal,
          github: { head: async (repository, branch) => {
            const revision = await github.head(repository, branch), run = store.runs().find(item => !item.endedAt);
            if (run) store.event(run, null, 'Contract Sentinel', 'DISCOVERED', 'repository-check', 'observed', [{ kind: 'remote-head', sha: revision, detail: repository }]);
            return revision;
          }, contract: (...args) => github.contract(...args) },
          approveComparison: async ({ repository, baseSha, candidateSha }) => comparisonApproved(operator, repository.name, baseSha, candidateSha),
          createHandlers: liveSpecialistFactory({ policy, operator, github, sonar }) });
        store.export(result.runId); console.log(JSON.stringify({ ...result, qualification: 'NOT VERIFIED', report: exportReport(store) }, null, 2));
      }
    } finally { process.removeListener('SIGINT', abort); process.removeListener('SIGTERM', abort); }
  } else throw new Error('Unknown command');
} catch (error) { console.error(error instanceof Error ? error.message : 'Command failed'); process.exitCode = 1; }
finally { if (command !== 'serve' || process.exitCode) store.close(); }
