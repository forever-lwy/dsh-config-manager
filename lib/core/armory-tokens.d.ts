import type { ExportOptions, HostContext, ImportContext, PlanItem } from './types.ts';
export declare function isArmoryTokenRef(ref: string): boolean;
export declare function sameArmoryToken(a: string | undefined, b: string): boolean;
export declare function collectArmoryTokens(ctx: HostContext, options: ExportOptions, selectedUrls: readonly string[]): Promise<string[]>;
export declare function planArmoryTokens(ctx: ImportContext, ids: readonly string[]): Promise<PlanItem[]>;
export declare function writeArmoryToken(ctx: ImportContext, id: string): Promise<void>;
