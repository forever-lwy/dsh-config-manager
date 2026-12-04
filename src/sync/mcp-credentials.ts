import { isDeepStrictEqual } from 'node:util';
import { BundleCredentials } from '../security/credentials-yaml.ts';
import { isRecord, privateMcpValues } from '../security/mcp-values.ts';
import type { SectionData, SectionId, WorkspacesSection } from '../schema/types.ts';
import type { McpExportSection } from '../adapters/mcp.ts';
import type { MergeSectionResult } from './merge.ts';

function owner(key: string): { section: 'mcp' | 'workspaces'; parts: string[] } | undefined {
  if (/^armory-oauth\/[a-f0-9]{32}\.json$/.test(key)) return { section: 'mcp', parts: [key] };
  let parts: unknown;
  try { parts = JSON.parse(key); } catch { return; }
  if (!Array.isArray(parts) || !parts.every(p => typeof p === 'string')) return;
  if (parts[0] === 'global') return { section: 'mcp', parts };
  if (parts[0] === 'workspace') return { section: 'workspaces', parts };
}

function serverOf(data: SectionData, parts: string[]): unknown {
  if (parts[0] === 'global') return (data as McpExportSection).servers?.find(s => s.serverName === parts[1]);
  if (parts[0] !== 'workspace') return (data as McpExportSection).armoryTokens?.includes(parts[0]!.slice(13, -5));
  const files = (data as WorkspacesSection).workspaces?.find(w => w.id === parts[1])?.projectFiles;
  const servers = files?.find(f => f.path === '.dsh/mcp.json')?.mcp?.['mcpServers'];
  return isRecord(servers) ? servers[parts[2]!] : undefined;
}

export function markMcpCredentialConflicts(sections: MergeSectionResult[], remote: Map<string,string> | undefined,
  local: ReadonlyMap<string,string>): void {
  for (const [key, value] of privateMcpValues(remote) ?? []) {
    const section = owner(key)?.section;
    if (!section || local.get(key) === value) continue;
    const item = sections.find(s => s.id === section);
    if (!item || item.decision !== 'skip') continue;
    // Public placeholders are equal even when the two private values differ.
    item.decision = 'conflict';
    delete item.merged;
    item.conflicts = [{ path: '$', kind: 'key', reason: 'section' }];
  }
}

/** Apply private values only to selected remote sections or servers actually taken from the remote. */
export function credentialsForMerge(apply: readonly MergeSectionResult[], remote: Partial<Record<SectionId, SectionData>>,
  credentials: Map<string,string> | undefined): BundleCredentials | undefined {
  const result = new BundleCredentials();
  for (const [key, value] of privateMcpValues(credentials) ?? []) {
    const scope = owner(key);
    if (!scope) continue;
    const section = apply.find(s => s.id === scope.section);
    const original = remote[scope.section];
    if (!section?.merged || !original || section.decision === 'keepLocal') continue;
    const chosen = serverOf(section.merged, scope.parts);
    if (section.decision === 'useRemote' || (chosen !== undefined && isDeepStrictEqual(chosen, serverOf(original, scope.parts)))) {
      result.mcp.set(key, value);
    }
  }
  return result.mcp.size ? result : undefined;
}
