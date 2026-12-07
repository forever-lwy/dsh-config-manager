import { isProfilePatchRel, profilePatchRel } from '../core/patch-layers.js';
import { namespaceOverrides } from '../core/namespace-overrides.js';
import { portablePnpmWorkspace } from '../adapters/pnpm-workspace.js';
import { mapMcpPaths } from './workspace-paths.js';
import { isRecord } from '../utils/guards.js';
function byName(rows, key) {
    return [...rows].sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
}
// A profile layer always installs into the receiving profile. The home layer is separate.
function portableLayer(file) {
    return isProfilePatchRel(file) ? profilePatchRel(undefined) : file;
}
/** Used on outbound payloads, local observations and both generations of inbound snapshots. */
export function portableConfig(id, data, roots = []) {
    if (!data || typeof data !== 'object' || Array.isArray(data))
        return data;
    if (id === 'providers') {
        const settings = data;
        if (!isRecord(settings.providers))
            return data;
        return { ...settings, providers: Object.fromEntries(Object.entries(settings.providers).map(([name, record]) => [name, isRecord(record) && 'revision' in record ? { ...record, revision: 0,
                    ...(Array.isArray(record.secrets) ? { secrets: record.secrets.map(s => ({ path: s.path, set: false })) } : {}) } : record])) };
    }
    if (id === 'settings' || id === 'ui') {
        const settings = data;
        if (!isRecord(settings.namespaces))
            return data;
        const namespaces = Object.fromEntries(Object.entries(settings.namespaces).map(([name, record]) => {
            if (!isRecord(record) || !Object.hasOwn(record, 'value'))
                return [name, record];
            const { base, applies: _applies, ...rest } = record;
            return [name, { ...rest, revision: 0,
                    ...(base === undefined ? {} : { value: namespaceOverrides(record.value, base), syncOverrides: true }),
                    secrets: byName(record.secrets ?? [], s => JSON.stringify(s.path)).map(s => ({ path: s.path, set: false })), }];
        }));
        return { ...settings, namespaces, ...(id === 'ui' ? { uiMigrationNotes: [] } : {}) };
    }
    if (id === 'plugins') {
        const plugins = data;
        if (!Array.isArray(plugins.plugins) || !Array.isArray(plugins.patch))
            return data;
        return { ...plugins,
            plugins: byName(plugins.plugins, p => p.name),
            patch: plugins.patch.map(row => ({ ...row, file: portableLayer(row.file) })),
            ...(typeof plugins.pnpmWorkspace === 'string' ? { pnpmWorkspace: portablePnpmWorkspace(plugins.pnpmWorkspace) } : {}),
        };
    }
    if (id === 'mcp') {
        const mcp = data;
        if (!Array.isArray(mcp.servers))
            return data;
        return { ...mcp, servers: byName(mcp.servers, s => s.serverName).map(server => {
                const { options, ...fields } = server;
                const active = options && Object.fromEntries(Object.entries(options).filter(([key, v]) => key !== 'disabled' || v === true));
                return { ...mapMcpPaths(fields, roots, 'shared'), ...(server.sourceFile ? { sourceFile: portableLayer(server.sourceFile) } : {}),
                    ...(active && Object.keys(active).length ? { options: active } : {}) };
            }), ...(mcp.connectors ? { connectors: { ...mcp.connectors, exportedAt: '1970-01-01T00:00:00.000Z' } } : {}) };
    }
    return data;
}
//# sourceMappingURL=portable-config.js.map