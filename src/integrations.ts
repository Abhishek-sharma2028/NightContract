import { sha } from './security.ts';
import { object } from './contracts.ts';
import type { Gate } from './quality.ts';
export class HttpFailure extends Error { status: number; constructor(status: number) { super(`Remote HTTP ${status}`); this.status = status; } }
export class ServiceUnavailable extends Error { retryAfterMs: number; constructor(message: string, retryAfterMs = 60000) { super(message); this.retryAfterMs = retryAfterMs; } }
async function jsonRequest(url: URL, headers: Record<string, string>, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(url, { ...init, headers: { ...headers, ...init.headers }, signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000), redirect: 'error' });
  if (!response.ok) {
    const retry = Number(response.headers.get('retry-after'));
    // Never persist remote response bodies, URLs containing secrets, or authorization headers.
    if (response.status === 429 || response.status >= 500 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) throw new ServiceUnavailable(`Remote HTTP ${response.status}`, Number.isFinite(retry) && retry > 0 ? Math.min(retry * 1000, 3600000) : 60000);
    throw new HttpFailure(response.status);
  }
  const reader = response.body?.getReader(); if (!reader) throw new Error('Empty remote response');
  let size = 0; const chunks: Uint8Array[] = [];
  while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 4 * 1024 * 1024) { await reader.cancel(); throw new Error('Remote response exceeds 4MB limit'); } chunks.push(value); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}
function blobBytes(data: Record<string, unknown>): Buffer {
  if (data.encoding !== 'base64' || typeof data.content !== 'string') throw new Error('Expected base64 GitHub blob content');
  const encoded = data.content.replaceAll(/[\r\n]/g, ''), bytes = Buffer.from(encoded, 'base64');
  if (bytes.toString('base64') !== encoded || !Number.isSafeInteger(data.size) || data.size !== bytes.length) throw new Error('Invalid GitHub blob content or size');
  return bytes;
}
export type CandidateSource = { path: string; content: string; mode: '100644' | '100755' };
export type CandidateCommit = { revision: string; tree: string; parent: string; message: string; author: { name: string; email: string; date: string }; committer: { name: string; email: string; date: string } };
export class GitHub {
  token: string; allowed: Set<string>;
  constructor(token: string, repositories: string[]) { this.token = token; this.allowed = new Set(repositories); }
  async request(repository: string, suffix: string, init?: RequestInit): Promise<unknown> {
    if (!this.allowed.has(repository) || !/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('Repository not allowlisted');
    return jsonRequest(new URL(`https://api.github.com/repos/${repository}/${suffix}`), { Authorization: `Bearer ${this.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' }, init);
  }
  async head(repository: string, branch: string): Promise<string> {
    const data = object(await this.request(repository, `commits/${encodeURIComponent(branch)}`));
    return sha(String(data.sha));
  }
  async source(repository: string, path: string, revision: string): Promise<{ content: string; blobSha: string }> {
    sha(revision);
    if (!/^[\w./-]+$/.test(path) || path.startsWith('/') || path.split('/').some(p => p === '..' || p === '.')) throw new Error('Invalid source path');
    const data = object(await this.request(repository, `contents/${path}?ref=${revision}`));
    if (data.type !== 'file' || data.encoding !== 'base64' || typeof data.content !== 'string' || typeof data.sha !== 'string') throw new Error('Expected immutable file content');
    const bytes = blobBytes(data), blobSha = sha(data.sha);
    await this.verifyBlob(repository, blobSha, bytes);
    const content = bytes.toString('utf8');
    if (!Buffer.from(content).equals(bytes)) throw new Error('Expected UTF-8 source');
    return { content, blobSha };
  }
  private async verifyBlob(repository: string, identity: string, bytes: Buffer): Promise<void> {
    // Both requests use authenticated HTTPS with redirects refused. Trust GitHub's Git identity
    // mapping, not SHA-1 as a collision-resistant digest: require the requested identity AND
    // exact bytes from the Git Blobs endpoint. This is not independent verification of GitHub.
    const blob = object(await this.request(repository, `git/blobs/${sha(identity)}`));
    if (blob.sha !== identity || !blobBytes(blob).equals(bytes)) throw new Error('GitHub content does not match immutable blob identity');
  }
  async contract(repository: string, path: string, revision: string): Promise<unknown> {
    if (!path.endsWith('.json')) throw new Error('Expected JSON contract');
    return JSON.parse((await this.source(repository, path, revision)).content) as unknown;
  }
  async publishCandidate(repository: string, branch: string, commit: CandidateCommit, files: CandidateSource[]): Promise<void> {
    sha(commit.revision); sha(commit.parent); sha(commit.tree);
    if (!/^nightcontract\/[a-f0-9]{16}$/.test(branch) || !files.length || files.some(f => !/^src\/[\w./-]+$/.test(f.path) || f.path.split('/').includes('..'))) throw new Error('Invalid candidate publication');
    const existing = async (suffix: string): Promise<Record<string, unknown> | undefined> => {
      try { return object(await this.request(repository, suffix)); } catch (error) { if (error instanceof HttpFailure && error.status === 404) return undefined; throw error; }
    };
    const remote = await existing(`git/commits/${commit.revision}`);
    if (!remote) {
      const parent = object(await this.request(repository, `git/commits/${commit.parent}`));
      const treeEntries = [];
      for (const file of files) {
        const blob = object(await this.request(repository, 'git/blobs', { method: 'POST', body: JSON.stringify({ content: Buffer.from(file.content).toString('base64'), encoding: 'base64' }) }));
        const identity = sha(typeof blob.sha === 'string' ? blob.sha : '');
        await this.verifyBlob(repository, identity, Buffer.from(file.content));
        treeEntries.push({ path: file.path, mode: file.mode, type: 'blob', sha: identity });
      }
      const tree = object(await this.request(repository, 'git/trees', { method: 'POST', body: JSON.stringify({ base_tree: sha(String(object(parent.tree).sha)), tree: treeEntries }) }));
      if (tree.sha !== commit.tree) throw new Error('Published tree differs from the independently tested tree');
      const created = object(await this.request(repository, 'git/commits', { method: 'POST', body: JSON.stringify({ message: commit.message, tree: commit.tree, parents: [commit.parent], author: commit.author, committer: commit.committer }) }));
      if (created.sha !== commit.revision) throw new Error('Published commit differs from the independently tested SHA');
    } else if (object(remote.tree).sha !== commit.tree || !Array.isArray(remote.parents) || remote.parents.length !== 1 || object(remote.parents[0]).sha !== commit.parent) throw new Error('Remote candidate identity mismatch');
    const ref = await existing(`git/ref/heads/${branch}`);
    if (ref) { if (object(ref.object).sha !== commit.revision) throw new Error('Deterministic branch already points elsewhere; refusing overwrite'); return; }
    try { await this.request(repository, 'git/refs', { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commit.revision }) }); }
    catch (error) { const reconciled = await existing(`git/ref/heads/${branch}`); if (object(reconciled?.object).sha !== commit.revision) throw error; }
  }
  async ensureDraft(repository: string, branch: string, base: string, taskId: string, body: string, revision?: string): Promise<{ url: string; number: number; draft: boolean }> {
    if (!/^nightcontract\/[a-f0-9]{16}$/.test(branch) || !/^[a-f0-9]{64}$/.test(taskId)) throw new Error('Invalid repair identity');
    const owner = repository.split('/')[0]!;
    const found = await this.request(repository, `pulls?state=all&head=${encodeURIComponent(`${owner}:${branch}`)}&base=${encodeURIComponent(base)}&per_page=100`);
    const existing = Array.isArray(found) ? found.map(object).find(p => object(p.head).ref === branch) : undefined;
    const pr = existing ?? object(await this.request(repository, 'pulls', { method: 'POST', body: JSON.stringify({ title: `NightContract compatibility repair ${taskId.slice(0, 12)}`, head: branch, base, body, draft: true, maintainer_can_modify: false }) }));
    if (typeof pr.html_url !== 'string' || !pr.html_url.startsWith(`https://github.com/${repository}/pull/`) || typeof pr.number !== 'number') throw new Error('Invalid pull request response');
    if (pr.state !== 'open' || pr.draft !== true || object(pr.base).ref !== base || (revision && object(pr.head).sha !== sha(revision)) || typeof pr.body !== 'string' || !pr.body.includes(taskId)) throw new Error('Existing PR identity/state requires human reconciliation');
    return { url: pr.html_url, number: pr.number, draft: true };
  }
}
export class Sonar {
  token: string;
  project: string;
  constructor(token = '', project = 'Abhishek-sharma2028_NightContract') { if (!/^[\w.:-]+$/.test(project)) throw new Error('Invalid Sonar project'); this.token = token; this.project = project; }
  async gate(revision: string, pullRequest?: number): Promise<Gate | null> {
    sha(revision);
    const headers: Record<string, string> = this.token ? { Authorization: `Basic ${Buffer.from(`${this.token}:`).toString('base64')}` } : {};
    if (pullRequest !== undefined) {
      if (!Number.isSafeInteger(pullRequest) || pullRequest < 1) throw new Error('Invalid pull request number');
      // PR status alone has no trustworthy revision. Require the corresponding finished CE task.
      const activity = object(await jsonRequest(new URL(`https://sonarcloud.io/api/ce/activity?component=${encodeURIComponent(this.project)}&pullRequest=${pullRequest}&status=SUCCESS&ps=100`), headers));
      const tasks = Array.isArray(activity.tasks) ? activity.tasks.map(object) : [];
      for (const task of tasks) {
        if (typeof task.id !== 'string') continue;
        const details = object(object(await jsonRequest(new URL(`https://sonarcloud.io/api/ce/task?id=${encodeURIComponent(task.id)}&additionalFields=scannerContext`), headers)).task);
        const context = typeof details.scannerContext === 'string' ? details.scannerContext.split(/\r?\n/) : [];
        if (details.status !== 'SUCCESS' || typeof details.analysisId !== 'string' || !context.includes(`sonar.scm.revision=${revision}`) || !context.includes(`sonar.pullrequest.key=${pullRequest}`)) continue;
        const status = object(object(await jsonRequest(new URL(`https://sonarcloud.io/api/qualitygates/project_status?analysisId=${encodeURIComponent(details.analysisId)}`), headers)).projectStatus);
        return { project: this.project, revision, analysisId: details.analysisId, status: String(status.status), url: `https://sonarcloud.io/project/overview?id=${encodeURIComponent(this.project)}` };
      }
      return null;
    }
    // Search actual analysis records, never substitute an unrelated main-branch gate.
    for (let page = 1; page <= 10; page++) {
      const result = object(await jsonRequest(new URL(`https://sonarcloud.io/api/project_analyses/search?project=${this.project}&ps=100&p=${page}`), headers));
      const analyses = Array.isArray(result.analyses) ? result.analyses.map(object) : [];
      const analysis = analyses.find(a => a.revision === revision);
      if (analysis && typeof analysis.key === 'string') {
        const status = object(object(await jsonRequest(new URL(`https://sonarcloud.io/api/qualitygates/project_status?analysisId=${encodeURIComponent(analysis.key)}`), headers)).projectStatus);
        return { project: this.project, revision, analysisId: analysis.key, status: String(status.status), url: `https://sonarcloud.io/project/overview?id=${encodeURIComponent(this.project)}` };
      }
      if (analyses.length < 100) break;
    }
    return null;
  }
}
