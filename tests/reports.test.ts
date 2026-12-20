import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../src/store.ts';
import { morningReport, reportMarkdown, exportReport, certificate, verifyRun } from '../src/reports.ts';
import { temporary, input } from './helpers.ts';

test('empty reports export honestly without qualification, cost or verified repairs', () => {
  const temp = temporary(), store = new Store(temp.path);
  try {
    const report = morningReport(store);
    assert.equal(report.run, null); assert.equal(report.elapsedMs, 0);
    assert.equal(report.qualification, 'NOT VERIFIED'); assert.equal(report.verifiedRepairs, 0);
    assert.equal(report.modelCost, null); assert.equal(report.modelUsage, null);
    assert.equal(report.estimatedTimeSaved.minutes, null);
    assert.match(reportMarkdown(report), /No recorded tasks/);
    assert.equal(exportReport(store), 'report-empty');
    assert.equal(JSON.parse(readFileSync(join(temp.path, 'report-empty.json'), 'utf8')).qualification, 'NOT VERIFIED');
    assert.match(readFileSync(join(temp.path, 'report-empty.md'), 'utf8'), /No run/);
    assert.deepEqual(verifyRun(store, 'missing'), { valid: false, reasons: ['Run not found'] });
    assert.throws(() => certificate(store, 'missing'), /Task not found/);
  } finally { store.close(); temp.cleanup(); }
});

test('report scope follows run events and counts attempted but unverified repairs honestly', () => {
  const temp = temporary(), store = new Store(temp.path);
  try {
    const task = store.discover(input), other = store.discover({ ...input, repository: 'authorized/other' }), run = store.createRun();
    store.recordOperation(`live-findings:${task.id}`, [{ id: 'fixture-finding', severity: 'breaking', kind: 'property-removed', location: 'GET /api/profile', detail: 'fixture only' }]);
    store.recordOperation(`live-repair:${task.id}:started`, { candidateSha: input.candidateSha });
    store.event(run, task, 'Contract Sentinel', 'DISCOVERED', 'repository-check', 'observed');
    store.event(run, task, 'Omega SDK', 'DISCOVERED', 'recovery', 'observed');
    store.finish(run.id);
    const report = morningReport(store, run.id);
    assert.deepEqual(report.tasks.map(item => item.id), [task.id]); assert.ok(!report.tasks.includes(other));
    assert.equal(report.repositoryChecks, 1); assert.equal(report.findings, 1); assert.equal(report.recoveries, 1);
    assert.equal(report.repairsAttempted, 1); assert.equal(report.verifiedRepairs, 0);
    assert.equal(report.priorities[0]?.taskId, task.id); assert.match(report.sonar, /No artifact-backed/);
    assert.match(reportMarkdown(report), new RegExp(task.id));
    assert.equal(exportReport(store), `report-${run.id}`);
    const proof = certificate(store, task.id);
    assert.equal(proof.verified, false); assert.equal(proof.humanApproval, 'PENDING');
    assert.equal(proof.recoveryHistory.length, 1); assert.match(proof.risk, /do not deploy/);
    assert.equal(morningReport(store, 'missing').tasks.length, 0);
  } finally { store.close(); temp.cleanup(); }
});

test('run verification inspects real files and never treats structural evidence as attestation', () => {
  const temp = temporary(), store = new Store(temp.path);
  try {
    const task = store.discover(input), run = store.createRun();
    writeFileSync(join(temp.path, 'nonempty.json'), '{}'); writeFileSync(join(temp.path, 'empty.json'), '');
    store.event(run, task, 'Contract Sentinel', 'DISCOVERED', 'repository-check', 'observed', [
      { kind: 'fixture', sha: input.candidateSha, path: 'nonempty.json', detail: 'test fixture' },
      { kind: 'fixture', sha: input.candidateSha, path: 'empty.json', detail: 'test fixture' },
      { kind: 'fixture', sha: input.candidateSha, path: 'missing.json', detail: 'test fixture' },
      { kind: 'fixture', sha: input.candidateSha, path: '../escape.json', detail: 'test fixture' }
    ]);
    store.event(run, null, 'Omega', 'DISCOVERED', 'execution-receipt', 'fixture-only');
    store.heartbeat(run.id); store.finish(run.id);
    const result = verifyRun(store, run.id, 0);
    assert.equal(result.valid, false);
    assert.ok(result.reasons.includes('Empty evidence file'));
    assert.ok(result.reasons.includes('Missing or out-of-root evidence reference'));
    assert.equal(result.reasons.filter(reason => reason === 'Missing or out-of-root evidence reference').length, 1);
    assert.ok(!result.reasons.includes('No real repository monitoring activity'));
    assert.ok(!result.reasons.includes('No genuine Omega execution receipt'));
    assert.ok(result.reasons.includes('Independent sponsor-integration and durable-runner attestation is still required'));
  } finally { store.close(); temp.cleanup(); }
});

test('run verification detects short/open runs, heartbeat gaps and malformed event chronology', () => {
  const temp = temporary(), store = new Store(temp.path);
  try {
    const run = store.createRun();
    const initial = verifyRun(store, run.id);
    for (const reason of ['Insufficient actual elapsed duration', 'Run not finished', 'No real repository monitoring activity', 'No genuine Omega execution receipt']) assert.ok(initial.reasons.includes(reason));
    // Deliberately corrupt this test database only; no diagnostic/qualification data is emitted.
    store.db.prepare('UPDATE runs SET startedAt=? WHERE id=?').run(new Date(Date.now() - 300000).toISOString(), run.id);
    store.event(run, null, 'fixture', 'DISCOVERED', 'heartbeat', 'fixture-only');
    const row = store.db.prepare('SELECT sequence,body FROM events').get()!;
    const event = JSON.parse(String(row.body)); event.timestamp = 'invalid';
    store.db.prepare('UPDATE events SET body=? WHERE sequence=?').run(JSON.stringify(event), row.sequence!);
    assert.ok(verifyRun(store, run.id, 0).reasons.includes('Invalid event timestamp/order'));
    event.timestamp = new Date().toISOString(); event.elapsedMs = 0;
    store.db.prepare('UPDATE events SET body=? WHERE sequence=?').run(JSON.stringify(event), row.sequence!);
    const result = verifyRun(store, run.id, 0);
    assert.ok(result.reasons.includes('Invalid event timestamp/order'));
    assert.ok(result.reasons.includes('Heartbeat gap exceeds two minutes'));
  } finally { store.close(); temp.cleanup(); }
});
