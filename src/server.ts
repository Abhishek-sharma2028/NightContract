import Fastify from 'fastify';
import staticFiles from '@fastify/static';
import { timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Store } from './store.ts';
import { morningReport, reportMarkdown, certificate } from './reports.ts';
export async function serve(store: Store) {
  const token = process.env.NIGHTCONTRACT_TOKEN;
  if (!token || token.length < 24 || token.includes('replace-with')) throw new Error('Set NIGHTCONTRACT_TOKEN to at least 24 random characters');
  const app = Fastify({ logger: false, bodyLimit: 16384, requestTimeout: 10000 });
  let requests = 0, windowStart = Date.now();
  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff').header('Referrer-Policy', 'no-referrer').header('Cache-Control', 'no-store');
    reply.header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'");
    if (!req.url.startsWith('/api/')) return;
    if (Date.now() - windowStart > 60000) { requests = 0; windowStart = Date.now(); }
    if (++requests > 240) return reply.code(429).send({ error: 'Rate limit exceeded' });
    const received = Buffer.from(req.headers.authorization ?? ''), expected = Buffer.from(`Bearer ${token}`);
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) return reply.code(401).send({ error: 'Authentication required' });
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return reply.code(403).send({ error: 'Cross-origin operation refused' });
  });
  app.get('/api/state', async () => ({ runs: store.runs(), tasks: store.tasks(), events: store.events().slice(-300), report: morningReport(store), mode: 'Operator-authorized workflows; human review required' }));
  app.get('/api/settings', async () => JSON.parse(readFileSync('nightcontract.config.json', 'utf8')) as unknown);
  app.get('/api/report.json', async () => morningReport(store));
  app.get('/api/report.md', async (_req, reply) => reply.type('text/markdown').send(reportMarkdown(morningReport(store))));
  // Read-only export: the identity belongs in the JSON body, never the browser URL.
  app.post<{ Body: unknown }>('/api/certificates/lookup', async (req, reply) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 ||
      !('id' in body) || typeof body.id !== 'string' || body.id.length !== 64 || !/^[a-f0-9]{64}$/.test(body.id)) {
      return reply.code(400).send({ error: 'Invalid certificate lookup' });
    }
    if (!store.get(body.id)) return reply.code(404).send({ error: 'Task not found' });
    return certificate(store, body.id);
  });
  app.get<{ Params: { id: string } }>('/api/certificates/:id', async (req, reply) => {
    if (!/^[a-f0-9]{64}$/.test(req.params.id) || !store.get(req.params.id)) return reply.code(404).send({ error: 'Task not found' });
    return certificate(store, req.params.id);
  });
  app.get('/api/events', async (req, reply) => {
    reply.hijack(); reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    let sequence = 0;
    const send = () => { for (const event of store.events().filter(e => e.sequence > sequence)) { reply.raw.write(`id: ${event.sequence}\ndata: ${JSON.stringify(event)}\n\n`); sequence = event.sequence; } reply.raw.write(': heartbeat\n\n'); };
    send(); const timer = setInterval(send, 5000); req.raw.on('close', () => clearInterval(timer));
  });
  const webRoot = resolve('apps/web/dist');
  if (existsSync(webRoot)) await app.register(staticFiles, { root: webRoot });
  else app.get('/', async (_req, reply) => reply.type('text/plain').send('NightContract API ready. Build the React dashboard with npm run build.'));
  app.addHook('onClose', async () => store.close());
  await app.listen({ port: Number(process.env.NIGHTCONTRACT_PORT ?? 4310), host: '127.0.0.1' });
  console.log('NightContract: http://127.0.0.1:' + (process.env.NIGHTCONTRACT_PORT ?? '4310'));
  return app;
}
