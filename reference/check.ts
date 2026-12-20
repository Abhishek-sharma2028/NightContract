import { once } from 'node:events';
import { referenceServer } from './server.ts';
import type { Version } from './server.ts';
import { profileLabel } from './consumer.ts';
const server = referenceServer(process.argv[2] as Version);
server.listen(0, '127.0.0.1'); await once(server, 'listening');
const address = server.address();
try {
  if (!address || typeof address !== 'object') throw new Error('Reference server unavailable');
  console.log(await profileLabel(`http://127.0.0.1:${address.port}`));
} catch (error) { console.error(error instanceof Error ? error.message : 'Consumer check failed'); process.exitCode = 1; }
finally { server.closeAllConnections(); server.close(); }
