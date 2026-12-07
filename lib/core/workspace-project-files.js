import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { sha256Hex } from '../utils/hashing.js';
import { atomicWriteFile } from '../utils/atomic-write.js';
import { isENOENT } from '../utils/guards.js';
import { isPathSafe, isSensitiveHomeRel, normalizePath } from '../utils/paths.js';
import { isRecord, privateMcpValues, protectMcpFields, restoreMcpFields } from '../security/mcp-values.js';
import { msgOf } from './messages.js';
const MCP = '.dsh/mcp.json';
const SKILL_DIRS = ['.agents/skills', '.dsh/skills'];
export const PROJECT_FILES_LIMIT = 64 * 1024 * 1024;
const MAX_FILES = 10000;
export function validProjectPath(rel) {
    if (rel === MCP)
        return true;
    if (isSensitiveHomeRel(rel) || !isPathSafe(rel, { strict: true }) || rel.includes('\\'))
        return false;
    const parts = rel.split('/');
    return parts.length >= 4 && SKILL_DIRS.includes(parts.slice(0, 2).join('/'))
        && !parts.some(p => p === '.git' || p === 'node_modules');
}
function validDocument(value) {
    return isRecord(value) && (value.mcpServers === undefined || (isRecord(value.mcpServers)
        && Object.values(value.mcpServers).every(isRecord))) &&
        (value.exclude === undefined || (Array.isArray(value.exclude) && value.exclude.every(v => typeof v === 'string')));
}
export function validProjectFile(file) {
    if (!isRecord(file) || typeof file.path !== 'string' || !validProjectPath(file.path))
        return false;
    if (file.path === MCP)
        return validDocument(file.mcp) && file.base64 === undefined;
    return typeof file.base64 === 'string' && file.base64.length <= Math.ceil(PROJECT_FILES_LIMIT / 3) * 4
        && file.base64.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(file.base64)
        && file.mcp === undefined && (file.executable === undefined || typeof file.executable === 'boolean');
}
function transformMcp(document, transform) {
    if (!isRecord(document.mcpServers))
        return document;
    return { ...document, mcpServers: Object.fromEntries(Object.entries(document.mcpServers)
            .map(([name, value]) => [name, transform(name, value)])) };
}
function parseMcp(bytes) {
    let doc;
    try {
        doc = JSON.parse(Buffer.from(bytes).toString('utf8'));
    }
    catch { /* never include JSON text in diagnostics */ }
    if (!validDocument(doc))
        throw new Error('Invalid workspace MCP configuration');
    return doc;
}
function sameRoot(a, b) {
    return process.platform === 'win32' ? normalizePath(a).toLowerCase() === normalizePath(b).toLowerCase() : normalizePath(a) === normalizePath(b);
}
/** File I/O is limited to the Armory paths beneath an actual DSH workspace. */
export class WorkspaceProjectFiles {
    registry;
    constructor(registry) { this.registry = registry; }
    async registered(root) {
        return (await this.registry.listRecords()).some(rec => sameRoot(rec.path, root));
    }
    async location(root, rel) {
        if (!path.isAbsolute(root) || root.split(/[\\/]/).includes('..') || path.resolve(root) === path.parse(root).root
            || !validProjectPath(rel))
            throw new Error('Invalid workspace file target');
        const absoluteRoot = path.resolve(root);
        const parsed = path.parse(absoluteRoot);
        let abs = parsed.root;
        for (const part of [...absoluteRoot.slice(parsed.root.length).split(path.sep), ...rel.split('/')]) {
            abs = path.join(abs, part);
            const st = await fs.lstat(abs).catch(error => { if (!isENOENT(error))
                throw error; return null; });
            if (st?.isSymbolicLink())
                throw new Error('Linked workspace file');
        }
        return abs;
    }
    async read(root, rel) {
        const abs = await this.location(root, rel);
        const file = await fs.open(abs, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
            .catch(error => { if (!isENOENT(error))
            throw error; return null; });
        if (!file)
            return null;
        try {
            if (!await this.registered(root))
                throw new Error('Register the target workspace before importing existing files');
            const st = await file.stat();
            if (!st.isFile() || st.size > PROJECT_FILES_LIMIT)
                throw new Error('Unsupported workspace file size or type');
            return { bytes: await file.readFile(), mode: st.mode & 0o777 };
        }
        finally {
            await file.close();
        }
    }
    async write(root, rel, bytes, mode) {
        if (!await this.registered(root))
            throw new Error('Target workspace is not registered');
        const abs = await this.location(root, rel);
        if (bytes === null) {
            await fs.unlink(abs).catch(error => { if (!isENOENT(error))
                throw error; });
            return;
        }
        await atomicWriteFile(abs, bytes, { symlink: 'reject', ...(mode === undefined ? {} : { mode }) });
    }
    async collect(rec, opts, budget) {
        if (opts.projectConfigOnly && !(await fs.lstat(rec.path)).isDirectory())
            throw new Error('Workspace directory unavailable');
        const files = [];
        const add = async (rel) => {
            const local = await this.read(rec.path, rel);
            if (!local)
                return;
            budget.remaining -= local.bytes.length;
            if (budget.remaining < 0 || ++budget.files > MAX_FILES)
                throw new Error('Workspace project files exceed the export limit');
            if (rel === MCP) {
                const mcp = transformMcp(parseMcp(local.bytes), (name, config) => protectMcpFields(config, ['workspace', rec.id, name], opts.includeSecrets ? opts.mcpSecrets : undefined));
                files.push({ path: rel, mcp });
            }
            else {
                files.push({ path: rel, base64: local.bytes.toString('base64'), ...(opts.projectConfigOnly && process.platform !== 'win32'
                        ? { executable: Boolean(local.mode & 0o111) } : local.mode & 0o111 ? { executable: true } : {}) });
            }
        };
        const list = async (dir) => {
            const abs = path.join(rec.path, dir);
            const st = await fs.lstat(abs).catch(error => { if (!isENOENT(error))
                throw error; return null; });
            if (!st?.isDirectory() || path.relative(await fs.realpath(abs), abs) !== '')
                return [];
            return (await fs.readdir(abs, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
        };
        const walk = async (dir) => {
            for (const entry of await list(dir)) {
                const rel = dir + '/' + entry.name;
                if (!validProjectPath(rel))
                    continue;
                if (entry.isDirectory())
                    await walk(rel);
                else if (entry.isFile())
                    await add(rel);
            }
        };
        if ((await list('.dsh')).some(entry => entry.name === 'mcp.json' && entry.isFile()))
            await add(MCP);
        for (const dir of SKILL_DIRS) {
            for (const skill of await list(dir)) {
                if (!skill.isDirectory())
                    continue;
                const folder = dir + '/' + skill.name;
                if (!(await list(folder)).some(entry => entry.name === 'SKILL.md' && entry.isFile()))
                    continue;
                await walk(folder);
            }
        }
        return files;
    }
}
export function projectFileId(id, rel) {
    return 'workspace-file:' + encodeURIComponent(id) + ':' + rel;
}
export function desiredProjectFile(rec, file, local, credentials, projectOnly = false) {
    if (file.path !== MCP) {
        const executable = file.executable ?? (projectOnly && Boolean((local?.mode ?? 0) & 0o111));
        return { bytes: Buffer.from(file.base64, 'base64'), mode: executable ? 0o700 : 0o600 };
    }
    const old = local ? parseMcp(local.bytes) : {};
    const servers = isRecord(old.mcpServers) ? old.mcpServers : {};
    const next = transformMcp(file.mcp, (name, value) => restoreMcpFields(value, isRecord(servers[name]) ? servers[name] : undefined, ['workspace', rec.id, name], privateMcpValues(credentials)));
    return { bytes: Buffer.from(JSON.stringify(next, null, 2) + '\n'), mode: 0o600 };
}
export function projectFileMatches(file, current, desired) {
    return file.path === MCP ? isDeepStrictEqual(parseMcp(current.bytes), parseMcp(desired.bytes))
        : current.bytes.equals(desired.bytes) && (process.platform === 'win32' || Boolean(current.mode & 0o111) === Boolean(desired.mode & 0o111));
}
export function projectRemovalFingerprint(file) {
    return file.mode + '-' + sha256Hex(file.bytes);
}
export async function planProjectFiles(ctx, records, credentials, registeredOnly = false) {
    const items = [];
    const registry = await ctx.workspace.listRecords();
    const ids = new Set();
    for (const rec of records) {
        const target = registry.find(local => sameRoot(local.path, rec.path))
            ?? (registeredOnly ? undefined : registry.find(local => local.id === rec.id));
        const root = target?.path ?? rec.path;
        for (const file of rec.projectFiles ?? []) {
            const id = projectFileId(rec.id, file.path);
            if (ids.has(id))
                continue;
            ids.add(id);
            const label = (rec.title ?? rec.path) + ' / ' + file.path;
            if (registeredOnly && !target) {
                items.push({ id, adapter: 'workspaces', kind: 'Error', severity: 'error', unitId: 'workspace:' + rec.id,
                    description: msgOf(ctx)('adapter.workspaceTargetUnmapped', { path: rec.path }) });
                continue;
            }
            try {
                if (!ctx.projectFiles || !validProjectFile(file))
                    throw new Error('Invalid workspace project file target');
                const current = await ctx.projectFiles.read(root, file.path);
                const next = desiredProjectFile(rec, file, current, credentials, registeredOnly);
                const same = current && projectFileMatches(file, current, next);
                items.push({ id, adapter: 'workspaces', unitId: 'workspace:' + rec.id,
                    kind: same ? 'Skip' : current ? 'Conflict' : 'Create', description: label, severity: current && !same ? 'warning' : 'info',
                    target: { adapter: 'workspaces', workspacePath: root, ref: file.path } });
            }
            catch {
                items.push({ id, adapter: 'workspaces', unitId: 'workspace:' + rec.id, kind: 'Error', severity: 'error',
                    description: msgOf(ctx)('adapter.workspaceFileUnavailable', { path: label }) });
            }
        }
    }
    return items;
}
//# sourceMappingURL=workspace-project-files.js.map