import { isDeepStrictEqual } from 'node:util';
import { isRecord } from '../utils/guards.ts';

/** DSH replaces a namespace over its inherited base. Arrays are complete values. */
export function namespaceOverrides(value: unknown, base: unknown): unknown {
  if (!isRecord(value) || !isRecord(base)) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, field]) => {
    if (Object.hasOwn(base, key) && isDeepStrictEqual(field, base[key])) return [];
    return [[key, namespaceOverrides(field, base[key])]];
  }));
}

export function effectiveNamespaceValue(base: unknown, overrides: unknown): unknown {
  if (!isRecord(base) || !isRecord(overrides)) return overrides;
  return { ...base, ...Object.fromEntries(Object.entries(overrides).map(([key, value]) =>
    [key, effectiveNamespaceValue(base[key], value)])) };
}
