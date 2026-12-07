import { isDeepStrictEqual } from 'node:util';
import { isRecord } from '../utils/guards.js';
/** DSH replaces a namespace over its inherited base. Arrays are complete values. */
export function namespaceOverrides(value, base) {
    if (!isRecord(value) || !isRecord(base))
        return value;
    return Object.fromEntries(Object.entries(value).flatMap(([key, field]) => {
        if (Object.hasOwn(base, key) && isDeepStrictEqual(field, base[key]))
            return [];
        return [[key, namespaceOverrides(field, base[key])]];
    }));
}
export function effectiveNamespaceValue(base, overrides) {
    if (!isRecord(base) || !isRecord(overrides))
        return overrides;
    return { ...base, ...Object.fromEntries(Object.entries(overrides).map(([key, value]) => [key, effectiveNamespaceValue(base[key], value)])) };
}
//# sourceMappingURL=namespace-overrides.js.map