import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { digest } from './contracts.ts';
import type { Task, TaskInput, Evidence, Event, Status, Stage } from './model.ts';

export type Run = { id: string; startedAt: string; endedAt: string | null; heartbeat: string; stop: number; qualification: number };
export class Store {
  db: DatabaseSync;
  directory: string;
  constructor(directory: string) {
    this.directory = directory;
    mkdirSync(directory, { recursive: true });
    this.db = new DatabaseSync(join(directory, 'nightcontract.sqlite'));
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, body TEXT NOT NULL, lease_owner TEXT, lease_until INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS checkpoints(task_id TEXT, stage TEXT, body TEXT NOT NULL, PRIMARY KEY(task_id, stage));
      CREATE TABLE IF NOT EXISTS events(sequence INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, startedAt TEXT, endedAt TEXT, heartbeat TEXT, stop INTEGER, qualification INTEGER);
      CREATE TABLE IF NOT EXISTS cursors(repository TEXT PRIMARY KEY, sha TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS operations(key TEXT PRIMARY KEY, result TEXT NOT NULL);`);
  }
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  createRun(): Run {
    const now = new Date().toISOString();
    const run: Run = { id: randomUUID(), startedAt: now, endedAt: null, heartbeat: now, stop: 0, qualification: 0 };
    this.db.prepare('INSERT INTO runs VALUES(?,?,?,?,?,?)').run(run.id, now, null, now, 0, 0);
    return run;
  }
  runs(): Run[] { return this.db.prepare('SELECT * FROM runs ORDER BY startedAt DESC').all() as unknown as Run[]; }
  heartbeat(id: string): void { this.db.prepare('UPDATE runs SET heartbeat=? WHERE id=?').run(new Date().toISOString(), id); }
  stop(id: string): void { this.db.prepare('UPDATE runs SET stop=1 WHERE id=?').run(id); }
  finish(id: string): void { this.db.prepare('UPDATE runs SET endedAt=? WHERE id=?').run(new Date().toISOString(), id); }
  discover(input: TaskInput): Task {
    if (!/^[a-f0-9]{40}$/.test(input.baseSha) || !/^[a-f0-9]{40}$/.test(input.candidateSha)) throw new Error('Full Git SHAs required');
    const id = digest([input.repository, input.baseSha, input.candidateSha]);
    const task: Task = { id, input, findings: [], status: 'QUEUED', stage: 'DISCOVERED', attempts: 0, nextAttempt: 0, evidence: [], leaseOwner: null, leaseUntil: 0, updatedAt: new Date().toISOString() };
    this.db.prepare('INSERT OR IGNORE INTO tasks(id,body) VALUES(?,?)').run(id, JSON.stringify(task));
    return this.get(id)!;
  }
  get(id: string): Task | undefined {
    const row = this.db.prepare('SELECT body,lease_owner,lease_until FROM tasks WHERE id=?').get(id);
    if (!row) return undefined;
    const task = { ...JSON.parse(String(row.body)) as Task, leaseOwner: row.lease_owner as string | null, leaseUntil: Number(row.lease_until) };
    const findings = this.operation(`live-findings:${id}`);
    if (Array.isArray(findings)) task.findings = findings as Task['findings'];
    return task;
  }
  tasks(): Task[] { return this.db.prepare('SELECT id FROM tasks ORDER BY rowid DESC').all().map(row => this.get(String(row.id))!); }
  claim(id: string, owner: string, ttl = 60000): Task | undefined {
    return this.transaction(() => {
      const task = this.get(id);
      if (!task || !['QUEUED', 'RUNNING', 'RETRY_PENDING'].includes(task.status) || task.nextAttempt > Date.now() || task.leaseUntil > Date.now()) return undefined;
      task.status = 'RUNNING'; task.leaseOwner = owner; task.leaseUntil = Date.now() + ttl;
      this.db.prepare('UPDATE tasks SET body=?,lease_owner=?,lease_until=? WHERE id=?').run(JSON.stringify(task), owner, task.leaseUntil, id);
      return task;
    });
  }
  renew(id: string, owner: string, ttl = 60000): boolean {
    return Number(this.db.prepare('UPDATE tasks SET lease_until=? WHERE id=? AND lease_owner=? AND lease_until>?').run(Date.now() + ttl, id, owner, Date.now()).changes) === 1;
  }
  save(task: Task, owner: string): void {
    task.updatedAt = new Date().toISOString();
    const changed = this.db.prepare('UPDATE tasks SET body=? WHERE id=? AND lease_owner=? AND lease_until>?').run(JSON.stringify(task), task.id, owner, Date.now()).changes;
    if (Number(changed) !== 1) throw new Error('Lease lost; refusing stale checkpoint');
  }
  checkpoint(task: Task, owner: string, stage: Stage, evidence: Evidence[], run: Run, agent: string): void {
    this.transaction(() => {
      task.stage = stage; task.evidence.push(...evidence);
      this.save(task, owner);
      this.db.prepare('INSERT INTO checkpoints VALUES(?,?,?)').run(task.id, stage, JSON.stringify(evidence));
      this.event(run, task, agent, stage, 'checkpoint', 'completed', evidence);
    });
  }
  completed(id: string, stage: Stage): boolean { return !!this.db.prepare('SELECT 1 FROM checkpoints WHERE task_id=? AND stage=?').get(id, stage); }
  release(task: Task, owner: string, status: Status): void {
    this.transaction(() => {
      task.status = status; this.save(task, owner);
      this.db.prepare('UPDATE tasks SET lease_owner=NULL,lease_until=0 WHERE id=? AND lease_owner=?').run(task.id, owner);
    });
  }
  event(run: Run, task: Task | null, agent: string, stage: string, action: string, status: string, evidence: Evidence[] = []): void {
    const event = { runId: run.id, taskId: task?.id ?? null, agent, timestamp: new Date().toISOString(), elapsedMs: Date.now() - Date.parse(run.startedAt), stage, action, status, retry: task?.attempts ?? 0, commitSha: task?.input.candidateSha ?? null, evidence };
    this.db.prepare('INSERT INTO events(body) VALUES(?)').run(JSON.stringify(event));
  }
  events(runId?: string): Event[] {
    return this.db.prepare('SELECT sequence,body FROM events ORDER BY sequence').all().map(row => ({ ...JSON.parse(String(row.body)), sequence: Number(row.sequence) }) as Event).filter(e => !runId || e.runId === runId);
  }
  cursor(repo: string): string | undefined { return this.db.prepare('SELECT sha FROM cursors WHERE repository=?').get(repo)?.sha as string | undefined; }
  setCursor(repo: string, sha: string): void { this.db.prepare('INSERT OR REPLACE INTO cursors VALUES(?,?)').run(repo, sha); }
  operation(key: string): unknown { const row = this.db.prepare('SELECT result FROM operations WHERE key=?').get(key); return row ? JSON.parse(String(row.result)) as unknown : undefined; }
  recordOperation(key: string, result: unknown): void { this.db.prepare('INSERT OR IGNORE INTO operations VALUES(?,?)').run(key, JSON.stringify(result)); }
  export(runId: string): void {
    const events = this.events(runId);
    writeFileSync(join(this.directory, `${runId}.jsonl`), events.map(e => JSON.stringify(e)).join('\n') + '\n');
    writeFileSync(join(this.directory, `${runId}.log`), events.map(e => `${e.timestamp} ${e.agent} ${e.stage} ${e.action}: ${e.status}`).join('\n') + '\n');
  }
  close(): void { this.db.close(); }
}
