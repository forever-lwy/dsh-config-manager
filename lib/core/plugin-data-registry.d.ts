/**
 * 第三方插件「数据目录」来源注册表（pluginData / pluginAssets 两个分区的唯一知识源）。
 *
 * 为什么需要它：DSH 插件的数据目录不由宿主统一提供（2026-10-14 核对 dsh-config-manager /
 * dsh-mnemon / dsh-better-sidebar 的 package.json，均无任何「数据目录」声明字段），而现实里它们
 * 散落在 ~/.dsh-<name>/、~/.<name>/、~/.dsh/<name>/ 三种形态 —— 既有的 pluginFiles 分区只认
 * 「相对 ~/.dsh 根的白名单文件」，够不到其中任何一类。
 *
 * 本模块只做五件事，全部是纯函数 / 静态数据（不 import 任何 node 内置模块；只有
 * dshHomeRelOfOsHomeRel 用 process.platform 决定大小写口径）：
 *  ① 冻结来源与「区域（area）」的形状，区域必须声明 root（相对 OS home 还是 $DSH_HOME）；
 *  ② 内置已取证来源（每条如实标注取证强度，与 src/foreign/types.ts 的 ForeignEvidenceKind 同款纪律）；
 *  ③ root 感知的身份编码/解码（areaKey / encodeRootRef / splitRootRef）；
 *  ④ 「路径 → 区域」的最长前缀匹配（root 必须相等）与 dsh.dataDirs 自述声明的解析；
 *  ⑤ 内置区域已覆盖路径上的声明重叠消解，以及「只报告、不收录」的 cache 挖洞。
 *
 * 四条不变量：
 *  - 不猜：路径一律来自插件自己的 README 明示位置或本机实测；不确定的来源宁可不收。
 *  - 缓存永不收录：role === 'cache' 的区域只用于报告（「我知道它在那儿，但不带」），绝不进包 ——
 *    缓存是可再生产物，带出去只会撑爆包体。
 *  - 环境变量覆盖即跳过且不读值：区域被环境变量覆盖时，绝不去读那个变量指向的目录（目标机的
 *    同名变量可能指向完全不同的盘符，按 home 相对路径写进包，换机后就落到「看起来对」的错误位置）。
 *  - 前缀与洞一律按完整路径段判定：`bot/x` 不能命中 `botx/x`，`bot/cache` 不能命中 `bot/cache.bak`。
 */
import type { SectionId } from '../schema/types.ts';
/** 第三方插件数据分区（两个：配置类与资产类） */
export type PluginDataSection = Extract<SectionId, 'pluginData' | 'pluginAssets'>;
/**
 * 区域角色 —— 决定它进哪个分区：
 *  - config：配置与轻量状态（进 pluginData）；
 *  - assets：大体积用户数据（上传的壁纸、本地数据库；进 pluginAssets）；
 *  - cache：可再生产物，两个分区都不进，只出现在报告里。
 */
export type PluginDataRole = 'config' | 'assets' | 'cache';
/** 是否随包带走（与 role 正交：cache 也能选 take，config 也能选 skip） */
export type PluginDataBackup = 'take' | 'skip';
/**
 * 区域所在的根：
 *  - osHome：系统主目录（HostContext.osHomeDir / homeFs，现有内置来源都在这里）；
 *  - dshHome：$DSH_HOME（ctx.fs 已 confinement 在此）。
 *
 * 必须显式声明、不给缺省值：同一个 relPath 在两个根下是两个完全不同的物理目录
 * （`~/.dsh/bot` 与 `$DSH_HOME/bot`），缺省会让身份与最长前缀匹配同时串根。
 */
export type PluginDataRoot = 'osHome' | 'dshHome';
/** 取证强度（字段必填：未取证的来源不可能被悄悄列出来） */
export type PluginDataEvidence = 
/** 本机实测：目录确实存在，且据此实现 */
'measured'
/** 有可复现取证方式：夹具 + 单测端到端跑同一份布局 */
 | 'fixture'
/** 只有插件自己的文档（README 明示的位置/环境变量） */
 | 'documented';
/** 一个数据区域：home 相对 POSIX 路径（文件或目录同形，按磁盘实际形态判定） */
export interface PluginDataArea {
    /** 本区域相对哪个 home 根（必填；同名路径在两个根下是两个区域） */
    readonly root: PluginDataRoot;
    readonly relPath: string;
    readonly role: PluginDataRole;
    /**
     * 声明方给的**显示名**（如「壁纸设置」「用户上传」）。只影响界面文案，绝不进单元 id、
     * 不参与冲突判定、不落进包 —— 身份永远只有 `root + relPath`。
     */
    /** 界面语言可切换：内置来源给字典键（adapter 侧解析成当前语言），绝不把中文写进内核。 */
    readonly labelKey?: string;
    /** 声明方给的显示名（package.json 里的字面量，原样呈现：它的语言不可判定）。 */
    readonly label?: string;
    /**
     * 稳定身份（声明可选）：`[a-z0-9][a-z0-9._-]{0,39}`，同一来源内唯一。
     *
     * 给了它就进单元 id —— 目录改名不改变勾选状态；不给则回退到 `root + relPath`（改名即换身份）。
     * 只用于界面与勾选，**绝不进包、不参与冲突判定**。
     */
    readonly areaId?: string;
    /** 语义分类（`role` 的正式名；两者同义，新代码只读它）。 */
    readonly kind?: PluginDataRole;
    /**
     * 是否随包带走（与 `kind` 正交）：
     *  - take：收录（缺省；`kind === 'cache'` 时缺省 skip）；
     *  - skip：不收录，但保留声明 —— 与 exclude 的区别是它描述「整块数据的性质」而不是子路径。
     */
    readonly backup?: PluginDataBackup;
    /** 只收这些**区域相对**子路径（POSIX 前缀）；缺省整棵。用于「一个大目录里只有一两个子目录要带」。 */
    readonly includeRel?: readonly string[];
    /** 声明方要求「必须有」：目标不存在时给出告警，而不是静默略过。 */
    readonly required?: boolean;
    /**
     * 会整体搬走本区域的环境变量名（任一存在即跳过本区域并报码）。
     *
     * 必须把「祖先区域的环境变量」也列进来：wallpaper-engine 的 DSH_WE_DATA_DIR 搬走的是整个
     * ~/.dsh-wallpaper-engine，只列 DSH_WE_UPLOAD_DIR 会让 uploads 在数据目录已被搬走时仍被当成
     * 「默认位置」去读（读到空目录 → 用户以为「没有上传的壁纸」）。
     */
    readonly envOverrides?: readonly string[];
    /** 仅目录区域：永不收集的**区域相对**子路径（POSIX 前缀），如 cache / bin */
    readonly excludeRel?: readonly string[];
}
/** 一个第三方插件来源 */
export interface PluginDataSource {
    /** 稳定机器 id（进单元 id 与报告；不随文案变化） */
    readonly id: string;
    /** 该来源对应的 npm 包名（自述声明的去重键） */
    readonly packages: readonly string[];
    readonly evidence: PluginDataEvidence;
    readonly areas: readonly PluginDataArea[];
}
/**
 * 内置来源 —— 只放已取证的。
 *
 * 收录口径（2026-10-14 调研：按 GitHub star + npm 周下载量排序后逐一核对）：
 *  - 有自有数据目录（不在 DSH 三个核心存储里，也不在 profile 树里）；
 *  - 目录里不含凭据（~/.commandcode/auth.json、~/.dsh/agy-accounts 这类命中即整来源不收录 ——
 *    文件类分区的内容不进 SecretScanner 的剥离路径，带出去就是明文）；
 *  - 位置由插件自己的 README 明示，或本机实测。
 *
 * 未收录但确实有数据目录的插件（如实登记，避免「没列出来 = 不存在」的误读）：
 *  - dsh-better-sidebar（4175 star）：状态全在 DSH settings/storages，已被既有分区覆盖；
 *  - @mars-sea/dsh-commandcode-provider（389 star）：~/.commandcode/ 含 auth.json（凭据）；
 *  - dsh-agy-link（111 star）：~/.dsh/agy-accounts 为账号池（凭据）。
 *  - dsh-ops：~/.fastctx/ 是已移除的 FastCtx 后台组件留下的遗留态，当前 dsh-ops 从不读写它
 *    （README 只说「不删」，没有任何读写路径）⇒ 2026-11-30 按 A 方案整条移除，不留「后台采集一个
 *    永远不会更新的目录」。若将来该插件重新启用 FastCtx，重新按实测加回。
 *
 * root 的历史：2026-11-29 之前所有内置区域都隐含「相对 OS home」；引入 root 后逐条显式标注
 * osHome，新增的 dshHome 来源（DSH 自身 storages、ds-bot、C 预留根）才与它们区分开。
 */
export declare const BUILTIN_PLUGIN_DATA_SOURCES: readonly PluginDataSource[];
/** 角色 → 分区（cache 不属于任何分区） */
export declare function sectionOfRole(role: PluginDataRole): PluginDataSection | null;
/** 区域的语义分类：新字段 `kind` 优先，老字段 `role` 兜底（两者同义） */
export declare function areaKind(area: PluginDataArea): PluginDataRole;
/** 区域是否随包带走：显式 `backup` 优先，否则 cache 一律 skip、其余 take */
export declare function areaBackup(area: PluginDataArea): PluginDataBackup;
/**
 * 区域最终落到哪个分区（null = 不进包）。
 *
 * 这是 `kind` 与 `backup` 两个正交字段的唯一合流点：分类决定落哪个分区，backup 决定要不要。
 */
export declare function areaSection(area: PluginDataArea): PluginDataSection | null;
/** 该分区要收集的区域清单（保序：来源顺序 → 区域内顺序） */
export declare function areasForSection(sources: readonly PluginDataSource[], section: PluginDataSection): readonly {
    source: PluginDataSource;
    area: PluginDataArea;
}[];
/**
 * home 相对路径归一化 + 安全判定。
 *
 * 只接受 POSIX 相对路径：拒绝绝对路径（含 Windows 盘符写法 C:/x）、..、反斜杠、空段、
 * 以 / 结尾、含 NUL 的值。
 * 返回 null = 调用方必须报错/跳过，绝不「尽力而为」地拼一个路径出来。
 */
export declare function normalizeHomeRel(value: unknown): string | null;
/**
 * 单元 id 里的 root 前缀：dshHome 用 `@$`，osHome 不加前缀。
 *
 * 例：`areaKey('osHome','bot') === 'bot'`，`areaKey('dshHome','bot') === '@$bot'`。
 * rel 必须已经是 normalizeHomeRel 的结果（逐字相等）：编码函数不做「顺手修一下」，
 * 否则同一个物理目录会算出两个身份。非法输入返回 null。
 */
export declare function areaKey(root: PluginDataRoot, rel: string): string | null;
/**
 * 包内 ref 的编码：dshHome 用 `@$/`，osHome 不加前缀。
 *
 * 与 areaKey 分开是因为两种载体形状不同（单元 id 是 `<section>:<key>`，包内 ref 是
 * `<rel>` / `@$/rel`）；两者共用同一份 root 语义，编解码必须互逆。
 */
export declare function encodeRootRef(root: PluginDataRoot, rel: string): string | null;
/**
 * 包内 ref 的解码：`@$/rel` → dshHome，其余合法 home 相对路径 → osHome。
 *
 * 明确拒绝（返回 null，不剥前缀猜根）：
 *  - 非字符串 / 空串 / 含反斜杠（编码形态只有 POSIX）；
 *  - 以 `@$` 开头但不是 `@$/rel` 的任何形状（裸 `@$`、`@$foo`、`@$$x`）——
 *    `@$` 是 dshHome 的保留前缀，绝不回退成 osHome 路径，避免与 dshHome 身份碰撞；
 *  - `@$/` 后为空、`..`、`.`、空段、绝对路径等 normalizeHomeRel 拒绝的形状。
 */
export declare function splitRootRef(ref: unknown): {
    root: PluginDataRoot;
    rel: string;
} | null;
/**
 * dshHome 相对 OS home 的前缀（规划术语：`dshHomePrefixInOsHome`）。
 *
 * 只认同一个目录边界：`C:/Users/x` 与 `C:/Users/x/.dsh` → `.dsh`；`C:/Users/x2/.dsh` → null。
 * dshHome 不在 OS home 内、或任一参数缺失 → null（调用方据此判定「不是 A 声明场景」）。
 * 两者相等（dshHome === osHome）→ 空串（合法前缀：声明路径就是 dshHome 相对路径）。
 * Windows 形态路径按大小写不敏感比较（NTFS），返回的后缀保留 dshHomeDir 的原始大小写。
 */
export declare function dshHomePrefixInOsHome(osHomeDir: string | undefined, dshHomeDir: string): string | null;
/**
 * 把「OS home 相对路径」换算成「dshHome 相对路径」：`('.dsh', '.dsh/bot')` → `'bot'`。
 *
 * 前缀必须按完整路径段匹配：`.dshx/bot` 不命中 `.dsh` → null。
 * rel 等于前缀 → 空串（dshHome 根本身）。prefix 为 null（未知）→ null；prefix 为空串
 * （两个根重合）→ rel 原样返回。Windows 下按大小写不敏感比较（NTFS）。
 * rel 必须已经归一化：本函数只做换算，不替调用方修路径。
 */
export declare function dshHomeRelOfOsHomeRel(prefix: string | null, rel: string): string | null;
/** 一个 cache 洞：某个 root 下的 home 相对路径（文件或目录），其本身与整棵子树都不收录 */
export interface PluginDataCacheHole {
    readonly root: PluginDataRoot;
    readonly rel: string;
}
/**
 * 收集所有 cache 区域的洞（只报告、不收录）。
 *
 * 内置来源里的 cache 区域与自述声明里的 cache 区域都算：只要区域角色是 cache，它的
 * relPath 与整棵子树就必须在收集侧被挖掉（否则「配置区域在前、cache 文件在后」的遍历顺序
 * 会把缓存悄悄带进包）。按 root + rel 去重，保持来源顺序。
 */
export declare function cacheHolesOf(sources: readonly PluginDataSource[]): PluginDataCacheHole[];
/**
 * rel 是否落在某个 cache 洞里（root 必须相等，按完整路径段判定）。
 *
 * `bot/chat-index.sqlite` 命中洞 `bot/chat-index.sqlite`；`bot/chat-index.sqlite.bak`
 * 与 `botx/chat-index.sqlite` 都不命中。rel 先归一化，非法路径一律不命中。
 */
export declare function isUnderCacheHole(root: PluginDataRoot, rel: string, holes: readonly PluginDataCacheHole[]): boolean;
/**
 * 目录区域的排除判定（issue：**excludeRel 是区域相对路径，rel 是 home 相对路径**）。
 *
 * 必须先把 rel 折成区域相对再比：`excludeRel: ['uploads']` 配 `.dsh-wallpaper-engine` 区域时，
 * 真正的判别对象是 `uploads/a.mp4`（区域相对），不是 `.dsh-wallpaper-engine/uploads/a.mp4`（home 相对）——
 * 直接拿 home 相对路径去 startsWith，排除项永远不命中，缓存与大资产会悄悄跟着配置分区一起进包。
 */
export declare function isExcludedRel(area: PluginDataArea, rel: string): boolean;
/** rel 是否属于该区域（文件区域 = 精确相等；目录区域 = 精确相等或前缀） */
export declare function relInArea(area: PluginDataArea, rel: string): boolean;
/**
 * 路径 → 区域（最长前缀优先，root 必须相等）。
 *
 * 为什么必须最长优先：.dsh-wallpaper-engine 与 .dsh-wallpaper-engine/uploads 同时是区域，
 * 短前缀先匹配会把上传的壁纸算进「配置」分区（用户取消勾选大资产也照样带走几百 MB）。
 *
 * 为什么必须带 root：`~/.dsh/bot` 与 `$DSH_HOME/bot` 的 relPath 都叫 `bot`，只按字符串匹配会
 * 把两个物理目录当成同一个区域（双 root 同名）。三参签名是正式契约；两参重载等价于
 * `root='osHome'`，仅为旧调用点保留。
 */
export declare function areaOfPath(entries: readonly {
    source: PluginDataSource;
    area: PluginDataArea;
}[], root: PluginDataRoot, rel: string): {
    source: PluginDataSource;
    area: PluginDataArea;
} | null;
export declare function areaOfPath(entries: readonly {
    source: PluginDataSource;
    area: PluginDataArea;
}[], rel: string): {
    source: PluginDataSource;
    area: PluginDataArea;
} | null;
/** 被内置区域挡掉的声明区域（报告用：包名 + 用户声明的原始路径） */
export interface PluginDataShadow {
    readonly pkg: string;
    readonly path: string;
}
/** 重叠消解结果：保留下来的声明来源 / 整条被挡掉的来源 / 逐区域命中明细 */
export interface PluginDataOverlapResult {
    readonly kept: PluginDataSource[];
    readonly dropped: PluginDataSource[];
    readonly shadowed: PluginDataShadow[];
}
/**
 * 内置区域已覆盖路径上的声明消解（计划 §3.1 D2a）。
 *
 * 规则：同一物理目录不得被两个来源同时认领 —— 内置已覆盖的路径上，用户声明的区域丢弃并
 * 记一条 shadow；只有「可收集角色」（sectionOfRole !== null）的内置区域产生覆盖，内置
 * cache 不挡声明。声明相对 OS home 时，若 `prefix` 已知（dshHome 在 OS home 内的相对前缀），
 * 先换算到 dshHome 再比；换算不命中（`.dshx/...`、段边界外）就保留，绝不按字符串前缀猜。
 *
 * 返回值采用「kept / dropped / shadowed」三态：
 *  - kept：至少还有一个区域存活的声明来源（areas 已剥掉被挡区域）；
 *  - dropped：所有区域都被挡掉、整条不再出现的声明来源；
 *  - shadowed：逐区域的命中明细（pkg = 首个包名，path = 用户声明的原始 relPath）。
 * 声明区域覆盖内置区域的反向情况（例如声明整个 `.dsh`）不在本函数拆分范围 —— 计划只要求
 * 处理「内置已覆盖路径上的声明」，拆子树需要新的采集语义，留给后续步骤。
 */
export declare function resolveDeclaredOverlaps(builtin: readonly PluginDataSource[], declared: readonly PluginDataSource[], prefix?: string | null): PluginDataOverlapResult;
/**
 * C 类（第三方插件自带、落在 `$DSH_HOME/plugin-data/<pkg>/` 下）的预留根来源。
 *
 * 形状固定为三段：`plugin-data/<pkg>` 是 config（并排除 assets/cache 子树）、
 * `.../assets` 是 assets、`.../cache` 是 cache（只报告不收录）。包名必须是合法 npm 名
 * （小写、可带 @scope/），非法包名直接丢弃 —— 包名要拼进磁盘路径，`..`、反斜杠与绝对
 * 路径形态一律不猜。同名包按首次出现去重。
 */
/**
 * dshHome 根下被内置来源认领的顶层目录名（S3：extras 让位的静态依据）。
 *
 * 纯函数、只看内置来源表：动态声明的区域要等扫描后才知，不能进这条静态判据。
 */
/** C 方案的预留根（DSH home 下的顶层目录名）：pluginData 的区域族，不是任何插件的数据目录 */
export declare const RESERVED_PLUGIN_DATA_ROOT = "plugin-data";
/**
 * extras 必须让位的 `$DSH_HOME` 顶层段。
 *
 * `prefix` 是本机「OS home → $DSH_HOME」的相对前缀（`dshHomePrefixInOsHome` 的结果）：
 * 传了就**同时**把 osHome 区域换算进 dshHome 命名空间 —— 当 `$DSH_HOME` 落在系统家目录
 * 里面时（默认 `~/.dsh` 就是），`.dsh/xxx` 与 `xxx` 指的是同一块数据；只认 dshHome 区域
 * 会让 pluginData 收 `xxx`、extras 又收一遍 `.dsh/xxx`（审计 AU-4 的双收）。
 * 缺省 null = 不换算（静态清单口径，供源码级守卫与本机无关的场景用）。
 */
export declare function claimedDshHomeTopLevels(sources?: readonly PluginDataSource[], prefix?: string | null): string[];
/** 预留根清单的读取上限（超过即停并报码：目录可能被其它进程灌满，遍历成本不受控） */
export declare const RESERVED_ROOT_MAX_ENTRIES = 1000;
export declare function reservedRootSources(packageNames: readonly string[]): PluginDataSource[];
/** 自述声明里被丢弃的一条区域（path 仅用于报告，可能是非字符串的原值） */
export interface PluginDataDroppedArea {
    readonly path: string;
    /**
     * not-an-object：条目不是对象；reserved-prefix：path 以 dshHome 保留前缀 `@$` 开头；
     * invalid-path：路径形状非法；invalid-id：声明了 id 但形状非法；
     * duplicate-id：同一来源内 id 重复（保留先出现的）
     */
    readonly reason: 'not-an-object' | 'reserved-prefix' | 'invalid-path' | 'invalid-id' | 'duplicate-id';
}
/** 逐区域解析结果：areas 是合法区域（与 source.areas 同一数组），source 全非法时为 null */
export interface ParsedDeclaredAreas {
    readonly source: PluginDataSource | null;
    readonly areas: readonly PluginDataArea[];
    readonly dropped: readonly PluginDataDroppedArea[];
}
/**
 * 归一化声明方的稳定身份：小写字母/数字开头，其余只允许小写字母、数字、`.`、`_`、`-`，
 * 总长 1–40。
 *
 * 形状非法返回 null（调用方据此丢弃**整条区域**：身份是勾选状态的锚，静默改名会让用户
 * 的勾选悄悄漂到另一块数据上）。
 */
export declare function normalizeAreaId(value: unknown): string | null;
/** rel 是否落在任一条 `prefixes` 之下（完整路径段边界；空清单 = 全部命中） */
export declare function isWithinAnyPrefix(rel: string, prefixes: readonly string[]): boolean;
/**
 * 解析一个已安装插件 package.json 里的自述声明（dsh.dataDirs），**逐区域**判定。
 *
 * 契约（对外文档见 docs/contracts/plugin-data-declaration.md）：
 *   { "dsh": { "dataDirs": [ { "path": ".my-plugin", "role": "config", "env": ["MY_PLUGIN_DIR"] } ] } }
 *
 * 与旧 parseDeclaredDataDirs 的差别：单个区域非法只丢该条（进 dropped），合法区域照常保留，
 * 不再「一条坏声明作废整包」。形状不认识（manifest/dsh/dataDirs 不是对象或数组）仍返回
 * source: null 且 dropped 为空 —— 那是「没有声明」，不是「声明坏了」。
 * role 缺省 config（只认 assets/cache）；env/exclude 里的非字符串/非法项照旧过滤。
 * 新字段（都可不写）：`id`（稳定身份，形状非法或同源重复 → 整条丢弃）、`kind`（同 role，
 * 优先）、`backup`（take/skip，与 kind 正交）、`include`（只收这些子路径）、`required`
 * （没有就在导出时告警）。
 * path 以 dshHome 保留前缀 `@$` 开头的区域整条丢弃（reason: 'reserved-prefix'），不剥前缀猜根。
 */
export declare function parseDeclaredAreas(packageName: string, manifest: unknown): ParsedDeclaredAreas;
/**
 * 旧契约薄包装：形状不认识或**任一区域非法** → 整条 null（parseDeclaredDataDirs 的历史语义）。
 *
 * src/adapters/plugins.ts 仍在用这条签名；新代码应改用 parseDeclaredAreas 拿到逐区域
 * 明细。这里只做转调，不复制解析逻辑，避免两套语义分叉。
 */
export declare function parseDeclaredDataDirs(packageName: string, manifest: unknown): PluginDataSource | null;
