import type { McpExportEntry, McpExportSection } from '../adapters/mcp.ts';
import type { GranularMerger } from './workspace-merge.ts';
import { mergeJsonValues } from './text-merge.ts';
import { isRecord } from '../utils/guards.ts';

function indexed(section: unknown) {
  if (!isRecord(section) || section.version !== 1 || !Array.isArray(section.servers)) return undefined;
  const servers = new Map<string,McpExportEntry>();
  for (const row of section.servers) {
    if (!isRecord(row) || typeof row.serverName !== 'string' || !row.serverName || servers.has(row.serverName)) return undefined;
    servers.set(row.serverName, row as unknown as McpExportEntry);
  }
  return { ...section, servers: Object.fromEntries(servers) };
}

/** Separate servers and separate fields can be edited concurrently. Argument order remains significant. */
export const mergeMcpSection: GranularMerger = (local, remote, ancestor) => {
  const l = indexed(local), r = indexed(remote), a = indexed(ancestor);
  if (!l || !r || (ancestor !== undefined && !a)) return undefined;
  const result = mergeJsonValues(a, l, r);
  if (!result.ok) return { merged: local, mergePoints: 0,
    conflicts: result.conflicts.map(c => ({ ...c, kind: 'key', autoMergeAttempted: true })) };
  const merged = result.merged as Omit<McpExportSection,'servers'> & { servers: Record<string,McpExportEntry> };
  return { merged: { ...merged, servers: Object.keys(merged.servers).sort().map(key => merged.servers[key]!) }, conflicts: [], mergePoints: 1 };
};
