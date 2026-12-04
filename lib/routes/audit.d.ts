import type { WebRoute } from './kit.ts';
import type { RoutesEnv } from './context.ts';
import type { AuditClock, AuditFs, AuditLimits, CoverageAuditCache } from '../core/coverage-audit.ts';
import type { CoverageAuditResponse } from '../ui/types.ts';
/**
 * 本组唯一一条路由的路径（计数口径见 `src/routes/kit.ts` 头注释）。
 *
 * ⚠️ 必须与 `auditRoutes()` 里 `endpoint({ path: '…' })` 的**字面量**逐字节相同：
 * `tests/route/route-parity.test.ts` 的解析器只认 `path: '<字面量>'` 或 `path: API.<键>`
 * （`API` 常量表只登记 `src/index.ts` 自己保留的那 7 条，且该文件行数已顶到棘轮上限、不允许再长），
 * 因此声明处只能内联字面量。两处一致由 `src/routes/audit.test.ts` 的
 * `spec.path === COVERAGE_AUDIT_PATH` 钉住 —— 漂移即红灯，不会静默少一条路由。
 */
export declare const COVERAGE_AUDIT_PATH = "/api/dsh-config-manager/coverage-audit";
/** `report.home` 在 HTTP 响应里的占位符（§3q.2；绝对路径只留给 CLI `--absolute`） */
export declare const HOME_PLACEHOLDER = "<dsh-home>";
/** 请求体上限：与「外部喂进来的巨型 JSON」同一个闸门（`src/utils/json.ts` 的 64 MiB） */
export declare const AUDIT_MAX_BODY_BYTES: number;
/** 单页上限（与 `src/ui/types.ts` 的「宿主夹到 200」同一口径） */
export declare const AUDIT_PAGE_LIMIT_MAX = 200;
/** 单页缺省（同上） */
export declare const AUDIT_PAGE_LIMIT_DEFAULT = 200;
/** 体检入参（两个方法共用；缺省值见各字段注释） */
export interface CoverageAuditRequestParams {
    /** 续取偏移（缺省 0，夹到 `[0, totals.entries]`） */
    offset?: number | undefined;
    /** 单页上限（缺省 200，夹到 `[1, 200]`） */
    limit?: number | undefined;
    /** 是否把 `sessions/` 算进覆盖（缺省 true） */
    includeSessions?: boolean | undefined;
}
/**
 * 体检依赖（可注入 ⇒ 测试用伪造 `AuditFs` / 时钟 / 缓存，生产走真实 fs）。
 *
 * 为什么 `homeDir` 必需：`RunCoverageAudit` 的 `homeDir` 同时是报告溯源与 TTL 缓存 key 的一半，
 * 缺了它每轮都会绕过缓存（引擎的显式约定：`homeDir` 空 ⇒ 不缓存）。
 */
export interface CoverageAuditDeps {
    homeDir: string;
    /** 其他档案名：`profiles/<name>` 命中即 `skipped/otherProfile` 且不下钻 */
    otherProfiles: readonly string[];
    /** 当前档案名（只进缓存 key；同一份 home 换档案结论不同） */
    profile?: string | undefined;
    fs?: AuditFs | undefined;
    clock?: AuditClock | undefined;
    limits?: AuditLimits | undefined;
    cache?: CoverageAuditCache | null | undefined;
}
/** 传输层错误体（`{error, code}`，与 `kit.writeJsonError` 同形状） */
export interface CoverageAuditErrorBody {
    error: string;
    code: string;
}
export type CoverageAuditRouteResult = {
    status: 200;
    body: CoverageAuditResponse;
} | {
    status: 413 | 500 | 501;
    body: CoverageAuditErrorBody;
};
/**
 * 跑一次体检并组装响应（纯逻辑，不碰 req/res —— 单测直接打这里）。
 *
 * 分页只切 `entries`：`totals`/`buckets`/`sections` 表达的是**整份体检**，如果连它们也按页算，
 * 客户端就没法知道「一共多少条、还剩多少」。
 */
export declare function runCoverageAuditRoute(deps: CoverageAuditDeps, params?: CoverageAuditRequestParams): Promise<CoverageAuditRouteResult>;
export declare function auditRoutes(env: RoutesEnv): WebRoute[];
