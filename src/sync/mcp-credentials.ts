import { isDeepStrictEqual } from 'node:util';
import { isArmoryTokenRef, sameArmoryToken } from '../core/armory-tokens.ts';
import { BundleCredentials } from '../security/credentials-yaml.ts';
import { isRecord, privateMcpValues } from '../security/mcp-values.ts';
import type { SectionData, SectionId, WorkspacesSection } from '../schema/types.ts';
import type { McpExportSection } from '../adapters/mcp.ts';
import type { MergeSectionResult } from './merge.ts';

function owner(key: string): { section: SectionId; parts: string[] } | undefined {
  if (/^armory-oauth\/[a-f0-9]{32}\.json$/.test(key)) return { section: 'mcp', parts: [key] };
  let parts: unknown;
  try { parts = JSON.parse(key); } catch { return; }
  if (!Array.isArray(parts) || !parts.every(p => typeof p === 'string')) return;
  if (parts[0] === 'global') return { section: 'mcp', parts };
  if (parts[0] === 'workspace') return { section: 'workspaces', parts };
  if (parts[0] === 'patch') return { section: 'plugins', parts };
  if (parts[0] === 'settings' || parts[0] === 'ui' || parts[0] === 'providers') return {section:parts[0],parts};
}

function recordOf(data: SectionData, parts: string[]): unknown {
  if (isRecord(data)) {
    if (parts[0] === 'patch' && Array.isArray(data.patch)) return data.patch.find(row => row?.lineId === parts[1]);
    const records = parts[0] === 'providers' ? data.providers : data.namespaces;
    if (isRecord(records) && parts[1] && Object.hasOwn(records,parts[1])) return records[parts[1]];
  }
  if (parts[0] === 'global') return (data as McpExportSection).servers?.find(s => s.serverName === parts[1]);
  if (parts[0] !== 'workspace') return (data as McpExportSection).armoryTokens?.includes(parts[0]!.slice(13, -5));
  const files = (data as WorkspacesSection).workspaces?.find(w => w.id === parts[1])?.projectFiles;
  const servers = files?.find(f => f.path === '.dsh/mcp.json')?.mcp?.['mcpServers'];
  return isRecord(servers) ? servers[parts[2]!] : undefined;
}

function referencedCredentials(section: unknown, refs: ReadonlyMap<string,string>, found = new Set<string>()): Set<string> {
  if (typeof section === 'string') {
    if (refs.has(section)) found.add(section);
    for (const match of section.matchAll(/\$\{(?:env:)?([A-Za-z_]\w*)\}|\bprocess\.env\.([A-Za-z_]\w*)/g)) {
      const ref = match[1] ?? match[2];
      if (ref && refs.has(ref)) found.add(ref);
    }
  } else if (section && typeof section === 'object') {
    for (const value of Object.values(section)) referencedCredentials(value,refs,found);
  }
  return found;
}

const bindingSections: SectionId[] = ['settings','ui','providers','plugins','mcp','workspaces','self'];

/** Attached refs follow the chosen plugin settings. Unbound refs have their own explicit merge decision. */
export function addRefConflicts(sections: MergeSectionResult[], remote: Partial<Record<SectionId,SectionData>>,
  local: Partial<Record<SectionId,SectionData>>, creds: Map<string,string>, localRefs?: Map<string,string>) {
  const changed = new Map([...creds].filter(([key,value]) => localRefs?.get(key) !== value));
  if (!changed.size) return;
  const bound = new Set<string>();
  for (const id of bindingSections) {
    const refs = referencedCredentials(remote[id],changed);
    for (const ref of refs) bound.add(ref);
    if (refs.size) flagConflict(sections.find(s => s.id === id));
  }
  const unbound = [...changed.keys()].filter(ref => !bound.has(ref));
  if (!unbound.length) return;
  const status = (ref: string, configured: boolean) => ({ref,required:false,configured,hasValue:false});
  remote.credentialsStatus = {version:1,credentials:unbound.map(ref => status(ref,true))};
  local.credentialsStatus = {version:1,credentials:unbound.map(ref => status(ref,!!localRefs?.has(ref)))};
  sections.push({id:'credentialsStatus',decision:'conflict',conflicts:[{path:'$',kind:'key',reason:'section'}]});
}

function flagConflict(item: MergeSectionResult | undefined) {
  if (!item || item.decision !== 'skip') return;
  item.decision = 'conflict';
  delete item.merged;
  item.conflicts = [{path:'$',kind:'key',reason:'section'}];
}

export function markMcpCredentialConflicts(sections: MergeSectionResult[], remote: Map<string,string> | undefined,
  local: ReadonlyMap<string,string>): void {
  for (const [key, value] of privateMcpValues(remote) ?? []) {
    const section = owner(key)?.section;
    if (!section || local.get(key) === value || (isArmoryTokenRef(key) && sameArmoryToken(local.get(key),value))) continue;
    flagConflict(sections.find(s => s.id === section));
  }
}

/** Apply private values only to selected remote sections or servers actually taken from the remote. */
export function credentialsForMerge(apply: readonly MergeSectionResult[], remote: Partial<Record<SectionId, SectionData>>,
  credentials: Map<string,string> | undefined): BundleCredentials | undefined {
  const result = new BundleCredentials();
  if (credentials?.size) {
    for (const section of apply) {
      if (!section.merged || section.decision === 'keepLocal' || section.decision === 'skip') continue;
      if (section.id !== 'credentialsStatus' && !bindingSections.includes(section.id)) continue;
      const imported = referencedCredentials(remote[section.id], credentials);
      for (const ref of referencedCredentials(section.merged,credentials)) {
        if (imported.has(ref)) result.set(ref,credentials.get(ref)!);
      }
    }
  }
  for (const [key, value] of privateMcpValues(credentials) ?? []) {
    const scope = owner(key);
    if (!scope) continue;
    const section = apply.find(s => s.id === scope.section);
    const original = remote[scope.section];
    if (!section?.merged || !original || section.decision === 'keepLocal') continue;
    const chosen = recordOf(section.merged, scope.parts);
    if (section.decision === 'useRemote' || (chosen !== undefined && isDeepStrictEqual(chosen, recordOf(original, scope.parts)))) {
      result.mcp.set(key, value);
    }
  }
  return result.mcp.size || result.size ? result : undefined;
}
