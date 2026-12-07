/**
 * 散文件快照 → 临时标准导出 ZIP（从 SyncEngine 拆出以保持引擎精简；行为逐字不变）。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { isFileSection, SECTION_FILE_PREFIXES, SECTION_JSON_PATHS } from '../schema/config.ts';
import { buildManifest, CHECKSUMS_FILE, MANIFEST_FILE } from '../schema/manifest.ts';
import type { FilesSection, Platform, SectionId } from '../schema/types.ts';
import { buildChecksums } from '../utils/hashing.ts';
import { stringifyJsonSafe } from '../utils/json.ts';
import { writeZip } from '../utils/zip.ts';
import type { ZipWriteEntry } from '../utils/zip.ts';
import { isEncryptedSections } from './transport.ts';
import type { SyncSnapshot } from './transport.ts';
import { localProjects, mapMcpPaths, type WorkspaceRootPair } from './workspace-paths.ts';
import type { HostContext } from '../core/types.ts';
import type { McpExportSection } from '../adapters/mcp.ts';
import { portableConfig } from './portable-config.ts';
import type { WorkspacesSection } from '../schema/types.ts';

export async function localizeSyncSnapshot(snapshot: SyncSnapshot, roots: readonly WorkspaceRootPair[] | undefined, ctx: HostContext): Promise<SyncSnapshot> {
  if (isEncryptedSections(snapshot.sections)) return snapshot;
  const sections = { ...snapshot.sections };
  for (const id of ['settings','ui','providers','plugins','mcp'] as const) {
    const data = sections[id];
    if (data) sections[id] = portableConfig(id, data);
  }
  const mcp = sections.mcp as McpExportSection | undefined;
  if (Array.isArray(mcp?.servers)) sections.mcp = { ...mcp, servers: mcp.servers.map(server => mapMcpPaths(server,roots ?? [],'local')) };
  if (roots && sections.workspaces) sections.workspaces = localProjects(sections.workspaces as WorkspacesSection, roots, await ctx.workspace.listRecords());
  return { ...snapshot, sections };
}

export async function buildSnapshotZip(input: {
  snapshot: SyncSnapshot;
  portableIds: ReadonlySet<SectionId>;
  exporterVersion: string;
  zipDir?: string;
  keepCredentials?: boolean;
  stillEncryptedMessage: string;
}): Promise<string> {
  const { snapshot, portableIds } = input;
  if (isEncryptedSections(snapshot.sections)) {
    throw new Error(input.stillEncryptedMessage);
  }
  const entries: ZipWriteEntry[] = [];
  const sectionFlags = {} as Record<SectionId, boolean>;
  for (const sid of portableIds) {
    const data = snapshot.sections[sid];
    if (data === undefined) continue;
    sectionFlags[sid] = true;
    if (isFileSection(sid)) {
      const prefix = SECTION_FILE_PREFIXES[sid]!;
      const files = (data as FilesSection).files ?? [];
      for (const f of files) {
        entries.push({ name: `${prefix}${f.relativePath}`, data: f.data });
      }
    } else {
      const jsonPath = SECTION_JSON_PATHS[sid];
      if (jsonPath === undefined) continue;
      entries.push({ name: jsonPath, data: Buffer.from(stringifyJsonSafe(data, { space: 2 }), 'utf8') });
    }
  }
  const credentials = input.keepCredentials && snapshot.manifest.encrypted ? snapshot.credentials : undefined;
  if (credentials) entries.push({ name: 'security/secrets.enc', data: Buffer.from(credentials.data, 'base64') });
  const manifest = buildManifest({
    exporterVersion: input.exporterVersion,
    dshVersion: snapshot.manifest.dshVersion,
    platform: snapshot.manifest.platform as Platform,
    arch: 'unknown',
    sections: sectionFlags,
    containsSecrets: !!credentials,
    encrypted: !!credentials,
    encryption: credentials?.info ?? null,
    exportedAt: snapshot.createdAt,
    sourceHome: snapshot.manifest.sourceHome,
  });
  const contentEntries = entries.filter((e) => e.name !== MANIFEST_FILE && e.name !== CHECKSUMS_FILE);
  entries.push({
    name: CHECKSUMS_FILE,
    data: Buffer.from(stringifyJsonSafe(buildChecksums(contentEntries), { space: 2 }), 'utf8'),
  });
  entries.push({ name: MANIFEST_FILE, data: Buffer.from(stringifyJsonSafe(manifest, { space: 2 }), 'utf8') });

  const dir = await fs.mkdtemp(path.join(input.zipDir ?? os.tmpdir(), 'dsh-sync-pull-'));
  const zipPath = path.join(dir, 'snapshot.zip');
  await writeZip(zipPath, entries);
  return zipPath;
}
