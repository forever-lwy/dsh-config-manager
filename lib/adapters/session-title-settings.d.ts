import type { HostContext, ImportContext, PlanItem } from '../core/types.ts';
export declare const TITLE_NS = "session-title-pattern";
/** A disabled bundle still owns its settings row even though DSH omits its runtime descriptor. */
export declare function inactiveTitle(ctx: HostContext): Promise<{
    file: string;
    raw: Record<string, unknown>;
    config: Record<string, unknown>;
} | undefined>;
export declare function planInactiveTitle(ctx: ImportContext, value: unknown): Promise<PlanItem | undefined>;
export declare function applyInactiveTitle(ctx: ImportContext, item: PlanItem, value: unknown): Promise<{
    ok: boolean;
    message: string;
}>;
