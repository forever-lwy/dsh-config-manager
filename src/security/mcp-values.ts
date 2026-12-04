import { load } from 'js-yaml';
import { BundleCredentials, collectCredentialRefs, isSyncPasswordRef } from './credentials-yaml.ts';
import { redactArgs, redactUrl } from '../core/mcp-connector-store.ts';

type Config = Record<string, unknown>;
export type FieldScope = readonly string[];

export function isRecord(value: unknown): value is Config {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function packMcpValues(credentialYaml: string, values: ReadonlyMap<string, string>): string {
  let original: unknown;
  try { original = credentialYaml.trim() ? load(credentialYaml) : {}; } catch { throw new Error('Invalid DSH credentials document'); }
  if (original != null && !isRecord(original)) throw new Error('Invalid DSH credentials document');
  const refs = collectCredentialRefs(original);
  const root = isRecord(original) ? original : {};
  if (!values.size && !Object.hasOwn(root,'records') && !Object.hasOwn(root,'dshConfigManagerMcp') &&
      !Object.hasOwn(root,'dshConfigManagerConfig') && ![...Object.keys(root),...Object.keys(isRecord(root.refs) ? root.refs : {})].some(isSyncPasswordRef)) return credentialYaml;
  const mcp: [string,string][] = [], config: [string,string][] = [];
  for (const entry of values) {
    if (/^\["(?:patch|settings|ui|providers)",/.test(entry[0])) config.push(entry);
    else mcp.push(entry);
  }
  return JSON.stringify({version:1,refs:Object.fromEntries(refs),
    ...(mcp.length ? {dshConfigManagerMcp:Object.fromEntries(mcp)} : {}),
    ...(config.length ? {dshConfigManagerConfig:Object.fromEntries(config)} : {})});
}

export function privateMcpValues(credentials?: Map<string, string>): ReadonlyMap<string, string> | undefined {
  return credentials instanceof BundleCredentials ? credentials.mcp : undefined;
}

// Armory accepts arbitrary names in env and headers. A secret need not look like an API key.
// Keep only an exact environment reference portable without the credential, never its fallback.
function referenceOnly(value: string): boolean {
  return /^\$\{(?:env:)?[A-Za-z_][A-Za-z0-9_]*\}$/.test(value)
    || /^!!js (?:process\.env\.[A-Za-z_]\w*|\(process\.env\.[A-Za-z_]\w* \?\? ""\))$/.test(value);
}

export function protectMcpFields<T extends object>(config: T, scope: FieldScope, values?: Map<string, string>): T {
  const result = { ...config } as Config;
  function mask(value: string, path: string[], replacement = ''): string {
    if (value !== '') values?.set(JSON.stringify([...scope, ...path]), value);
    return replacement;
  }
  for (const field of ['env', 'headers']) {
    const entries = result[field];
    if (!isRecord(entries)) continue;
    result[field] = Object.fromEntries(Object.entries(entries).map(([key, value]) => [key,
      typeof value === 'string' && !referenceOnly(value) ? mask(value, [field, key]) : value]));
  }
  for (const field of ['command', 'cwd', 'url']) {
    const value = result[field];
    if (typeof value === 'string' && value.startsWith('!!js ') && !referenceOnly(value)) result[field] = mask(value, [field]);
  }
  const url = result.url;
  if (typeof url === 'string' && !referenceOnly(url)) {
    const safe = redactUrl(url);
    if (safe.redacted) result.url = mask(url, ['url'], safe.url);
  }
  if (Array.isArray(result.args)) {
    const args = result.args as string[];
    const safe = redactArgs(args).args ?? [];
    result.args = args.map((arg, i) => {
      if (typeof arg === 'string' && arg.startsWith('!!js ') && !referenceOnly(arg)) return mask(arg, ['args', String(i)]);
      return safe[i] !== arg ? mask(arg, ['args', String(i)], safe[i]) : arg;
    });
  }
  return result as T;
}

export function restoreMcpFields<T extends object>(config: T, local: Config | undefined, scope: FieldScope, values?: ReadonlyMap<string, string>): T {
  const result = { ...config } as Config;
  const maskedLocal = local && protectMcpFields(local, []);
  function restore(value: unknown, previous: unknown, previousMasked: unknown, path: string[]): unknown {
    return values?.get(JSON.stringify([...scope, ...path]))
      ?? ((value === '' || value === previousMasked) && typeof previous === 'string' ? previous : value);
  }
  for (const field of ['env', 'headers']) {
    const dict = result[field];
    if (!isRecord(dict)) continue;
    const prior = local?.[field];
    result[field] = Object.fromEntries(Object.entries(dict).map(([k,v]) => [k,
      restore(v, isRecord(prior) ? prior[k] : undefined, undefined, [field,k])]));
  }
  for (const field of ['command', 'cwd', 'url']) {
    if (typeof result[field] === 'string') result[field] = restore(result[field], local?.[field], maskedLocal?.[field], [field]);
  }
  if (Array.isArray(result.args)) {
    const prior = local?.args, masked = maskedLocal?.args;
    result.args = result.args.map((v, i) => restore(v, Array.isArray(prior) ? prior[i] : undefined,
      Array.isArray(masked) ? masked[i] : undefined, ['args',String(i)]));
  }
  return result as T;
}
