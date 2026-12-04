import { isDeepStrictEqual } from 'node:util';
import { resolveFileTargetWithFs } from '../core/backup.js';
import { pluginSettingRef, pluginSettingsStores as stores } from '../core/plugin-settings-registry.js';
import { isRecord, privateMcpValues } from '../security/mcp-values.js';
import { restoreConfig } from '../security/plugin-config-values.js';
export const FILE_NS = 'plugin-file/';
const maxBytes = 8 * 1024 * 1024;
const scope = (name) => ['settings', name];
function location(ctx, store) {
    const ref = pluginSettingRef(store, ctx.profile);
    if (!ref.startsWith('@$/') && !ctx.homeFs)
        return;
    return { ...resolveFileTargetWithFs(ctx, 'pluginData', ref), ref };
}
function project(store, doc) {
    if (store.versioned) {
        if (!Number.isSafeInteger(doc.revision) || Number(doc.revision) < 0 || !isRecord(doc.config))
            throw new Error('Invalid plugin configuration revision or config');
        return doc.config;
    }
    if (store.fields)
        return Object.fromEntries(store.fields.filter(k => Object.hasOwn(doc, k)).map(k => [k, doc[k]]));
    return doc;
}
async function readStore(ctx, store) {
    const loc = location(ctx, store);
    if (!loc)
        return;
    await loc.fs.checkConfinedFile?.(loc.rel);
    if (!await loc.fs.exists(loc.rel))
        return;
    if ((await loc.fs.statSize?.(loc.rel) ?? 0) > maxBytes)
        throw new Error('Plugin configuration is too large');
    const bytes = await loc.fs.readFile(loc.rel);
    if (bytes.length > maxBytes)
        throw new Error('Plugin configuration is too large');
    let doc;
    try {
        doc = JSON.parse(new TextDecoder().decode(bytes));
    }
    catch {
        throw new Error('Invalid plugin configuration JSON');
    }
    if (!isRecord(doc))
        throw new Error('Invalid plugin configuration');
    return { doc, value: project(store, doc) };
}
export async function collectPluginFiles(ctx, options, result, warnings) {
    for (const [id, store] of stores) {
        const name = FILE_NS + id;
        if (options.includeItems?.settings && !options.includeItems.settings.includes('settings:' + name))
            continue;
        if (store.privateAccount && (!options.includeSecrets || !options.mcpSecrets)) {
            const loc = location(ctx, store);
            if (loc && await loc.fs.exists(loc.rel))
                result[name] = { value: { account: '' }, revision: 0, secrets: [] };
            continue;
        }
        try {
            const saved = await readStore(ctx, store);
            if (!saved || !Object.keys(saved.value).length)
                continue;
            let value = saved.value;
            if (store.privateAccount) {
                // Bind the token to its endpoint/account. Never combine one side's token with the other's URL.
                if (!options.includeSecrets || !options.mcpSecrets)
                    continue;
                options.mcpSecrets.set(JSON.stringify([...scope(name), 'account']), JSON.stringify(value));
                value = { account: '' };
            }
            result[name] = { value, revision: 0, secrets: [] };
        }
        catch (err) {
            warnings.push(ctx.msg?.('adapter.settingsNsReadFailed', { name, reason: err instanceof Error ? err.message : String(err) }) ?? ('Cannot read ' + name));
        }
    }
}
function desired(name, store, value, local, ctx) {
    if (!isRecord(value))
        throw new Error('Invalid plugin configuration record');
    const values = privateMcpValues(ctx.decryptedCredentials);
    if (store.privateAccount) {
        const packed = values?.get(JSON.stringify([...scope(name), 'account']));
        if (!packed)
            return;
        const doc = JSON.parse(packed);
        if (!isRecord(doc))
            throw new Error('Invalid plugin account configuration');
        return doc;
    }
    const incoming = store.fields ? project(store, value) : value;
    return restoreConfig(incoming, local, scope(name), values);
}
export async function pluginFileItem(ctx, name, rec, apply) {
    const id = 'settings:' + name;
    const store = stores.get(name.slice(FILE_NS.length));
    const loc = store && location(ctx.target, store);
    function item(kind, ref) {
        return { adapter: 'settings', id, kind, description: name.slice(FILE_NS.length),
            severity: ['Warning', 'Conflict', 'MissingDependency'].includes(kind) ? 'warning' : 'info',
            ...(ref ? { target: { adapter: 'pluginData', ref } } : {}) };
    }
    if (!store || !loc)
        return item('MissingDependency');
    const old = await readStore(ctx.target, store);
    const value = desired(name, store, rec.value, old?.value, ctx);
    if (value === undefined || isDeepStrictEqual(old?.value, value))
        return item('Skip');
    const change = item(old ? 'Conflict' : 'Create', loc.ref);
    if (apply) {
        if (store.versioned && await ctx.target.savePluginConfig?.(name === FILE_NS + 'context-recall' ? 'contextRecall' : 'instabox', value, Number(old?.doc.revision ?? 0)))
            return { ...change, needsRestart: false };
        let doc = value;
        if (store.versioned)
            doc = { ...old?.doc, revision: Number(old?.doc.revision ?? 0) + 1, config: value };
        if (store.fields)
            doc = { ...Object.fromEntries(Object.entries(old?.doc ?? {}).filter(([k]) => !store.fields.includes(k))), ...value };
        const bytes = Buffer.from(JSON.stringify(doc, null, 2) + '\n');
        if (bytes.length > maxBytes)
            throw new Error('Plugin configuration is too large');
        const latest = await readStore(ctx.target, store);
        if (!isDeepStrictEqual(latest?.doc, old?.doc))
            throw new Error('Plugin configuration changed during import');
        await loc.fs.writeFile(loc.rel, bytes);
    }
    return { ...change, needsRestart: apply && (store.versioned === true || name === FILE_NS + 'dshmarket/preferences') };
}
//# sourceMappingURL=plugin-settings-files.js.map