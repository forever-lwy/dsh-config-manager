import { isDeepStrictEqual } from 'node:util';
import { readPatchChainIndex } from '../core/patch-chain.ts';
import { profilePatchRel, USER_PATCH_FILE } from '../core/patch-layers.ts';
import type { HostContext, ImportContext, PlanItem } from '../core/types.ts';
import { isRecord } from '../security/mcp-values.ts';

export const TITLE_NS = 'session-title-pattern';
const PACKAGE = 'dsh-session-title-pattern';
const fields = new Map<string, 'number' | 'string'>([
  ['template', 'string'], ['provider', 'string'], ['model', 'string'], ['maxBytes', 'number'],
  ['retitleEvery', 'number'], ['timeoutMs', 'number'], ['maxOutputTokens', 'number'], ['maxInputBytes', 'number'],
]);

function titleConfig(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && Object.entries(value).every(([key, v]) => fields.get(key) === typeof v);
}

/** A disabled bundle still owns its settings row even though DSH omits its runtime descriptor. */
export async function inactiveTitle(ctx: HostContext) {
  const chain = await readPatchChainIndex(ctx.patchFile);
  const owner = chain.index?.get(TITLE_NS);
  if (owner?.name !== PACKAGE || !owner.insertLayers.length || chain.failures.length) return;
  const profile = profilePatchRel(ctx.profile);
  let file = profile;
  let raw: Record<string, unknown> = { id: TITLE_NS };
  let config: Record<string, unknown> = {};
  for (const layer of [profile, USER_PATCH_FILE]) {
    const row = (await ctx.patchFile.readPatchLines(layer)).find(entry => entry.lineId === TITLE_NS);
    if (!row) continue;
    if (!isRecord(row.raw) || (row.raw.config !== undefined && !titleConfig(row.raw.config))) return;
    file = layer;
    raw = row.raw;
    config = { ...config, ...(row.raw.config ?? {}) };
  }
  return { file, raw, config };
}

export async function planInactiveTitle(ctx: ImportContext, value: unknown): Promise<PlanItem | undefined> {
  if (!titleConfig(value)) return;
  const local = await inactiveTitle(ctx.target);
  if (!local) return;
  const kind = Object.entries(value).every(([key, v]) => isDeepStrictEqual(local.config[key], v)) ? 'Skip'
    : Object.keys(local.config).length ? 'Conflict' : 'Create';
  return { id: 'settings:' + TITLE_NS, adapter: 'settings', kind, severity: kind === 'Conflict' ? 'warning' : 'info',
    description: ctx.msg('adapter.titleProfileSettings'), target: { adapter: 'plugins', ref: TITLE_NS, file: local.file } };
}

export async function applyInactiveTitle(ctx: ImportContext, item: PlanItem, value: unknown) {
  const local = await inactiveTitle(ctx.target);
  if (!local || !titleConfig(value) || item.target?.file !== local.file) return { ok: false, message: ctx.msg('adapter.settingsUnregistered', { ns: TITLE_NS }) };
  await ctx.target.patchFile.applyPatchChanges(local.file, [{ lineId: TITLE_NS, action: 'update',
    raw: { ...local.raw, config: { ...(isRecord(local.raw.config) ? local.raw.config : {}), ...value } } }]);
  return { ok: true, message: ctx.msg('adapter.titleProfileSettings') };
}
