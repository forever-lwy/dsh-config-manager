import type { Manifest } from '../schema/types.ts';
import type { MsgFunc } from './messages.ts';
import type { HostContext } from './types.ts';
/**
 * ref 在**目标机**是否已配置。
 * 凭据服务不可用 / ref 不合法 → false（保守：仍按「需要补录」处理）。
 */
export declare function isCredentialConfigured(ctx: Pick<HostContext, 'credentials'>, ref: string): Promise<boolean>;
/**
 * e2e-F1 的第二道门（**不得放宽**）：归档声明携带凭据值（`containsSecrets=true` —— 导出侧只在
 * 凭据原文非空时才置位，见 exporter.ts:449）却一条 ref 都解不出来时，必须显式告警：
 * 「读不到 ≠ 没有凭据」。没给密码的情形由安全阀拒绝（`import.encryptedPasswordRequired`），不重复告警。
 */
export declare function secretsPayloadWarnings(msg: MsgFunc, manifest: Manifest, decrypted: Map<string, string> | undefined): string[];
