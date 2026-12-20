import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.ts';
import { input, temporary } from './helpers.ts';
test('persistent discovery deduplication, exclusive leases and stale-writer rejection', () => {
  const temp = temporary(); let store = new Store(temp.path);
  try {
    const first = store.discover(input); assert.equal(store.discover(input).id, first.id);
    assert.equal(store.tasks().length, 1);
    const task = store.claim(first.id, 'worker-1'); assert.ok(task);
    assert.equal(store.claim(first.id, 'worker-2'), undefined);
    assert.throws(() => store.save(task, 'worker-2'), /Lease lost/);
    const run = store.createRun(); store.checkpoint(task, 'worker-1', 'DISCOVERED', [], run, 'Contract Sentinel');
    store.release(task, 'worker-1', 'QUEUED'); store.close(); store = new Store(temp.path);
    assert.ok(store.completed(first.id, 'DISCOVERED'));
    assert.equal(store.events().length, 1);
    assert.equal(store.get(first.id)?.leaseOwner, null);
    store.recordOperation('pr:key', { number: 1 }); store.recordOperation('pr:key', { number: 2 });
    assert.deepEqual(store.operation('pr:key'), { number: 1 });
  } finally { store.close(); temp.cleanup(); }
});
test('checkpoint and event rollback atomically', () => {
  const temp = temporary(), store = new Store(temp.path);
  try {
    const task = store.discover(input), run = store.createRun();
    assert.throws(() => store.checkpoint(task, 'invalid-owner', 'DISCOVERED', [], run, 'sentinel'));
    assert.equal(store.completed(task.id, 'DISCOVERED'), false); assert.equal(store.events().length, 0);
  } finally { store.close(); temp.cleanup(); }
});
