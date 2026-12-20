import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IsolatedRunner } from './isolated-runtime.ts';
import { privateDirectory } from './isolated-runtime.ts';
import { inside, sha } from './security.ts';
import { passed } from './execution.ts';
import type { Task } from './model.ts';
import type { ShiftRepository } from './shift.ts';
export type ChangedSource = { path: string; content: string; mode: '100644' | '100755' };
export function worktreeManager(runner: IsolatedRunner, gitExecutable: string, repository: ShiftRepository, task: Readonly<Task>) {
  const root = inside(process.cwd(), repository.localRoot);
  const git = async (cwd: string, revision: string, args: string[], signal?: AbortSignal) => {
    const result = await runner.run({ executable: gitExecutable, args: ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'commit.gpgsign=false', ...args] }, cwd, revision, signal, 'git');
    if (!passed(result)) throw new Error('Isolated Git command failed');
    return result.stdout;
  };
  const head = async (cwd: string, signal?: AbortSignal) => sha((await git(cwd, task.input.candidateSha, ['rev-parse', 'HEAD'], signal)).trim());
  const clean = async (cwd: string, revision: string, signal?: AbortSignal) => {
    if (await head(cwd, signal) !== revision || (await git(cwd, revision, ['status', '--porcelain=v1', '--untracked-files=all'], signal)).trim()) throw new Error('Worktree is not clean at the expected immutable revision');
  };
  return { git, head, clean,
    prepare: async (label: 'baseline' | 'changed' | 'repair' | 'verify', revision: string, signal?: AbortSignal): Promise<string> => {
      sha(revision);
      if (!/^[a-f0-9]{64}$/.test(task.id)) throw new Error('Invalid task identity');
      const parent = privateDirectory(root, `.nightcontract-worktrees/${task.id}`), path = join(parent, label);
      // Reconcile the actual worktree, not just a receipt which could lag a crash.
      const list = await git(root, revision, ['worktree', 'list', '--porcelain', '-z'], signal);
      const registered = list.split('\0').some(field => field === `worktree ${path.replaceAll('\\', '/')}` || field === `worktree ${path}`);
      if (!registered) await git(root, revision, ['worktree', 'add', '--detach', path, revision], signal);
      inside(root, path);
      if (await head(path, signal) !== revision) throw new Error('Existing worktree revision mismatch; human reconciliation required');
      return path;
    },
    changes: async (cwd: string, editable: string[], signal?: AbortSignal): Promise<ChangedSource[]> => {
      if (await head(cwd, signal) !== task.input.candidateSha) throw new Error('Repair changed Git HEAD unexpectedly');
      const status = await git(cwd, task.input.candidateSha, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], signal);
      const entries = status.split('\0').filter(Boolean);
      if (!entries.length || entries.some(entry => !/^(?: M |M {2}|MM )/.test(entry) || !editable.includes(entry.slice(3)))) throw new Error('Missing diff or protected/untracked change');
      if ((await git(cwd, task.input.candidateSha, ['diff', 'HEAD', '--summary'], signal)).trim()) throw new Error('Mode, symlink, rename or file creation is not an allowed repair');
      const result: ChangedSource[] = [];
      for (const entry of entries) {
        const path = entry.slice(3), full = inside(cwd, path);
        if (lstatSync(full).isSymbolicLink() || !lstatSync(full).isFile()) throw new Error('Repair source must be a regular existing file');
        const bytes = readFileSync(full); if (bytes.length > 262144 || bytes.includes(0)) throw new Error('Source exceeds publication bounds');
        const content = bytes.toString('utf8');
        if (!Buffer.from(content).equals(bytes)) throw new Error('Only valid UTF-8 source may be published');
        const mode = (await git(cwd, task.input.candidateSha, ['ls-tree', 'HEAD', '--', path], signal)).split(' ')[0];
        if (mode !== '100644' && mode !== '100755') throw new Error('Unsupported tracked source mode');
        result.push({ path, content, mode });
      }
      return result;
    },
    describe: async (cwd: string, signal?: AbortSignal) => {
      const fields = (await git(cwd, task.input.candidateSha, ['show', '--no-patch', '--format=%H%x00%T%x00%P%x00%B%x00%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI', 'HEAD'], signal)).trimEnd().split('\0');
      const [revision, tree, parent, message, an, ae, ad, cn, ce, cd] = fields;
      if (fields.length !== 10 || !revision || !tree || parent !== task.input.candidateSha || !message || !an || !ae || !ad || !cn || !ce || !cd) throw new Error('Invalid candidate commit metadata');
      return { revision: sha(revision), tree: sha(tree), parent: sha(parent), message, author: { name: an, email: ae, date: ad }, committer: { name: cn, email: ce, date: cd } };
    },
    commit: async (cwd: string, paths: string[], signal?: AbortSignal): Promise<string> => {
      await git(cwd, task.input.candidateSha, ['add', '--', ...paths], signal);
      await git(cwd, task.input.candidateSha, ['-c', 'user.name=NightContract', '-c', 'user.email=nightcontract@localhost', 'commit', '-m', `Restore API compatibility for ${task.id.slice(0, 16)}`], signal);
      const revision = await head(cwd, signal); await clean(cwd, revision, signal); return revision;
    }
  };
}
