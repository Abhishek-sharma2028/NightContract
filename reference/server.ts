import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { contract } from './contracts.ts';
export type Version = Parameters<typeof contract>[0];
export function referenceServer(version: Version = 'compatible') {
  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/openapi.json') { res.end(JSON.stringify(contract(version))); return; }
    if (url.pathname !== '/api/profile' || version === 'removed') { res.writeHead(404).end(JSON.stringify({ error: 'Not found' })); return; }
    if (version === 'required' && !url.searchParams.has('tenant')) { res.writeHead(400).end(JSON.stringify({ error: 'tenant required' })); return; }
    res.end(JSON.stringify(version === 'renamed' ? { id: 'p1', displayName: 'Night operator' } : { id: 'p1', name: version === 'typed' ? 42 : 'Night operator', ...(version === 'additive' ? { description: 'Directory profile' } : {}) }));
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = process.argv[2] as Version;
  if (version && !['compatible', 'renamed', 'removed', 'typed', 'required', 'additive'].includes(version)) throw new Error('Unknown reference version');
  referenceServer(version).listen(4320, '127.0.0.1', () => console.log('Controlled reference application: http://127.0.0.1:4320/api/profile'));
}
