import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runOmegaWorkflow, omegaRoles } from '../src/omega-workflow.ts';
import type { OmegaHandlers } from '../src/omega-workflow.ts';
const directory = process.argv[2]!;
const mode = process.argv[3]!;
const handler: OmegaHandlers['Contract Sentinel'] = async ({ role }) => {
  const index = omegaRoles.indexOf(role);
  await appendFile(join(directory, `calls-${index}`), 'called\n');
  if (index === 1 && mode === 'interrupt') {
    await writeFile(join(directory, 'interrupted'), 'ready');
    await new Promise<void>(() => { setInterval(() => {}, 1000); });
  }
  return { evidence: [{ kind: 'deterministic-test', sha: 'b'.repeat(40), detail: role }], data: { substantive: true } };
};
const handlers: OmegaHandlers = {
  'Contract Sentinel': handler, 'Impact Investigator': handler,
  'Repair Engineer': handler, 'Quality Guardian': handler
};
try {
  const result = await runOmegaWorkflow({ authorizedWorkflowId: 'authorized-test', taskId: 'same-task',
    input: { repository: 'local/test', baseSha: 'a'.repeat(40), candidateSha: 'b'.repeat(40), before: {}, after: {} },
    directory, handlers });
  await writeFile(join(directory, 'result.json'), JSON.stringify(result));
  if (result.run.status !== 'succeeded') process.exitCode = 1;
} catch { process.exitCode = 1; }
