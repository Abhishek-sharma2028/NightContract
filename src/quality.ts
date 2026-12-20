import type { Evidence } from './model.ts';
export type Gate = { project: string; revision: string; analysisId: string; status: string; url: string };
export const requiredChecks = ['unit', 'consumer', 'integration', 'regression', 'typecheck', 'lint'] as const;
export function verifyCandidate(sha: string, evidence: Evidence[], gate: Gate | null, project = 'Abhishek-sharma2028_NightContract'): { approved: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!/^[a-f0-9]{40}$/.test(sha)) reasons.push('Invalid candidate SHA');
  for (const kind of requiredChecks) if (!evidence.some(e => e.kind === kind && e.sha === sha && e.passed === true && !!e.path)) reasons.push(`Missing candidate-bound ${kind} result`);
  if (!gate || gate.project !== project || gate.revision !== sha || gate.status !== 'OK' || !gate.analysisId) reasons.push('No exact-revision SonarQube pass');
  if (!evidence.some(e => e.kind === 'tirion-diff' && e.sha === sha && e.path)) reasons.push('Missing actual Tirion diff');
  return { approved: reasons.length === 0, reasons };
}
