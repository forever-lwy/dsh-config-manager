import type { ConfigAdapter, ExportSection, HostContext, SecretScanner } from '../core/types.ts';
import type { SyncState } from './sync-state.ts';
/**
 * 任一候选分区（= 会进载荷的那一批）的导出 hash ≠ 基线 ⇒ true。
 * - 从未同步（state.sections 为空）→ true；
 * - 基线缺该分区 → true（比不出来的不能当成「没变」）；
 * - 单项导出**读不出** → true（ADV-8）：读不出 ≠ 没变化。旧实现这里 `continue`，于是
 *   「首推时该分区列举 EACCES 失败 ⇒ 基线没前进 ⇒ 恢复权限后仍报没改动」，远端永远缺这个分区，
 *   只能靠用户手动再点一次推送自愈。返回 true 让下一轮（或下一次手动推送）重试；
 *   失败分区在 push 侧本来就单独告警、不阻断其它分区，不会变成「刷屏式空推」。
 * 只读本地导出 + sync-state，不碰远端。
 */
export declare function hasLocalSectionChanges(args: {
    state: SyncState;
    adapters: readonly ConfigAdapter[];
    ctx: HostContext;
    scanner: SecretScanner;
    exportSection?: (adapter: ConfigAdapter) => Promise<ExportSection>;
}): Promise<boolean>;
