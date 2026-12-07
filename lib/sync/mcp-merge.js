import { mergeJsonValues } from './text-merge.js';
import { isRecord } from '../utils/guards.js';
function indexed(section) {
    if (!isRecord(section) || section.version !== 1 || !Array.isArray(section.servers))
        return undefined;
    const servers = new Map();
    for (const row of section.servers) {
        if (!isRecord(row) || typeof row.serverName !== 'string' || !row.serverName || servers.has(row.serverName))
            return undefined;
        servers.set(row.serverName, row);
    }
    return { ...section, servers: Object.fromEntries(servers) };
}
/** Separate servers and separate fields can be edited concurrently. Argument order remains significant. */
export const mergeMcpSection = (local, remote, ancestor) => {
    const l = indexed(local), r = indexed(remote), a = indexed(ancestor);
    if (!l || !r || (ancestor !== undefined && !a))
        return undefined;
    const result = mergeJsonValues(a, l, r);
    if (!result.ok)
        return { merged: local, mergePoints: 0,
            conflicts: result.conflicts.map(c => ({ ...c, kind: 'key', autoMergeAttempted: true })) };
    const merged = result.merged;
    return { merged: { ...merged, servers: Object.keys(merged.servers).sort().map(key => merged.servers[key]) }, conflicts: [], mergePoints: 1 };
};
//# sourceMappingURL=mcp-merge.js.map