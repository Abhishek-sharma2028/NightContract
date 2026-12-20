import { inside } from './security.ts';
import { z } from 'zod';
const command = z.object({ executable: z.string().min(1), args: z.array(z.string()).max(100) }).strict();
export const policySchema = z.object({
  repositories: z.array(z.object({ name: z.string().regex(/^[\w.-]+\/[\w.-]+$/), branch: z.string().regex(/^[\w./-]+$/), contract: z.string().regex(/^[\w./-]+\.json$/), localRoot: z.string().min(1), consumerFiles: z.array(z.string()), tests: z.array(command).min(1) }).strict()),
  pollIntervalMs: z.number().int().min(1000).max(3600000), durationMs: z.number().int().min(1000).max(86400000),
  maxAttempts: z.number().int().min(1).max(3), maxTasksPerPoll: z.number().int().min(1).max(100),
  execution: z.object({ isolationLauncher: command, timeoutMs: z.number().int().min(1000).max(900000), maxOutputBytes: z.number().int().min(1024).max(1048576), modelBudget: z.number().positive().max(20) }).strict().nullable()
}).strict();
export type Policy = z.infer<typeof policySchema>;
export function authorized(policy: Policy, repository: string) {
  const repo = policy.repositories.find(r => r.name === repository);
  if (!repo) throw new Error('Repository not allowlisted');
  inside(process.cwd(), repo.localRoot);
  if (repo.contract.split('/').includes('..')) throw new Error('Invalid contract path');
  return repo;
}
