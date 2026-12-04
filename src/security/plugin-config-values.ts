import type { NamespaceInfo } from '../core/types.ts';
import { isRecord } from './mcp-values.ts';
import { scanAndRedact } from './secret-scanner.ts';

type Path = readonly string[];
export const hasPluginConfigValues = (id: string) => ['plugins','settings','providers','ui'].includes(id);
const own = (o: unknown, k: string): unknown =>
  o !== null && typeof o === 'object' && Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined;

/** Follow actual JSON keys. Dotted keys, array indices and provider names remain unambiguous. */
export function captureMasked(raw: unknown, masked: unknown, scope: Path, out: Map<string,string>): void {
  if (typeof raw === 'string' && raw !== '' && masked === '') {
    out.set(JSON.stringify(scope), raw);
  } else if (masked !== null && typeof masked === 'object') {
    for (const [key, value] of Object.entries(masked)) captureMasked(own(raw, key), value, [...scope, key], out);
  }
}

export function restoreMasked(masked: unknown, local: unknown, scope: Path, values?: ReadonlyMap<string,string>): unknown {
  if (masked === '') return values?.get(JSON.stringify(scope)) ?? (typeof local === 'string' ? local : '');
  if (Array.isArray(masked)) return masked.map((v, i) => restoreMasked(v, own(local, String(i)), [...scope, String(i)], values));
  if (isRecord(masked)) return Object.fromEntries(Object.entries(masked).map(([k,v]) =>
    [k, restoreMasked(v, own(local,k), [...scope,k], values)]));
  return masked;
}

/** DSH omits schema secret properties entirely. Only reinsert paths declared by the local schema. */
export function schemaSecretValues(publicValue: unknown, descriptor: NamespaceInfo, fullValue: unknown,
  scope: Path, values?: ReadonlyMap<string,string>, capture?: Map<string,string>): unknown {
  const result = structuredClone(publicValue);
  for (const { path } of descriptor.secrets) {
    if (!Array.isArray(path) || !path.length || path.some(k => typeof k !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(k))) continue;
    const key = JSON.stringify([...scope, ...path]);
    const local = path.reduce<unknown>((o,k) => own(o,k), fullValue);
    if (capture) {
      if (typeof local === 'string' && local !== '') capture.set(key, local);
      continue;
    }
    const parent = path.slice(0,-1).reduce<unknown>((o,k) => own(o,k), result);
    const value = values?.get(key) ?? local;
    if (parent !== null && typeof parent === 'object' && value !== undefined)
      Object.defineProperty(parent, path[path.length-1]!, { value, enumerable: true, writable: true, configurable: true });
  }
  return result;
}

/** Guard plain imports only where the local scanner actually recognized a secret. */
export function restoreConfig(value: unknown, local: unknown, scope: Path, values?: ReadonlyMap<string,string>): unknown {
  const kept = new Map<string,string>();
  if (local !== undefined) captureMasked(local, scanAndRedact(local).sanitized, scope, kept);
  if (values) for (const [k,v] of values) kept.set(k,v);
  return restoreMasked(value, undefined, scope, kept);
}

/** Capture only data that belongs to the selected, publicly visible record in this export. */
export function captureSectionValues(id: string, raw: unknown, masked: unknown, out: Map<string,string>): void {
  if (!isRecord(raw) || !isRecord(masked)) return;
  if (id === 'plugins' && Array.isArray(raw.patch) && Array.isArray(masked.patch)) {
    for (const [i,row] of raw.patch.entries()) {
      const safe = masked.patch[i];
      if (isRecord(row) && isRecord(safe) && typeof row.lineId === 'string')
        captureMasked(row.raw, safe.raw, ['patch',row.lineId], out);
    }
  }
  const field = id === 'settings' || id === 'ui' ? 'namespaces' : id === 'providers' ? 'providers' : undefined;
  if (!field || !isRecord(raw[field]) || !isRecord(masked[field])) return;
  for (const [name, record] of Object.entries(raw[field])) {
    const safe = own(masked[field],name);
    if (!isRecord(record) || !isRecord(safe)) continue;
    const payload = field === 'providers' ? 'raw' : 'value';
    captureMasked(record[payload], safe[payload], [id,name], out);
  }
}
