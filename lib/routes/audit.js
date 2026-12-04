import { endpoint, queryParam, readJsonBody, writeJson, writeJsonError } from './kit.js';
import { withTimeout } from './route-support.js';
import { createHostAuditFs } from './audit-fs.js';
import { AUDIT_LIMITS, runCoverageAudit } from '../core/coverage-audit.js';
import { parseAuditReport } from '../schema/audit-report.js';
import { DEFAULT_MAX_JSON_BYTES } from '../utils/json.js';
/**
 * 本组唯一一条路由的路径（计数口径见 `src/routes/kit.ts` 头注释）。
 *
 * ⚠️ 必须与 `auditRoutes()` 里 `endpoint({ path: '…' })` 的**字面量**逐字节相同：
 * `tests/route/route-parity.test.ts` 的解析器只认 `path: '<字面量>'` 或 `path: API.<键>`
 * （`API` 常量表只登记 `src/index.ts` 自己保留的那 7 条，且该文件行数已顶到棘轮上限、不允许再长），
 * 因此声明处只能内联字面量。两处一致由 `src/routes/audit.test.ts` 的
 * `spec.path === COVERAGE_AUDIT_PATH` 钉住 —— 漂移即红灯，不会静默少一条路由。
 */
export const COVERAGE_AUDIT_PATH = '/api/dsh-config-manager/coverage-audit';
/** `report.home` 在 HTTP 响应里的占位符（§3q.2；绝对路径只留给 CLI `--absolute`） */
export const HOME_PLACEHOLDER = '<dsh-home>';
/** 请求体上限：与「外部喂进来的巨型 JSON」同一个闸门（`src/utils/json.ts` 的 64 MiB） */
export const AUDIT_MAX_BODY_BYTES = DEFAULT_MAX_JSON_BYTES;
/** 单页上限（与 `src/ui/types.ts` 的「宿主夹到 200」同一口径） */
export const AUDIT_PAGE_LIMIT_MAX = 200;
/** 单页缺省（同上） */
export const AUDIT_PAGE_LIMIT_DEFAULT = 200;
/**
 * 端点级时限：比引擎的 30 s 预算宽，只用来兜「引擎检查不到的地方」（根 readdir、单次 stat 悬挂）。
 * 引擎自己的预算正常会先触发并给出 `partial:true`。
 */
const AUDIT_ENDPOINT_TIMEOUT_MS = 45_000;
const SYSTEM_CLOCK = { now: () => Date.now() };
/** 取请求头里声明的 body 体积（拿不到就返回 0，交给读取器的流式上限兜底） */
function declaredBodyBytes(req) {
    const header = req.headers['content-length'];
    const raw = Array.isArray(header) ? header[0] : header;
    if (raw === undefined)
        return 0;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : 0;
}
/** query/body 里的整数参数：非数字一律视为未提供（不报错，走缺省值） */
function toInt(value) {
    if (typeof value === 'number')
        return Number.isFinite(value) ? Math.trunc(value) : undefined;
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined;
    }
    return undefined;
}
/** query/body 里的布尔开关：接受 `true/false` 与 `1/0`（GET 只能传字符串） */
function toBool(value) {
    if (typeof value === 'boolean')
        return value;
    if (value === 'true' || value === '1')
        return true;
    if (value === 'false' || value === '0')
        return false;
    return undefined;
}
function clampInt(value, min, max) {
    if (value < min)
        return min;
    if (value > max)
        return max;
    return value;
}
/**
 * 跑一次体检并组装响应（纯逻辑，不碰 req/res —— 单测直接打这里）。
 *
 * 分页只切 `entries`：`totals`/`buckets`/`sections` 表达的是**整份体检**，如果连它们也按页算，
 * 客户端就没法知道「一共多少条、还剩多少」。
 */
export async function runCoverageAuditRoute(deps, params = {}) {
    const clock = deps.clock ?? SYSTEM_CLOCK;
    const limits = deps.limits ?? AUDIT_LIMITS;
    const auditFs = deps.fs ?? createHostAuditFs(deps.homeDir);
    let report;
    try {
        report = await runCoverageAudit(auditFs, clock, limits, {
            otherProfiles: [...deps.otherProfiles],
            includeSessions: params.includeSessions ?? true,
            homeDir: deps.homeDir,
            ...(deps.profile === undefined ? {} : { profile: deps.profile }),
            ...(deps.cache === undefined ? {} : { cache: deps.cache }),
        });
    }
    catch {
        // 引擎只在**根**目录读不出时抛（目录级失败会降级成 `skipped/unreadable` 继续跑）。
        // 「读不到 home」≠「home 是空的」：回 ok:false 让界面说清原因，绝不退化成空报告。
        return { status: 200, body: { ok: false, code: 'audit-unreadable' } };
    }
    // 预算一开始就撞死、一条都没扫到：这份报告什么都说明不了，别让界面把它当成「全都覆盖了」。
    // （注意这里**没有**「条目总数超上限就 413」的闸门：响应体只发一页 ≤ `AUDIT_PAGE_LIMIT_MAX`
    //  条，总量再大也不会撑爆传输；而真机 home 有 5 万+ 未归属条目，按总量拒绝等于把功能
    //  在「最需要它的机器上」直接关死 —— 实测 2026-11-24 用户报 `coverage audit report too large`。）
    if (report.partial && report.totals.entries === 0) {
        return { status: 200, body: { ok: false, code: 'audit-budget' } };
    }
    const offset = clampInt(params.offset ?? 0, 0, report.totals.entries);
    const limit = clampInt(params.limit ?? AUDIT_PAGE_LIMIT_DEFAULT, 1, AUDIT_PAGE_LIMIT_MAX);
    const page = {
        ...report,
        home: HOME_PLACEHOLDER,
        entries: report.entries.slice(offset, offset + limit),
    };
    // 出门前过一遍唯一那份契约解析器：引擎给了不合规的报告就当场红灯，绝不把坏形状发给客户端。
    const parsed = parseAuditReport(JSON.stringify(page));
    if (!parsed.ok) {
        return { status: 500, body: { error: 'coverage audit report failed contract check', code: 'audit-invalid' } };
    }
    return { status: 200, body: { ok: true, report: parsed.report } };
}
/**
 * 列「别的档案」名：`profiles/<name>` 只有在它不是当前档案时才算 `other-profile`。
 *
 * 列不出来时返回空数组（= 全部按本档案扫）：宁可让台账里出现几个「落在别的档案目录下」的
 * 落点，也不把整片 `profiles/**` 一刀切成跳过 —— 那会让真实覆盖凭空消失。
 */
function otherProfileNames(env) {
    try {
        return env.profiles.list().filter((profile) => !profile.isCurrent).map((profile) => profile.name);
    }
    catch {
        return [];
    }
}
function auditDepsFrom(env) {
    const deps = { homeDir: env.host.homeDir, otherProfiles: otherProfileNames(env) };
    if (env.host.profile !== undefined)
        deps.profile = env.host.profile;
    return deps;
}
/** 把纯逻辑结果写回响应（一处出口，避免三条分支各写一遍状态码） */
async function respond(res, deps, params) {
    const result = await withTimeout(runCoverageAuditRoute(deps, params), AUDIT_ENDPOINT_TIMEOUT_MS, 'coverage audit timed out');
    if (result.status === 200) {
        writeJson(res, 200, result.body);
        return;
    }
    writeJsonError(res, result.status, result.body.error, result.body.code);
}
export function auditRoutes(env) {
    return [
        // ---------------------------------------------------- coverage-audit
        // GET  ?offset=&limit=&sessions=0|1   —— CLI/调试形态（参数在 query）
        // POST { offset?, limit?, includeSessions? } —— 浏览器形态（`postJson`，见 src/ui/types.ts）
        // POST { mode: 'compare', a, b } —— 未实现（S6/S8），显式 501 而不是静默当成本机体检。
        endpoint({ path: '/api/dsh-config-manager/coverage-audit', methods: ['GET', 'POST'] }, async (req, res) => {
            const deps = auditDepsFrom(env);
            if (req.method === 'POST') {
                // 先看声明的体积：64 MiB 以上直接拒（不把「太大」在 4 MiB 的通用闸门上误报成「非法 JSON」）。
                if (declaredBodyBytes(req) > AUDIT_MAX_BODY_BYTES) {
                    writeJsonError(res, 413, 'coverage audit request too large', 'audit-too-large');
                    return;
                }
                const body = await readJsonBody(req, AUDIT_MAX_BODY_BYTES);
                if (body === undefined) {
                    writeJsonError(res, 400, 'invalid JSON body', 'invalid-body');
                    return;
                }
                if (body['mode'] === 'compare') {
                    writeJsonError(res, 501, 'coverage audit compare is not implemented', 'audit-compare-unimplemented');
                    return;
                }
                await respond(res, deps, {
                    offset: toInt(body['offset']),
                    limit: toInt(body['limit']),
                    includeSessions: toBool(body['includeSessions']),
                });
                return;
            }
            const url = new URL(req.url ?? '/', 'http://localhost');
            await respond(res, deps, {
                offset: toInt(queryParam(url, 'offset')),
                limit: toInt(queryParam(url, 'limit')),
                includeSessions: toBool(queryParam(url, 'sessions')),
            });
        }),
    ];
}
//# sourceMappingURL=audit.js.map