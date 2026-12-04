type Config = Record<string, unknown>;
export type FieldScope = readonly string[];
export declare function isRecord(value: unknown): value is Config;
export declare function packMcpValues(credentialYaml: string, values: ReadonlyMap<string, string>): string;
export declare function privateMcpValues(credentials?: Map<string, string>): ReadonlyMap<string, string> | undefined;
export declare function protectMcpFields<T extends object>(config: T, scope: FieldScope, values?: Map<string, string>): T;
export declare function restoreMcpFields<T extends object>(config: T, local: Config | undefined, scope: FieldScope, values?: ReadonlyMap<string, string>): T;
export {};
