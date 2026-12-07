import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { normalizePath } from '../utils/paths.js';
import { isENOENT, isRecord } from '../utils/guards.js';
import { atomicWriteFile } from '../utils/atomic-write.js';
export function workspacePathKey(input) {
    const p = normalizePath(input);
    return /^[a-z]:\//i.test(p) ? p.toLowerCase() : p;
}
function validRoot(p) {
    return typeof p === 'string' && p.length < 2048 && !/[\x00-\x1f]/u.test(p)
        && /^(?:[A-Za-z]:[\\/]|\/(?!\/))/.test(p)
        && !p.split(/[\\/]/u).some(part => part === '.' || part === '..');
}
function rootPath(p) {
    return /^[a-z]:[\\/]$/i.test(p) ? p.slice(0, 2) + '/' : normalizePath(p);
}
export function parseWorkspaceRoots(raw) {
    if (!Array.isArray(raw) || raw.length > 64)
        throw new Error('Invalid workspace mapping');
    const pairs = [];
    for (const row of raw) {
        if (!isRecord(row) || !validRoot(row.shared) || !validRoot(row.local))
            throw new Error('Invalid workspace mapping');
        const pair = { shared: rootPath(row.shared), local: rootPath(row.local) };
        if (pairs.some(p => workspacePathKey(p.shared) === workspacePathKey(pair.shared)
            || workspacePathKey(p.local) === workspacePathKey(pair.local)))
            throw new Error('Ambiguous workspace mapping');
        pairs.push(pair);
    }
    // Already published paths can be seen again as ancestors. The two address spaces must be unambiguous.
    for (const { shared } of pairs) {
        for (const { local } of pairs) {
            const a = workspacePathKey(shared).replace(/\/$/, ''), b = workspacePathKey(local).replace(/\/$/, '');
            if (a === b || a.startsWith(b + '/') || b.startsWith(a + '/'))
                throw new Error('Overlapping workspace address spaces');
        }
    }
    return pairs;
}
// Device-local, outside the self adapter's whitelist. Each transport has its own address space.
export function readWorkspaceRoots(dir, channel) {
    try {
        return parseWorkspaceRoots(JSON.parse(readFileSync(path.join(dir, 'workspace-paths-' + channel + '.json'), 'utf8')));
    }
    catch (error) {
        if (isENOENT(error))
            return [];
        throw error;
    }
}
export async function writeWorkspaceRoots(dir, channel, roots) {
    await atomicWriteFile(path.join(dir, 'workspace-paths-' + channel + '.json'), JSON.stringify(roots), { mode: 0o600 });
}
export function mappedWorkspacePath(input, roots, to) {
    const from = to === 'shared' ? 'local' : 'shared';
    const original = normalizePath(input);
    const key = workspacePathKey(original);
    const match = roots.filter(pair => {
        const prefix = workspacePathKey(pair[from]).replace(/\/$/, '');
        return key === prefix || key.startsWith(prefix + '/');
    }).sort((a, b) => b[from].length - a[from].length)[0];
    if (!match)
        return original;
    return match[to].replace(/\/$/, '') + original.slice(match[from].replace(/\/$/, '').length);
}
/** Only absolute, explicitly mapped process paths travel between operating systems. */
export function mapMcpPaths(server, roots, to) {
    const map = (value) => {
        if (!validRoot(value))
            return value;
        const mapped = mappedWorkspacePath(value, roots, to);
        if (to === 'shared')
            return mapped;
        return /^[a-z]:\//i.test(mapped) ? mapped.replaceAll('/', '\\') : mapped;
    };
    const result = Object.fromEntries(Object.entries(server));
    for (const key of ['cwd', 'command'])
        if (typeof result[key] === 'string')
            result[key] = map(result[key]);
    if (Array.isArray(result.args))
        result.args = result.args.map(map);
    return result;
}
function projectFiles(files, roots, to) {
    return files.map(file => {
        const servers = file.mcp?.mcpServers;
        if (!isRecord(servers))
            return file;
        return { ...file, mcp: { ...file.mcp, mcpServers: Object.fromEntries(Object.entries(servers).map(([name, server]) => [name, isRecord(server) ? mapMcpPaths(server, roots, to) : server])) } };
    });
}
/** Project-only snapshots never depend on registry UUIDs, session lists, timestamps or display order. */
export function portableProjects(data, roots, privateValues) {
    const ids = new Map();
    const records = new Map();
    for (const record of data.workspaces) {
        const shared = workspacePathKey(mappedWorkspacePath(record.path, roots, 'shared'));
        const id = 'project-' + createHash('sha256').update(shared).digest('hex');
        ids.set(record.id, id);
        const files = projectFiles(record.projectFiles ?? [], roots, 'shared');
        const project = records.get(shared) ?? { id, files: new Map() };
        for (const file of files) {
            const previous = project.files.get(file.path);
            if (previous && !isDeepStrictEqual(previous, file))
                throw new Error('Conflicting mapped workspace file: ' + shared + '/' + file.path);
            project.files.set(file.path, file);
        }
        records.set(shared, project);
    }
    const workspaces = [...records].map(([path, project]) => ({ id: project.id, path, sessionIds: [],
        projectFiles: [...project.files.values()].sort((a, b) => order(a.path, b.path)) }));
    for (const [key, value] of [...(privateValues ?? [])]) {
        if (!key.startsWith('["workspace",'))
            continue;
        const parts = JSON.parse(key);
        const id = ids.get(parts[1]);
        if (id && id !== parts[1]) {
            const mapped = JSON.stringify([parts[0], id, ...parts.slice(2)]);
            if (privateValues.has(mapped) && privateValues.get(mapped) !== value)
                throw new Error('Ambiguous workspace credential');
            privateValues.delete(key);
            privateValues.set(mapped, value);
        }
    }
    return { version: 1, projectConfigOnly: true, workspaces: workspaces.sort((a, b) => order(a.path, b.path)) };
}
function order(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
export function localProjects(data, roots, registry) {
    const workspaces = data.workspaces.flatMap(rec => {
        if (!rec.projectFiles?.length)
            return [];
        const shared = workspacePathKey(mappedWorkspacePath(rec.path, roots, 'shared'));
        const matches = registry.filter(r => workspacePathKey(mappedWorkspacePath(r.path, roots, 'shared')) === shared);
        if (matches.length > 1)
            throw new Error('Ambiguous workspace mapping');
        return [{ id: rec.id, path: matches[0]?.path ?? mappedWorkspacePath(rec.path, roots, 'local'), sessionIds: [], projectFiles: projectFiles(rec.projectFiles, roots, 'local') }];
    });
    return { version: 1, projectConfigOnly: true, workspaces };
}
//# sourceMappingURL=workspace-paths.js.map