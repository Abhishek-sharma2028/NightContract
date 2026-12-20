import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requiredChecks, verifyCandidate } from '../src/quality.ts';
import type { Evidence } from '../src/model.ts';
const sha = 'a'.repeat(40);
const checks: Evidence[] = [...requiredChecks.map(kind => ({ kind, sha, passed: true, path: `${kind}.json`, detail: 'Explicit isolated test fixture' })), { kind: 'tirion-diff', sha, path: 'fixture.diff', detail: 'Explicit unit fixture, not live evidence' }];
const gate = { project: 'Abhishek-sharma2028_NightContract', revision: sha, analysisId: 'fixture-only', status: 'OK', url: 'fixture' };
test('quality policy requires every check and exact-revision Sonar pass', () => {
  assert.equal(verifyCandidate(sha, checks, gate).approved, true);
  assert.equal(verifyCandidate(sha, checks, { ...gate, revision: 'b'.repeat(40) }).approved, false);
  assert.equal(verifyCandidate(sha, checks, null).approved, false);
  for (const check of checks) assert.equal(verifyCandidate(sha, checks.filter(c => c !== check), gate).approved, false);
  assert.equal(verifyCandidate(sha, checks.map(c => ({ ...c, passed: false })), gate).approved, false);
});
