import type { NamespaceInfo } from '../core/types.ts';
type Path = readonly string[];
export declare const hasPluginConfigValues: (id: string) => boolean;
/** Follow actual JSON keys. Dotted keys, array indices and provider names remain unambiguous. */
export declare function captureMasked(raw: unknown, masked: unknown, scope: Path, out: Map<string, string>): void;
export declare function restoreMasked(masked: unknown, local: unknown, scope: Path, values?: ReadonlyMap<string, string>): unknown;
/** DSH omits schema secret properties entirely. Only reinsert paths declared by the local schema. */
export declare function schemaSecretValues(publicValue: unknown, descriptor: NamespaceInfo, fullValue: unknown, scope: Path, values?: ReadonlyMap<string, string>, capture?: Map<string, string>): unknown;
/** Guard plain imports only where the local scanner actually recognized a secret. */
export declare function restoreConfig(value: unknown, local: unknown, scope: Path, values?: ReadonlyMap<string, string>): unknown;
/** Capture only data that belongs to the selected, publicly visible record in this export. */
export declare function captureSectionValues(id: string, raw: unknown, masked: unknown, out: Map<string, string>): void;
export {};
