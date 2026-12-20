import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { referenceServer } from '../reference/server.ts';
import { profileLabel } from '../reference/consumer.ts';
for (const version of ['compatible', 'additive', 'renamed', 'removed', 'typed', 'required'] as const) {
  test(`real HTTP consumer executes against ${version} application`, async () => {
    const server = referenceServer(version); server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const address = server.address(); assert.ok(address && typeof address === 'object');
    try {
      const result = profileLabel(`http://127.0.0.1:${address.port}`);
      if (version === 'compatible' || version === 'additive') assert.equal(await result, 'Welcome, NIGHT OPERATOR');
      else await assert.rejects(result, /Profile API returned|Consumer requires/);
    } finally { server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  });
}
