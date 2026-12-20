import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { inside } from './security.ts';
import { requiredChecks } from './quality.ts';
import type { Policy } from './policy.ts';
const revision = z.string().regex(/^[a-f0-9]{40}$/);
const absolute = z.string().refine(isAbsolute, 'Absolute operator-owned path required');
const check = z.object({ kind: z.enum(requiredChecks), commandIndex: z.number().int().nonnegative() }).strict();
export const operatorSchema = z.object({
  workflowId: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
  mode: z.enum(['discovery', 'repair']),
  allowExternalWrites: z.boolean().default(false),
  initialCursors: z.record(z.string(), revision),
  approvals: z.array(z.object({ repository: z.string(), baseSha: revision, candidateSha: revision }).strict()),
  runtime: z.object({
    launcherSha256: z.string().regex(/^[a-f0-9]{64}$/),
    // Pin interpreter-loaded scripts as well as the native launcher when applicable.
    launcherFiles: z.array(z.object({ path: absolute, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict()),
    gitExecutable: absolute,
    tirion: z.object({ executable: absolute, trustedHome: absolute.optional(), buildProviderProfile: z.string().optional(), buildBaseModel: z.string().optional(), timeoutSeconds: z.number().int().min(1).max(900), maxModelRequests: z.number().int().min(1).max(20) }).strict(),
    repositories: z.array(z.object({ name: z.string(), editableFiles: z.array(z.string().regex(/^src\/[A-Za-z0-9_./-]+$/)).min(1), checks: z.array(check).min(6), consumerFailureMarker: z.string().min(8).max(200) }).strict()),
    sonar: z.object({ project: z.string().regex(/^[\w.:-]+$/), analysisMode: z.enum(['automatic', 'ci']), pullRequestAnalysis: z.boolean(), pollIntervalMs: z.number().int().min(1000).max(60000), timeoutMs: z.number().int().min(1000).max(900000) }).strict()
  }).strict().nullable()
}).strict().superRefine((value, ctx) => {
  if (value.mode === 'repair' && !value.runtime) ctx.addIssue({ code: 'custom', message: 'Repair mode requires an isolated runtime' });
  if (value.mode === 'discovery' && value.allowExternalWrites) ctx.addIssue({ code: 'custom', message: 'Discovery cannot authorize external writes' });
  if (value.runtime) for (const repo of value.runtime.repositories) {
    if (repo.checks.length !== requiredChecks.length || new Set(repo.checks.map(c => c.kind)).size !== requiredChecks.length || new Set(repo.checks.map(c => c.commandIndex)).size !== requiredChecks.length) ctx.addIssue({ code: 'custom', message: 'Every independent check kind is required exactly once' });
    if (repo.editableFiles.some(path => path.split('/').includes('..') || /(?:auth|security|permission|policy|credential)/i.test(path))) ctx.addIssue({ code: 'custom', message: 'Protected edit path refused' });
  }
});
export type Operator = z.infer<typeof operatorSchema>;
export function loadOperator(path: string): Operator { return operatorSchema.parse(JSON.parse(readFileSync(inside(process.cwd(), path), 'utf8'))); }
export function comparisonApproved(operator: Operator, repository: string, baseSha: string, candidateSha: string): boolean {
  return baseSha !== candidateSha && operator.approvals.some(a => a.repository === repository && a.baseSha === baseSha && a.candidateSha === candidateSha);
}
export function validateOperatorPolicy(operator: Operator, policy: Policy): void {
  const allowed = new Set(policy.repositories.map(repo => repo.name));
  if (!allowed.size || operator.approvals.some(a => !allowed.has(a.repository)) || Object.keys(operator.initialCursors).some(name => !allowed.has(name))) throw new Error('Operator configuration is outside the repository allowlist');
  if (new Set(operator.runtime?.repositories.map(repo => repo.name)).size !== (operator.runtime?.repositories.length ?? 0)) throw new Error('Duplicate runtime repository');
  if (operator.mode === 'repair' && (!policy.execution || policy.repositories.some(repo => !operator.runtime?.repositories.some(r => r.name === repo.name)))) throw new Error('Repair mode requires execution policy and every repository runtime');
  for (const configured of operator.runtime?.repositories ?? []) {
    const repo = policy.repositories.find(r => r.name === configured.name);
    if (!repo || configured.checks.some(c => !repo.tests[c.commandIndex])) throw new Error('Invalid repository/check command binding');
  }
}
