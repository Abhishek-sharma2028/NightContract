import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Store } from './store.ts';
import { inside } from './security.ts';
import { repairVerification } from './repair-evidence.ts';
export function morningReport(store: Store, runId?: string) {
  const run = runId ? store.runs().find(r => r.id === runId) : store.runs()[0];
  const events = run ? store.events(run.id) : [];
  const taskIds = new Set(events.map(e => e.taskId).filter(Boolean));
  const tasks = store.tasks().filter(t => taskIds.has(t.id));
  return { title: "Good Morning — Here's What NightContract Did While You Slept.", generatedAt: new Date().toISOString(), run: run ?? null,
    elapsedMs: run ? Date.parse(run.endedAt ?? run.heartbeat) - Date.parse(run.startedAt) : 0,
    qualification: 'NOT VERIFIED', repositoryChecks: events.filter(e => e.action === 'repository-check').length,
    findings: tasks.reduce((n, t) => n + t.findings.length, 0), repairsAttempted: tasks.filter(task => !!store.operation(`live-repair:${task.id}:started`)).length,
    verifiedRepairs: tasks.filter(task => !!repairVerification(store, task.id)).length,
    recoveries: events.filter(e => e.action === 'recovery').length,
    sonar: tasks.some(task => !!repairVerification(store, task.id)) ? 'Exact-candidate Sonar evidence available; human approval pending' : 'No artifact-backed candidate Sonar pass recorded', modelUsage: null, modelCost: null,
    estimatedTimeSaved: { minutes: null, methodology: 'Not estimated until measured against a documented manual baseline' },
    priorities: tasks.filter(t => t.status !== 'COMPLETED').map(t => ({ taskId: t.id, status: t.status, stage: t.stage })), tasks, events };
}
export function reportMarkdown(report: ReturnType<typeof morningReport>): string {
  return `# ${report.title}\n\nRun: ${report.run?.id ?? 'No run'}\n\nQualification: ${report.qualification}\n\nObserved runtime: ${report.elapsedMs} ms\n\nRepository checks: ${report.repositoryChecks}\nFindings: ${report.findings}\nRepairs applied: ${report.repairsAttempted}\nVerified repairs: ${report.verifiedRepairs}\nRecoveries: ${report.recoveries}\n\nSonarQube: ${report.sonar}\n\nModel usage/cost: unavailable. Time saved: not estimated.\n\n## Human review\n${report.priorities.map(p => `- ${p.taskId}: ${p.status} at ${p.stage}`).join('\n') || '- No recorded tasks'}\n`;
}
export function exportReport(store: Store): string {
  const report = morningReport(store), name = `report-${report.run?.id ?? 'empty'}`;
  writeFileSync(join(store.directory, `${name}.json`), JSON.stringify(report, null, 2));
  writeFileSync(join(store.directory, `${name}.md`), reportMarkdown(report));
  return name;
}
export function certificate(store: Store, taskId: string) {
  const task = store.get(taskId); if (!task) throw new Error('Task not found');
  const events = store.events().filter(e => e.taskId === taskId);
  const verification = repairVerification(store, taskId);
  return { version: 1, title: 'NightContract Repair Certificate', verified: !!verification, verification,
    humanApproval: 'PENDING', task, decisions: events, recoveryHistory: events.filter(e => e.action === 'recovery'),
    risk: verification ? 'Review required before any manual merge' : 'Unverified; do not deploy',
    limitations: ['Source contract snapshots and Git SHAs must be reconciled with the authorized repository.', 'No certificate is an authorization to merge.'] };
}
export function verifyRun(store: Store, runId: string, minimumMs = 21600000): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [], run = store.runs().find(r => r.id === runId), events = store.events(runId);
  if (!run) return { valid: false, reasons: ['Run not found'] };
  const start = Date.parse(run.startedAt), end = Date.parse(run.endedAt ?? run.heartbeat);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < minimumMs) reasons.push('Insufficient actual elapsed duration');
  let previous = start;
  for (const event of events) {
    const time = Date.parse(event.timestamp);
    if (!Number.isFinite(time) || time < previous || time > end || Math.abs(event.elapsedMs - (time - start)) > 1000) reasons.push('Invalid event timestamp/order');
    previous = time;
    for (const evidence of event.evidence) if (evidence.path) {
      try { const path = inside(store.directory, evidence.path); if (!existsSync(path) || readFileSync(path).length === 0) reasons.push('Empty evidence file'); }
      catch { reasons.push('Missing or out-of-root evidence reference'); }
    }
  }
  const beats = events.filter(e => e.action === 'heartbeat').map(e => Date.parse(e.timestamp));
  const points = [start, ...beats, end];
  if (points.some((t, i) => i > 0 && t - points[i - 1]! > 120000)) reasons.push('Heartbeat gap exceeds two minutes');
  if (!events.some(e => e.action === 'repository-check')) reasons.push('No real repository monitoring activity');
  if (!events.some(e => e.agent === 'Omega' && e.action === 'execution-receipt')) reasons.push('No genuine Omega execution receipt');
  if (!run.endedAt) reasons.push('Run not finished');
  // Structural checks alone cannot establish authenticity or official eligibility.
  reasons.push('Independent sponsor-integration and durable-runner attestation is still required');
  return { valid: reasons.length === 0, reasons: [...new Set(reasons)] };
}
