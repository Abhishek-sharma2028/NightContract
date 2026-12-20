import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tirionRepairArgs, validTirionOutcome, verifiedSandbox, repairWithTirionCli } from '../src/tirion-cli.ts';

const success = { schema_version: 1, session_id: 'session', turn_ids: ['turn'], model_steps: 1,
  exit_code: 0, outcome: { status: 'completed' }, sandbox_degraded: false };
// Captured CLI 0.5.0.983 schema: capability and effective posture are row fields, not extra.
const doctor = { schema: 1, command: 'doctor.report', data: { checks: [{ name: 'sandbox', status: 'ok',
  detail: 'backend windows-restricted-token: Windows process container (MXC): writes outside the allowed folders, reads of protected paths and the network are refused; a command approved for the network reaches it.; configured mode=best_effort network=registries_by_default windows_sandbox_level=restricted_token; effective: writes, protected reads, and network isolated',
  backend: 'windows-restricted-token', required_mode_supported: true, windows_tier: 'mxc-process-container',
  windows_effective_posture: 'effective: writes, protected reads, and network isolated' }] } };

test('repair command uses bounded unattended build and a fixed tool allowlist', () => {
  const args = tirionRepairArgs({ timeoutSeconds: 30, maxModelRequests: 2 });
  for (const flag of ['--no-subagents', '--no-memory-auto-save', '--allow-network=deny', '--ephemeral']) assert.ok(args.includes(flag));
  for (const [flag, value] of [['--mode', 'build'], ['--access', 'workspace'], ['--shell-sandbox', 'required'],
    ['--prompt-permission-mode', 'fail-on-ask'], ['--format', 'result-json'], ['--prompt', '-'], ['--timeout', '30'],
    ['--max-model-requests', '2']]) assert.equal(args[args.indexOf(flag!) + 1], value);
  assert.ok(args.some((value, index) => value === '--deny-tool' && args[index + 1] === 'shell'));
  assert.ok(!args.includes('--allow-network'));
  for (const flag of ['--no-update-check', '--no-repo-profile', '--build-provider-profile', '--build-base-model']) assert.ok(!args.includes(flag));
  for (const n of [0, -1, 1.5, NaN, Infinity, 901]) assert.throws(() => tirionRepairArgs({ timeoutSeconds: n, maxModelRequests: 2 }));
  assert.throws(() => tirionRepairArgs({ timeoutSeconds: 1, maxModelRequests: 21 }));
});

test('operator-owned build routing is optional, bounded and passed as separate arguments', () => {
  const limits = { timeoutSeconds: 30, maxModelRequests: 2 };
  const args = tirionRepairArgs({ ...limits, buildProviderProfile: 'hosted-work', buildBaseModel: 'vendor/model-v1:latest' });
  assert.equal(args[args.indexOf('--build-provider-profile') + 1], 'hosted-work');
  assert.equal(args[args.indexOf('--build-base-model') + 1], 'vendor/model-v1:latest');
  assert.ok(tirionRepairArgs({ ...limits, buildProviderProfile: 'work' }).includes('--build-provider-profile'));
  assert.ok(tirionRepairArgs({ ...limits, buildBaseModel: 'model-v1' }).includes('--build-base-model'));
  for (const value of ['', '-flag', ' leading', 'trailing ', `trailing${String.fromCharCode(10)}`, 'two words', 'x\n--access full', 'x\u0000y', 'x;command', 'a'.repeat(257)]) {
    assert.throws(() => tirionRepairArgs({ ...limits, buildProviderProfile: value }));
    assert.throws(() => tirionRepairArgs({ ...limits, buildBaseModel: value }));
  }
  assert.throws(() => tirionRepairArgs({ ...limits, buildProviderProfile: 'a'.repeat(129) }));
  assert.throws(() => tirionRepairArgs({ ...limits, buildProviderProfile: 'https://host' }));
  for (const value of [null, 42, {}, []]) {
    // Independently executed JavaScript callers need the same fail-closed validation as TS callers.
    assert.throws(() => tirionRepairArgs({ ...limits, buildProviderProfile: value as unknown as string }));
    assert.throws(() => tirionRepairArgs({ ...limits, buildBaseModel: value as unknown as string }));
  }
});

test('only a genuine completed non-degraded machine result passes', () => {
  assert.equal(validTirionOutcome(JSON.stringify(success), 0), true);
  for (const patch of [{ schema_version: 2 }, { session_id: '' }, { turn_ids: [] }, { model_steps: 0 },
    { exit_code: 1 }, { sandbox_degraded: true }, { sandbox_degraded: undefined }, { outcome: { status: 'failed' } },
    { outcome: { status: 'completed', reason: 'step_limit' } }, { incomplete: { reason: 'fail_on_ask' } },
    { error: 'private text' }, { mcp_degraded: [{}] }, { deferred_inputs: [{}] }, { stop_reason: 'refusal' }]) {
    assert.equal(validTirionOutcome(JSON.stringify({ ...success, ...patch }), 0), false);
  }
  for (const text of ['', '{}', 'not JSON', JSON.stringify({ status: 'completed' }), JSON.stringify(success) + '\nextra']) {
    assert.equal(validTirionOutcome(text, 0), false);
  }
  assert.equal(validTirionOutcome(JSON.stringify(success), 1), false);
  assert.equal(validTirionOutcome(JSON.stringify(success), null), false);
});

test('doctor requires effective protected reads and network, not just a backend name', () => {
  assert.equal(verifiedSandbox(JSON.stringify(doctor), 0), true);
  const row = doctor.data.checks[0]!;
  for (const patch of [{ status: 'warn' }, { backend: 'windows-job-object' }, { backend: 'unknown' },
    { backend: 'linux-bwrap' }, { backend: 'macos-sandbox-exec' }, { backend: undefined },
    { required_mode_supported: false }, { required_mode_supported: 'true' }, { required_mode_supported: undefined },
    { windows_tier: 'restricted-token' }, { windows_tier: undefined }, { windows_tier: 'unknown' },
    { windows_effective_posture: 'effective: writes isolated' },
    { windows_effective_posture: 'effective: no isolation, cleanup only' },
    { windows_effective_posture: 'unknown' }, { windows_effective_posture: undefined },
    { windows_effective_posture: row.windows_effective_posture + '; degraded' },
    { fallback_reason: 'degraded' }]) {
    assert.equal(verifiedSandbox(JSON.stringify({ ...doctor, data: { checks: [{ ...row, ...patch }] } }), 0), false);
  }
  for (const patch of [{ schema: 2 }, { command: 'doctor' }, { data: { checks: [] } },
    { data: { checks: [row, row] } }, { data: { checks: [{ name: 'sandbox', status: 'ok', detail: row.detail,
      extra: { backend: row.backend, required_mode_supported: true, windows_tier: row.windows_tier,
        windows_effective_posture: row.windows_effective_posture } }] } }]) {
    assert.equal(verifiedSandbox(JSON.stringify({ ...doctor, ...patch }), 0), false);
  }
  assert.equal(verifiedSandbox(JSON.stringify(doctor), 1), false);
  assert.equal(verifiedSandbox(JSON.stringify(doctor), null), false);
  assert.equal(verifiedSandbox('{}', 0), false);
});

test('pre-cancelled requests never spawn or expose task text', async () => {
  const controller = new AbortController(); controller.abort();
  const result = await repairWithTirionCli({ taskId: 'a'.repeat(64), candidateSha: 'b'.repeat(40), workspace: 'invalid',
    maxAttempts: 1, modelBudget: 1, failureEvidence: ['private evidence'] },
  { executable: 'invalid', authorizedWorkspaceRoot: 'invalid', timeoutSeconds: 1, maxModelRequests: 1, attempt: 1 }, controller.signal);
  assert.equal(result.status, 'cancelled');
  assert.ok(!JSON.stringify(result).includes('private evidence'));
});
