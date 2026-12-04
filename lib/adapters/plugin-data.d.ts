import type { RecursiveListing } from '../utils/recursive-walk.ts';
import type { PluginDataArea, PluginDataSource, PluginDataSection } from '../core/plugin-data-registry.ts';
import { FileCollectionAdapter } from './file-collection.ts';
import type { FilesSection } from '../schema/types.ts';
import type { ApplyResult, ExportOptions, ExportSection, ExportUnit, HostContext, ImportContext, PlanItem, SectionPreview } from '../core/types.ts';
/** 区域条目（来源 + 区域），编译期与运行期唯一的区域表示 */
export type PluginDataEntry = {
    source: PluginDataSource;
    area: PluginDataArea;
};
export interface PluginDataAdapterOptions {
    /** 内置来源（缺省 = BUILTIN_PLUGIN_DATA_SOURCES；测试注入假来源） */
    readonly sources?: readonly PluginDataSource[];
    /** 自述声明缓存 TTL；测试可传 0 关闭缓存 */
    readonly declaredTtlMs?: number;
    /**
     * 环境变量快照（缺省 process.env）。
     *
     * 为什么走构造参数而不是 HostContext：HostContext 上没有 env（它是宿主门面的集合），
     * 而「区域被环境变量搬走」这件事必须在**同一次调用**里可判定、可注入测试值 ——
     * 直接读 process.env 会让单测无法造「被覆盖」的场景（本机若恰好设了该变量，测试还会 flaky）。
     */
    readonly env?: Readonly<Record<string, string | undefined>>;
}
export declare class PluginDataAdapter extends FileCollectionAdapter {
    readonly id: PluginDataSection;
    readonly displayName: string;
    readonly defaultIncluded = false;
    readonly portability: 'deviceSpecific';
    /** home 根（相对路径 = 根内相对路径，与 agentInstructions 同形） */
    readonly baseDir = "";
    private readonly builtin;
    private readonly declaredTtlMs;
    private readonly env;
    /**
     * 自述声明缓存。**必须带 ctx 键**（homeDir + profile + dshHomeDir）：这台机器装了某插件，
     * 不代表另一台装了 —— 缓存若按实例共享，导入到「没装该插件」的目标机时会拿源机的声明去放行写入，
     * 白名单就变成了「谁先导入谁说了算」。
     */
    private declaredMemo;
    /**
     * 预留根的本轮白名单与既收集集（只用于告警判定）：与 `allSources` 同一次调用写入，
     * 不参与任何写入决策 —— 白名单始终现读，缓存只影响「越权目录」这条提示。
     */
    private reservedDeps;
    /** 本次扫描的漂移告警（在 declaredSources 里算出，由 collect 合并进导出告警） */
    private driftWarnings;
    /** 本次扫描的声明集合（key = profile|pkg），供 recordLedger 写回 */
    private driftPending;
    /** 每次收集调用一份作用域（listRelPaths 写、unitIdOf 读）：绝不放实例字段，否则并发两路互相覆盖 */
    private readonly scope;
    /**
     * 产物 section → 本轮区域表。
     *
     * `listUnits()` 在收集**结束之后**才被调用（作用域已退出），但它必须用「当初归组这批文件的那张区域表」
     * —— 重新解析会与清单不一致（声明来源在这期间装了/卸了插件就会出现「单元 id 不在清单里」）。
     * 键是产物对象本身，因此两路并发各挂各的，不存在覆盖。
     */
    private readonly unitsOf;
    constructor(section: PluginDataSection, options?: PluginDataAdapterOptions);
    /** 区域对应的门面：osHome = 系统主目录门面；dshHome = 宿主 $DSH_HOME 门面（恒存在） */
    private facadeOf;
    /** 本分区可收集区域（内置 + 自述声明） */
    private allowedEntries;
    private allSources;
    /**
     * C 的读取侧：`$DSH_HOME/plugin-data/<pkg>/` = 磁盘上存在 ∩ 本 profile `dependencies`。
     *
     * 白名单取本 profile 装的 `package.json`（`$DSH_HOME` 是全局的，而安装是 per-profile，
     * 用别的 profile 的清单会漏收或越权收）；逐个 `exists` 比列举更稳 —— 不受 pnpm 布局与链接
     * 影响，也不遍历 `node_modules`（计划 D4）。目录不存在 = 空，DSH 未落地也不阻塞。
     */
    private reservedSources;
    /**
     * 预留根的诚实面：「磁盘上有、白名单没有」与「超过读取上限」必须在导出告警里可见，
     * 否则这部分数据既没收进包、也不会出现在任何清单里（审计 AU-3 的形状）。
     */
    private reservedWarnings;
    /**
     * 已安装插件的自述声明（dsh.dataDirs）—— 本方法只做**缓存**，扫描实现见 plugin-data-declared.ts。
     *
     * 与内置来源的重叠在这里一次性消解（`resolveDeclaredOverlaps`）：内置可收集区域覆盖声明区域、
     * 内置 cache 区域不覆盖（cache 不参与收集，覆盖会让声明的 config 区域凭空消失）。
     * 被覆盖的包名进 `shadowed`，收集期如实报码（否则用户会以为「这插件没声明过」）。
     */
    private declaredSources;
    /**
     * 漂移记账：比对「本次声明」与「上次声明」，把新增 / 消失 / 改名记进告警。
     *
     * 为什么在只读扫描里也要读一次台账：不做对比就只能看见「这一次有什么」，看不见
     * 「上次有什么而现在没了」—— 那正是插件升级后数据静默脱管的那一段。
     * 台账读不出 / 写坏 → 当作没有历史（只丢提示，不丢区域、不阻塞）。
     */
    private refreshDrift;
    /** 把本次声明写回台账（best-effort：写失败只影响下一次的「上次声明」，不影响本次收集） */
    private recordLedger;
    /**
     * storages/ 的顶层枚举告警（审计 AU-6）。
     *
     * 为什么必须有：storages/ 整片被 extras 认领，而本来源只声明了其中 5 条 —— 其余条目
     * （如 mcp_connector.json.bak-*）若不报，就谁也导不出、用户也看不见（静默丢弃）。
     * 三条规则：读到的白名单外条目 → storagesUncovered（只列名字）；*.lock → storagesSkipped；
     * 读不出的目录 → dirsUnreadable（连名字都没读到，不计入 uncovered）。
     * 宿主没实现 listRecursiveDetailed 时静默返回：不猜、不假装是空目录。
     */
    private storagesWarnings;
    /**
     * 区域是否被环境变量覆盖（覆盖 → 返回变量名；未覆盖 / 未声明 → null）。
     *
     * 判定口径：变量**存在且解析结果与默认位置不同**才算覆盖 —— 仅仅 `DSH_WE_DATA_DIR=~/.dsh-wallpaper-engine`
     * 这种「设成同一个值」的写法不该让区域凭空消失（那会让用户以为「没有数据」）。
     * 解析只做 `~` 展开与分隔符归一（不做 realpath：不读盘、不猜）。
     */
    private envOverrideOf;
    /**
     * 区域是否是**普通文件**（而不是目录 / 不存在）。
     *
     * 判据顺序为什么是这样：`statSize` 对「非普通文件」与「不存在」都返回 null，无法单独区分
     * 目录与缺失；所以先判「是文件」，其余一律按目录走遍历 —— 目录不存在时遍历返回空，
     * 结果同样是「没有内容」，不会把缺失误报成文件，也不会把目录误读成空内容而静默丢数据。
     * 门面未实现 statSize（旧宿主）时退回读一次内容：读得出来就是文件。
     */
    private isRegularFile;
    private static emptyListing;
    /**
     * 清单枚举 = 来源注册表的区域（覆写基类的目录递归；baseDir='' 时基类实现会递归**整个根**）。
     *
     * **必须覆写**：home 根上递归会遍历 profiles/ sessions/ attachments/ 等全部内容（本机实测
     * 4000+ 文件 / 数百 MB），既慢又会把无关目录当成该分区的「可勾选单元」。
     */
    protected listRelPaths(ctx: HostContext): Promise<RecursiveListing>;
    /**
     * 敏感文件判据：路径形态（`.credentials.yaml` / `~/.ssh/...`）**或**文件名形态（`id_rsa`、
     * `secrets.json`、`*.pem`）。两道都必须有 —— 声明 `.dsh` 时靠前者，声明 `.ssh` / 某个包目录时
     * 靠后者（`<pkg>/id_rsa` 路径形态并不敏感）。
     */
    private isSensitiveRef;
    /**
     * 单元 = 区域（按根 + 最长前缀归属）。
     *
     * 用「本轮清单写入的区域表」而不是重新解析：listRelPaths 与本函数在同一次 collect 里成对调用，
     * 重算会让两次解析结果不一致时出现「单元 id 不在清单里」（选择器勾不上）。测试/异常路径下
     * 作用域可能没有区域表（例如直接调 listUnits），此时退回**内置来源**的最长前缀 —— 与清单口径同源。
     */
    protected unitIdOf(relativePath: string): string;
    /**
     * 读一个成员文件：**按根换门面**（基类的其余逻辑 —— 体积、哈希、字节闸门 —— 一字不动）。
     *
     * 能走到这里说明 listRelPaths 产出过条目，因此解不出根 / 缺门面即**抛错**，
     * 不再造一个「空文件」出来（那会把缺通道伪装成空内容）。
     */
    protected readMember(ctx: HostContext, rel: string, mode: 'content' | 'size', statTimes?: Map<string, number>): Promise<{
        data: Uint8Array;
        sizeBytes: number;
        contentHash: string;
    }>;
    export(ctx: HostContext, options: ExportOptions): Promise<ExportSection<FilesSection>>;
    preview(ctx: HostContext, options: ExportOptions): Promise<SectionPreview<FilesSection>>;
    /**
     * 收集结束后按**那一次收集**的区域表归组（审计 P2-7）。
     *
     * listUnits 通常在 export/preview 返回之后才被调用（作用域已退出），因此 export/preview 把区域表
     * 挂在产物对象上；这里重新铺作用域再交给基类，unitIdOf 规则只有一处实现。
     * 拿不到登记（例如消费者自己构造的 section、来自快照反序列化）→ 交给基类，走内置来源的兜底口径。
     */
    listUnits(section: ExportSection<FilesSection>): ExportUnit[];
    /**
     * include 子路径白名单（写侧同口径）：`includeRel` 是**区域相对**前缀，空清单 = 全部允许。
     *
     * 区域本身就是一个文件时，白名单非空一律不放行 —— 文件没有「子路径」可匹配，
     * 否则声明 `include` 的文件区域会变成「写什么都过」的后门。
     */
    private includeAllows;
    /** 导入目标是否「存在但读不出」（按根 + 目录记忆化；只在白名单已通过后调用） */
    private targetUnreadable;
    /**
     * 导入分析 + **写入路径白名单**（本分区唯一的越界防线）。
     *
     * 判据：路径必须是本机可解析的某个区域（内置来源，或已安装插件的自述声明）之下、按 `(root, rel)`
     * 精确匹配，且未被该区域的 excludeRel 排除、不在 cache 洞里、不是敏感文件。
     * 不满足 → Error（计划里可见、执行期不写），绝不「尽力而为」地写出去。
     *
     * 三格决策（§3.4）：目标不存在 → 允许创建并写入；存在且目录可读 → 正常写；
     * 存在但目录读不出 → 该项 Skip（`adapter.pluginDataTargetUnreadable`），其余照写。
     * 判定不依赖任何导出期状态 —— 跨机恢复时本进程没有「上次列过什么」，白名单必须能独立重算。
     */
    analyzeImport(data: FilesSection, ctx: ImportContext): Promise<PlanItem[]>;
    /**
     * 一条包内条目的本机比对结论（Create / Skip / Conflict / Error）。
     *
     * 为什么不用基类 \`analyzeImport\` 逐条判定（2026-11 E2E 实测）：基类把 \`relativePath\` 当「本机根内
     * 相对路径」直接喂给 \`ctx.target.fs\`，而本分区的包内身份是**带根**的（dshHome 以 \`@$/\` 为前缀）——
     * 把编码后的 ref 交给基类，读盘必然 ENOENT，所有条目都被判成 Create，目标机既有文件因此**不会**
     * 被判冲突，一次导入就静默覆盖。所以这里按 (root, rel) 自己换门面判定，其余语义与基类逐条对齐：
     * 读不出只放行 ENOENT → Create，其余 errno → Error（「读不出」≠「不存在」）。
     */
    private decide;
    /** 应用前再查一遍白名单（纵深防御：plan 可能来自消费者手工构造/缓存反序列化） */
    applyItem(item: PlanItem, ctx: ImportContext): Promise<ApplyResult>;
}
