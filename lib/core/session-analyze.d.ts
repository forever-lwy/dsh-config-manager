/**
 * 分析期的会话体检：格式版本探针、逐条比对、解析结果告警 —— 从 analyzer.ts 下沉。
 * （计划项标记不在这里：它只写展示字段、属于计划期，见 core/session-verdict-plan.ts。）
 *
 * 为什么独立成模块：analyzer 越过体量棘轮（tests/file-size-ratchet.test.ts），而这些函数的
 * 依赖全部由入参给出（探针、适配器表、文案函数、本机支持版本），搬出来不改变任何调用点的
 * 语义，也不新增对外契约。**判定口径仍只有一处**：纯比对算法在 core/session-compare.ts。
 */
import type { SectionId } from '../schema/types.ts';
import type { MsgFunc } from './messages.ts';
import type { ConfigAdapter, HostContext, SessionCompareSummary, SessionFormatProbeResult } from './types.ts';
/** 会话格式体检的「已落定」结果（探针 + 本机支持版本；不可判定时整体缺省）。 */
export interface ResolvedSessionFormats {
    target: number;
    unreadable: {
        unitId: string;
        version: number;
    }[];
    /** 本次体检真正看过的会话条数（解出 header 的 + 解不出的） */
    examined: number;
    /** 因抽样上限未检查的会话条数 */
    skipped: number;
}
/**
 * 会话格式体检（探针注入：core 不解析会话格式）。
 *
 * 「包里的版本 > 本机支持的版本」告警；本机版本解析不到时**不猜**（宁可不报，也不谎报兼容）。
 * 不可判定（无探针 / 无 sessions / 本机版本解析不到 / 探针抛错）一律返回 null。
 */
export declare function resolveSessionFormats(sections: Map<SectionId, unknown>, probe: ((files: readonly {
    relativePath: string;
    data: Uint8Array;
}[]) => SessionFormatProbeResult) | undefined, target: number | undefined): ResolvedSessionFormats | null;
export declare function sessionFormatWarnings(result: ResolvedSessionFormats | null, msg: MsgFunc): string[];
/**
 * 会话逐条比对（包内同名会话 vs **本机**）—— 与格式体检一样**每份归档只跑一次**。
 *
 * 为什么由 sessions adapter 执行而不是这里：解会话日志要用 zstd 帧与首帧能力，那是会话字节
 * 工具（core 不 import 它）；纯比对算法在 core/session-compare.ts。此处只负责「找到适配器、
 * 调一次、再补上附件缺口」。
 *
 * 附件缺口是**纯包内判定**（包内会话引用到的 id ∩ 包内实际带上的附件对象），因此不读本机、
 * 也不会因为本机文件被用户删了而误报：它回答的是「按这个包恢复，哪些图会缺」。
 */
export declare function resolveSessionCompare(sections: Map<SectionId, unknown>, adapters: readonly ConfigAdapter[], ctx: HostContext): Promise<SessionCompareSummary | null>;
/**
 * 逐条比对的告警（只在**真会丢东西**时说话）：
 *  - 本机比包内多内容 → 「导入会覆盖掉本机 N 条消息」（这是本功能存在的理由）；
 *  - 引用了包内没有的附件 → 恢复后图会缺；
 *  - 预算截断 → 「另有 N 条未比对」（绝不让用户以为全都比过了）。
 */
export declare function sessionCompareWarnings(result: SessionCompareSummary | null, msg: MsgFunc): string[];
