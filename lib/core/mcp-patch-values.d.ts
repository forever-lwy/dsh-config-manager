type Config = Record<string, unknown>;
export declare function readMcpPatchValues(config: Config): {
    fields: Config;
    taggedFields: string[];
};
export declare function writeMcpPatchValues(config: Config, taggedFields?: readonly string[]): Config;
export interface ArmoryServerOptions {
    disabled?: boolean;
    toolCallTimeoutMs?: number;
    failOnStartupError?: boolean;
    reconnect?: Record<string, number | boolean>;
}
export declare function armoryServerOptions(config: Config, disabled: unknown): ArmoryServerOptions | undefined;
export {};
