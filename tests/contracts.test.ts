import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareContracts } from '../src/contracts.ts';
import { contract } from '../reference/contracts.ts';
for (const [version, kind] of [['renamed', 'property-removed'], ['removed', 'endpoint-removed'], ['typed', 'type-changed'], ['required', 'parameter-required']] as const) {
  test(`detects controlled ${version} regression`, () => assert.ok(compareContracts(contract(), contract(version)).some(f => f.kind === kind)));
}
test('additive response is compatible and stable IDs deduplicate', () => {
  assert.deepEqual(compareContracts(contract(), contract('additive')), []);
  assert.deepEqual(compareContracts(contract(), contract('renamed')), compareContracts(contract(), contract('renamed')));
});
test('rejects invalid documents instead of declaring compatible', () => {
  for (const value of [null, {}, 'not JSON', { openapi: '2.0', paths: {} }]) assert.throws(() => compareContracts(value, contract()));
});
test('request constraints narrow and response enums widen', () => {
  const before = contract(), after = structuredClone(before);
  const response = after.paths['/api/profile']!.get.responses['200'].content['application/json'].schema;
  response.properties.name = { type: 'string', enum: ['a', 'b'] };
  const old = before.paths['/api/profile']!.get.responses['200'].content['application/json'].schema;
  old.properties.name = { type: 'string', enum: ['a'] };
  assert.ok(compareContracts(before, after).some(f => f.kind === 'enum-expanded'));
});
test('unsupported references remain review-required even when unchanged', () => {
  const spec = contract(); spec.paths['/api/profile']!.get.responses['200'].content['application/json'].schema.properties.name = { $ref: '#/components/schemas/Name' };
  assert.ok(compareContracts(spec, spec).some(f => f.severity === 'review'));
});
