import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { atomicWriteFile } from '../utils/atomic-write.js';
import { isENOENT } from '../utils/guards.js';
import { isRecord, privateMcpValues } from '../security/mcp-values.js';
const DIR = 'armory-oauth';
const ID = /^[a-f0-9]{32}$/;
const refOf = (id) => DIR + '/' + id + '.json';
export function isArmoryTokenRef(ref) {
    return /^armory-oauth\/[a-f0-9]{32}\.json$/.test(ref);
}
export function sameArmoryToken(a, b) {
    if (a === b)
        return true;
    if (a === undefined)
        return false;
    try {
        return isDeepStrictEqual(JSON.parse(a), JSON.parse(b));
    }
    catch {
        return false;
    }
}
async function directory(home) {
    const dir = path.join(home, DIR);
    const st = await fs.lstat(dir).catch(e => { if (!isENOENT(e))
        throw e; return null; });
    if (st && !st.isDirectory())
        throw new Error('Invalid Armory credential directory');
    return st ? dir : undefined;
}
function validRecord(id, text) {
    let record;
    try {
        record = JSON.parse(text);
    }
    catch {
        return false;
    }
    return isRecord(record) && typeof record.serverUrl === 'string'
        && createHash('sha256').update(record.serverUrl).digest('hex').slice(0, 32) === id;
}
async function read(home, id) {
    const dir = await directory(home);
    if (!dir || !ID.test(id))
        return undefined;
    const handle = await fs.open(path.join(dir, id + '.json'), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
        .catch(e => { if (!isENOENT(e))
        throw e; return undefined; });
    if (!handle)
        return undefined;
    try {
        const st = await handle.stat();
        if (!st.isFile() || st.size > 1024 * 1024)
            throw new Error('Invalid Armory credential file');
        const text = await handle.readFile('utf8');
        if (!validRecord(id, text))
            throw new Error('Invalid Armory credential record');
        return text;
    }
    finally {
        await handle.close();
    }
}
export async function collectArmoryTokens(ctx, options, selectedUrls) {
    if (!options.includeSecrets || !options.mcpSecrets)
        return [];
    const dir = await directory(ctx.homeDir);
    if (!dir)
        return [];
    const selected = new Set(selectedUrls.map(url => createHash('sha256').update(url).digest('hex').slice(0, 32)));
    const ids = [];
    for (const entry of (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.isFile() || !isArmoryTokenRef(DIR + '/' + entry.name))
            continue;
        const id = entry.name.slice(0, 32);
        if (options.includeItems?.mcp !== undefined && !selected.has(id))
            continue;
        const value = await read(ctx.homeDir, id);
        if (value !== undefined) {
            options.mcpSecrets.set(refOf(id), value);
            ids.push(id);
        }
    }
    return ids;
}
export async function planArmoryTokens(ctx, ids) {
    const values = privateMcpValues(ctx.decryptedCredentials);
    const items = [];
    for (const id of new Set(ids)) {
        const ref = refOf(id), value = values?.get(ref);
        if (!ID.test(id) || value === undefined)
            continue;
        const current = await read(ctx.target.homeDir, id);
        items.push({ id: 'armory-token:' + id, adapter: 'mcp',
            kind: !validRecord(id, value) ? 'Error' : sameArmoryToken(current, value) ? 'Skip' : current === undefined ? 'Create' : 'Conflict',
            severity: current === undefined ? 'info' : 'warning', description: ctx.msg('adapter.armoryCredential', { id }),
            target: { adapter: 'mcp', ref } });
    }
    return items;
}
export async function writeArmoryToken(ctx, id) {
    const raw = privateMcpValues(ctx.decryptedCredentials)?.get(refOf(id));
    if (!ID.test(id) || !raw || !validRecord(id, raw))
        throw new Error('Invalid Armory credential record');
    await directory(ctx.target.homeDir);
    await atomicWriteFile(path.join(ctx.target.homeDir, refOf(id)), raw, { mode: 0o600, symlink: 'reject' });
}
//# sourceMappingURL=armory-tokens.js.map