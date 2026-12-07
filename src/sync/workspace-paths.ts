import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { WorkspaceProjectFile, WorkspaceRecord, WorkspacesSection } from '../schema/types.ts';
import { normalizePath } from '../utils/paths.ts';
import { isENOENT, isRecord } from '../utils/guards.ts';
import { atomicWriteFile } from '../utils/atomic-write.ts';
import type { SyncTransportType } from './sync-config.ts';

export interface WorkspaceRootPair { shared: string; local: string }

export function workspacePathKey(input: string): string {
  const p = normalizePath(input);
  return /^[a-z]:\//i.test(p) ? p.toLowerCase() : p;
}

function validRoot(p: unknown): p is string {
  return typeof p === 'string' && p.length < 2048 && !/[\x00-\x1f]/u.test(p)
    && /^(?:[A-Za-z]:[\\/]|\/(?!\/))/.test(p)
    && !p.split(/[\\/]/u).some(part => part === '.' || part === '..');
}

function rootPath(p: string): string {
  return /^[a-z]:[\\/]$/i.test(p) ? p.slice(0,2) + '/' : normalizePath(p);
}

export function parseWorkspaceRoots(raw: unknown): WorkspaceRootPair[] {
  if (!Array.isArray(raw) || raw.length > 64) throw new Error('Invalid workspace mapping');
  const pairs: WorkspaceRootPair[] = [];
  for (const row of raw) {
    if (!isRecord(row) || !validRoot(row.shared) || !validRoot(row.local)) throw new Error('Invalid workspace mapping');
    const pair = { shared: rootPath(row.shared), local: rootPath(row.local) };
    if (pairs.some(p => workspacePathKey(p.shared) === workspacePathKey(pair.shared)
      || workspacePathKey(p.local) === workspacePathKey(pair.local))) throw new Error('Ambiguous workspace mapping');
    pairs.push(pair);
  }
  // Already published paths can be seen again as ancestors. The two address spaces must be unambiguous.
  for (const { shared } of pairs) {
    for (const { local } of pairs) {
      const a = workspacePathKey(shared).replace(/\/$/, ''), b = workspacePathKey(local).replace(/\/$/, '');
      if (a === b || a.startsWith(b + '/') || b.startsWith(a + '/')) throw new Error('Overlapping workspace address spaces');
    }
  }
  return pairs;
}

// Device-local, outside the self adapter's whitelist. Each transport has its own address space.
export function readWorkspaceRoots(dir: string, channel: SyncTransportType): WorkspaceRootPair[] {
  try { return parseWorkspaceRoots(JSON.parse(readFileSync(path.join(dir, 'workspace-paths-' + channel + '.json'), 'utf8'))); }
  catch (error) { if (isENOENT(error)) return []; throw error; }
}

export async function writeWorkspaceRoots(dir: string, channel: SyncTransportType, roots: WorkspaceRootPair[]): Promise<void> {
  await atomicWriteFile(path.join(dir, 'workspace-paths-' + channel + '.json'), JSON.stringify(roots), { mode: 0o600 });
}

export function mappedWorkspacePath(input: string, roots: readonly WorkspaceRootPair[], to: 'shared' | 'local'): string {
  const from = to === 'shared' ? 'local' : 'shared';
  const original = normalizePath(input);
  const key = workspacePathKey(original);
  const match = roots.filter(pair => {
    const prefix = workspacePathKey(pair[from]).replace(/\/$/, '');
    return key === prefix || key.startsWith(prefix + '/');
  }).sort((a,b) => b[from].length - a[from].length)[0];
  if (!match) return original;
  return match[to].replace(/\/$/, '') + original.slice(match[from].replace(/\/$/, '').length);
}

/** Only absolute, explicitly mapped process paths travel between operating systems. */
export function mapMcpPaths<T extends object>(server: T, roots: readonly WorkspaceRootPair[], to: 'shared' | 'local'): T {
  const map = (value: unknown) => {
    if (!validRoot(value)) return value;
    const mapped = mappedWorkspacePath(value, roots, to);
    if (to === 'shared') return mapped;
    return /^[a-z]:\//i.test(mapped) ? mapped.replaceAll('/', '\\') : mapped;
  };
  const result: Record<string,unknown> = Object.fromEntries(Object.entries(server));
  for (const key of ['cwd','command']) if (typeof result[key] === 'string') result[key] = map(result[key]);
  if (Array.isArray(result.args)) result.args = result.args.map(map);
  return result as T;
}

function projectFiles(files: readonly WorkspaceProjectFile[], roots: readonly WorkspaceRootPair[], to: 'shared' | 'local'): WorkspaceProjectFile[] {
  return files.map(file => {
    const servers = file.mcp?.mcpServers;
    if (!isRecord(servers)) return file;
    return { ...file, mcp: { ...file.mcp, mcpServers: Object.fromEntries(Object.entries(servers).map(([name, server]) =>
      [name, isRecord(server) ? mapMcpPaths(server,roots,to) : server])) } };
  });
}

/** Project-only snapshots never depend on registry UUIDs, session lists, timestamps or display order. */
export function portableProjects(data: WorkspacesSection, roots: readonly WorkspaceRootPair[], privateValues?: Map<string,string>): WorkspacesSection {
  const ids = new Map<string,string>();
  const records = new Map<string, { id: string; files: Map<string,WorkspaceProjectFile> }>();
  for (const record of data.workspaces) {
    const shared = workspacePathKey(mappedWorkspacePath(record.path, roots, 'shared'));
    const id = 'project-' + createHash('sha256').update(shared).digest('hex');
    ids.set(record.id, id);
    const files = projectFiles(record.projectFiles ?? [], roots, 'shared');
    const project = records.get(shared) ?? { id, files: new Map<string,WorkspaceProjectFile>() };
    for (const file of files) {
      const previous = project.files.get(file.path);
      if (previous && !isDeepStrictEqual(previous,file)) throw new Error('Conflicting mapped workspace file: ' + shared + '/' + file.path);
      project.files.set(file.path,file);
    }
    records.set(shared,project);
  }
  const workspaces = [...records].map(([path,project]) => ({ id: project.id, path, sessionIds: [],
    projectFiles: [...project.files.values()].sort((a,b) => order(a.path,b.path)) }));
  for (const [key, value] of [...(privateValues ?? [])]) {
    if (!key.startsWith('["workspace",')) continue;
    const parts = JSON.parse(key) as string[];
    const id = ids.get(parts[1]!);
    if (id && id !== parts[1]) {
      const mapped = JSON.stringify([parts[0], id, ...parts.slice(2)]);
      if (privateValues!.has(mapped) && privateValues!.get(mapped) !== value) throw new Error('Ambiguous workspace credential');
      privateValues!.delete(key);
      privateValues!.set(mapped, value);
    }
  }
  return { version: 1, projectConfigOnly: true, workspaces: workspaces.sort((a,b) => order(a.path,b.path)) };
}

function order(a: string, b: string): number { return a < b ? -1 : a > b ? 1 : 0; }

export function localProjects(data: WorkspacesSection, roots: readonly WorkspaceRootPair[], registry: WorkspaceRecord[]): WorkspacesSection {
  const workspaces = data.workspaces.flatMap(rec => {
    if (!rec.projectFiles?.length) return [];
    const shared = workspacePathKey(mappedWorkspacePath(rec.path, roots, 'shared'));
    const matches = registry.filter(r => workspacePathKey(mappedWorkspacePath(r.path, roots, 'shared')) === shared);
    if (matches.length > 1) throw new Error('Ambiguous workspace mapping');
    return [{ id: rec.id, path: matches[0]?.path ?? mappedWorkspacePath(rec.path, roots, 'local'), sessionIds: [], projectFiles: projectFiles(rec.projectFiles,roots,'local') }];
  });
  return { version: 1, projectConfigOnly: true, workspaces };
}
