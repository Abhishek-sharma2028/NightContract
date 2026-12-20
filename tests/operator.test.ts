import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { operatorSchema, loadOperator, comparisonApproved, validateOperatorPolicy } from '../src/operator.ts';
import { diagnosticRevision } from '../src/diagnostic.ts';
import { runtimeFixture } from './runtime-fixture.ts';
import { temporary, input } from './helpers.ts';

test('operator file loads only contained configuration and binds comparisons exactly', () => {
  const temp = temporary();
  try {
    const { operator, policy } = runtimeFixture(temp.path), file = join(temp.path, 'operator.json');
    writeFileSync(file, JSON.stringify(operator));
    assert.deepEqual(loadOperator(relative(process.cwd(), file)), operator);
    validateOperatorPolicy(operator, policy);
    assert.equal(comparisonApproved(operator, input.repository, input.baseSha, input.baseSha), false);
    assert.equal(comparisonApproved(operator, input.repository, input.baseSha, input.candidateSha), true);
    assert.throws(() => loadOperator('../outside.json'), /outside/);
    writeFileSync(file, '{'); assert.throws(() => loadOperator(file), SyntaxError);
    writeFileSync(file, '{}'); assert.throws(() => loadOperator(file));
  } finally { temp.cleanup(); }
});

test('operator rejects incomplete checks, protected paths, unknown keys and nonabsolute executables', () => {
  const temp = temporary();
  try {
    const { operator } = runtimeFixture(temp.path), runtime = operator.runtime!, repo = runtime.repositories[0]!;
    for (const checks of [repo.checks.slice(1), [...repo.checks.slice(1), repo.checks[1]!], repo.checks.map(check => ({ ...check, commandIndex: 0 }))]) {
      assert.throws(() => operatorSchema.parse({ ...operator, runtime: { ...runtime, repositories: [{ ...repo, checks }] } }));
    }
    for (const file of ['src/../consumer.ts', 'src/auth.ts', 'src/security.ts', 'src/policy.ts']) {
      assert.throws(() => operatorSchema.parse({ ...operator, runtime: { ...runtime, repositories: [{ ...repo, editableFiles: [file] }] } }));
    }
    assert.throws(() => operatorSchema.parse({ ...operator, unexpected: true }));
    assert.throws(() => operatorSchema.parse({ ...operator, runtime: { ...runtime, gitExecutable: 'git' } }));
    assert.throws(() => operatorSchema.parse({ ...operator, runtime: null }));
    assert.throws(() => operatorSchema.parse({ ...operator, mode: 'discovery', allowExternalWrites: true }));
  } finally { temp.cleanup(); }
});

test('policy binding rejects out-of-allowlist identities, duplicate/missing runtimes and invalid command indices', () => {
  const temp = temporary();
  try {
    const { operator, policy } = runtimeFixture(temp.path), runtime = operator.runtime!, repo = runtime.repositories[0]!;
    assert.throws(() => validateOperatorPolicy({ ...operator, approvals: [{ ...operator.approvals[0]!, repository: 'other/repo' }] }, policy), /allowlist/);
    assert.throws(() => validateOperatorPolicy({ ...operator, initialCursors: { 'other/repo': input.baseSha } }, policy), /allowlist/);
    assert.throws(() => validateOperatorPolicy({ ...operator, runtime: { ...runtime, repositories: [repo, repo] } }, policy), /Duplicate/);
    assert.throws(() => validateOperatorPolicy({ ...operator, runtime: { ...runtime, repositories: [] } }, policy), /every repository/);
    assert.throws(() => validateOperatorPolicy(operator, { ...policy, execution: null }), /execution policy/);
    for (const configured of [{ ...repo, name: 'other/repo' }, { ...repo, checks: [{ ...repo.checks[0]!, commandIndex: 999 }] }]) {
      assert.throws(() => validateOperatorPolicy({ ...operator, mode: 'discovery', runtime: { ...runtime, repositories: [configured] } }, policy), /binding/);
    }
  } finally { temp.cleanup(); }
});

test('diagnostic refuses PATH lookup, absent runtime, directories and script executables', () => {
  const temp = temporary();
  try {
    const { operator } = runtimeFixture(temp.path), runtime = operator.runtime!;
    assert.throws(() => diagnosticRevision({ ...operator, runtime: null }), /absolute Git/);
    assert.throws(() => diagnosticRevision({ ...operator, runtime: { ...runtime, gitExecutable: 'git' } }), /absolute Git/);
    assert.throws(() => diagnosticRevision({ ...operator, runtime: { ...runtime, gitExecutable: temp.path } }), /native Git/);
    const script = join(temp.path, 'git.cmd'); writeFileSync(script, 'untrusted');
    assert.throws(() => diagnosticRevision({ ...operator, runtime: { ...runtime, gitExecutable: script } }), /native Git/);
  } finally { temp.cleanup(); }
});
