import { isProfilePatchRel, profilePatchRel } from '../core/patch-layers.ts';
import { namespaceOverrides } from '../core/namespace-overrides.ts';
import { portablePnpmWorkspace } from '../adapters/pnpm-workspace.ts';
import type { McpExportSection } from '../adapters/mcp.ts';
import type { ProviderExportSection } from '../adapters/providers.ts';
import { mapMcpPaths, type WorkspaceRootPair } from './workspace-paths.ts';
import type { PluginsSection, SectionData, SectionId, SettingsSection } from '../schema/types.ts';
import { isRecord } from '../utils/guards.ts';

function byName<T>(rows: readonly T[], key: (row: T) => string): T[] {
  return [...rows].sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
}

// A profile layer always installs into the receiving profile. The home layer is separate.
function portableLayer(file: string): string {
  return isProfilePatchRel(file) ? profilePatchRel(undefined) : file;
}

/** Used on outbound payloads, local observations and both generations of inbound snapshots. */
export function portableConfig(id: SectionId, data: SectionData, roots: readonly WorkspaceRootPair[] = []): SectionData {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  if (id === 'providers') {
    const settings = data as ProviderExportSection;
    if (!isRecord(settings.providers)) return data;
    return { ...settings, providers: Object.fromEntries(Object.entries(settings.providers).map(([name, record]) =>
      [name, isRecord(record) && 'revision' in record ? { ...record, revision: 0,
        ...(Array.isArray(record.secrets) ? { secrets: record.secrets.map(s => ({path:s.path,set:false})) } : {}) } : record])) };
  }
  if (id === 'settings' || id === 'ui') {
    const settings = data as SettingsSection;
    if (!isRecord(settings.namespaces)) return data;
    const namespaces = Object.fromEntries(Object.entries(settings.namespaces).map(([name, record]) => {
      if (!isRecord(record) || !Object.hasOwn(record, 'value')) return [name, record];
      const { base, applies: _applies, ...rest } = record;
      return [name, { ...rest, revision: 0,
        ...(base === undefined ? {} : { value: namespaceOverrides(record.value, base), syncOverrides: true as const }),
        secrets: byName(record.secrets ?? [], s => JSON.stringify(s.path)).map(s => ({ path: s.path, set: false })),
      }];
    }));
    return { ...settings, namespaces, ...(id === 'ui' ? { uiMigrationNotes: [] } : {}) };
  }
  if (id === 'plugins') {
    const plugins = data as PluginsSection;
    if (!Array.isArray(plugins.plugins) || !Array.isArray(plugins.patch)) return data;
    return { ...plugins,
      plugins: byName(plugins.plugins, p => p.name),
      patch: plugins.patch.map(row => ({ ...row, file: portableLayer(row.file) })),
      ...(typeof plugins.pnpmWorkspace === 'string' ? { pnpmWorkspace: portablePnpmWorkspace(plugins.pnpmWorkspace) } : {}),
    };
  }
  if (id === 'mcp') {
    const mcp = data as McpExportSection;
    if (!Array.isArray(mcp.servers)) return data;
    return { ...mcp, servers: byName(mcp.servers, s => s.serverName).map(server => {
      const { options, ...fields } = server;
      const active = options && Object.fromEntries(Object.entries(options).filter(([key,v]) => key !== 'disabled' || v === true));
      return { ...mapMcpPaths(fields,roots,'shared'), ...(server.sourceFile ? { sourceFile: portableLayer(server.sourceFile) } : {}),
        ...(active && Object.keys(active).length ? { options: active } : {}) };
    }), ...(mcp.connectors ? { connectors: { ...mcp.connectors, exportedAt: '1970-01-01T00:00:00.000Z' } } : {}) };
  }
  return data;
}
