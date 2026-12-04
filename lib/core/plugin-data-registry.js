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
export const BUILTIN_PLUGIN_DATA_SOURCES = [
    {
        // README「配置与数据」表逐项明示：数据目录 + 缓存/上传/官方资源的覆盖变量
        id: 'wallpaper-engine',
        packages: ['dsh-plugin-wallpaper-engine'],
        evidence: 'documented',
        areas: [
            {
                root: 'osHome',
                relPath: '.dsh-wallpaper-engine',
                role: 'config',
                labelKey: 'pluginAreaLabel.wallpaperSettings',
                envOverrides: ['DSH_WE_DATA_DIR'],
                // cache = 抽帧/转码/缩略图（可再生产物）；uploads 进 assets；bin 由插件管理（按需下载的运行时）
                excludeRel: ['cache', 'uploads', 'bin'],
            },
            {
                root: 'osHome',
                relPath: '.dsh-wallpaper-engine/uploads',
                role: 'assets',
                labelKey: 'pluginAreaLabel.wallpaperUploads',
                envOverrides: ['DSH_WE_DATA_DIR', 'DSH_WE_UPLOAD_DIR'],
            },
            {
                root: 'osHome',
                relPath: '.dsh-wallpaper-engine/cache',
                role: 'cache',
                labelKey: 'pluginAreaLabel.wallpaperCache',
                envOverrides: ['DSH_WE_DATA_DIR', 'DSH_WE_CACHE_DIR'],
            },
        ],
    },
    {
        // 本机实测（~/.mnemon 下 runtime / data / documents 三个子目录）；MNEMON_DATA_DIR 覆盖整个根
        id: 'mnemon',
        packages: ['dsh-mnemon'],
        evidence: 'measured',
        areas: [
            { root: 'osHome', relPath: '.mnemon/runtime', role: 'config', labelKey: 'pluginAreaLabel.mnemonRuntime', envOverrides: ['MNEMON_DATA_DIR'] },
            { root: 'osHome', relPath: '.mnemon/data', role: 'assets', labelKey: 'pluginAreaLabel.mnemonData', envOverrides: ['MNEMON_DATA_DIR'] },
            { root: 'osHome', relPath: '.mnemon/documents', role: 'assets', labelKey: 'pluginAreaLabel.mnemonDocuments', envOverrides: ['MNEMON_DATA_DIR'] },
            // 本机实测：skills/ledger.json 存已安装技能、草稿、评审与版本轨迹（suggestions/drafts/reviews/
            // versions/trajectories/installs），是用户资产；skills/market 只是官方市场清单缓存（可重建）⇒ 排除。
            {
                root: 'osHome', relPath: '.mnemon/skills', role: 'assets', labelKey: 'pluginAreaLabel.mnemonSkills',
                envOverrides: ['MNEMON_DATA_DIR'], excludeRel: ['market'],
            },
        ],
    },
    {
        // 源码实测（lib/index.js:318-345、551-555）：主题设置 theme-config.json、上传的壁纸 wallpaper.jpg、
        // 视频 wallpaper.<ext>（≤2GB）、字体、轮换池 rotation/ —— 全是用户资产，不是配置。
        // 两个 *.upload.tmp / *.download.tmp 是上传/下载中途的临时文件（可能半截且巨大）⇒ 排除。
        id: 'any-background',
        packages: ['dsh-any-background'],
        evidence: 'documented',
        areas: [{
                root: 'osHome', relPath: '.dsh/.dsh-any-background-data', role: 'assets', labelKey: 'pluginAreaLabel.anyBackground',
                excludeRel: ['*.upload.tmp', '*.download.tmp'],
            }],
    },
    {
        // README 明示 ~/.opencode2dsh/adapter-status.json
        id: 'opencode2dsh',
        packages: ['@opencode2dsh/dsh-plugin'],
        evidence: 'documented',
        areas: [{ root: 'osHome', relPath: '.opencode2dsh', role: 'config', labelKey: 'pluginAreaLabel.opencode2dsh' }],
    },
    {
        // DSH 宿主自己的 storages/：三个单文件是配置类状态；会话工程缓存是可再生产物（只报告不收录）。
        // 目录与文件同形（一个叫 session_projcache 的目录 + 一个 session_projcache.json 单文件）。
        id: 'dsh-storages',
        packages: [],
        evidence: 'measured',
        areas: [
            { root: 'dshHome', relPath: 'storages/schedule.json', role: 'config', labelKey: 'pluginAreaLabel.storagesSchedule' },
            { root: 'dshHome', relPath: 'storages/dsh_prompt.json', role: 'config', labelKey: 'pluginAreaLabel.storagesPrompt' },
            { root: 'dshHome', relPath: 'storages/deep-ptc-project-cards.json', role: 'config', labelKey: 'pluginAreaLabel.storagesProjectCards' },
            { root: 'dshHome', relPath: 'storages/session_projcache.json', role: 'cache', labelKey: 'pluginAreaLabel.storagesProjCache' },
            { root: 'dshHome', relPath: 'storages/session_projcache', role: 'cache', labelKey: 'pluginAreaLabel.storagesProjCache' },
        ],
    },
    {
        // ds-bot 把 bot 工作区放在 $DSH_HOME/bot；只有 DS_BOT_HOME 会把它整体搬走。
        // 不能列 DSH_HOME：该区域的根本来就是 $DSH_HOME，一旦列上，凡是设了 DSH_HOME 的机器
        // （真机几乎都有）都会恒判「被覆盖并跳过」—— 看起来「内置来源没生效」，实际是被自己挡掉
        // （exec-s5 在真机实测复现；同 docs/proposals/ds-bot-data-dirs.md §2.2）。
        // logs 与 state.lock 是可重建/运行时锁，永不收录；聊天索引是缓存（带出去只会撑爆包体）。
        id: 'ds-bot',
        packages: ['ds-bot'],
        evidence: 'documented',
        areas: [
            {
                root: 'dshHome',
                relPath: 'bot',
                role: 'config',
                labelKey: 'pluginAreaLabel.botWorkspace',
                envOverrides: ['DS_BOT_HOME'],
                excludeRel: ['logs', 'state.lock'],
            },
            { root: 'dshHome', relPath: 'bot/chat-index.sqlite', role: 'cache', labelKey: 'pluginAreaLabel.botChatIndex' },
        ],
    },
];
/** 角色 → 分区（cache 不属于任何分区） */
export function sectionOfRole(role) {
    if (role === 'config')
        return 'pluginData';
    if (role === 'assets')
        return 'pluginAssets';
    return null;
}
/** 区域的语义分类：新字段 `kind` 优先，老字段 `role` 兜底（两者同义） */
export function areaKind(area) {
    return area.kind ?? area.role;
}
/** 区域是否随包带走：显式 `backup` 优先，否则 cache 一律 skip、其余 take */
export function areaBackup(area) {
    if (area.backup !== undefined)
        return area.backup;
    return areaKind(area) === 'cache' ? 'skip' : 'take';
}
/**
 * 区域最终落到哪个分区（null = 不进包）。
 *
 * 这是 `kind` 与 `backup` 两个正交字段的唯一合流点：分类决定落哪个分区，backup 决定要不要。
 */
export function areaSection(area) {
    if (areaBackup(area) === 'skip')
        return null;
    return sectionOfRole(areaKind(area));
}
/** 该分区要收集的区域清单（保序：来源顺序 → 区域内顺序） */
export function areasForSection(sources, section) {
    const out = [];
    for (const source of sources) {
        for (const area of source.areas) {
            if (areaSection(area) === section)
                out.push({ source, area });
        }
    }
    return out;
}
/**
 * home 相对路径归一化 + 安全判定。
 *
 * 只接受 POSIX 相对路径：拒绝绝对路径（含 Windows 盘符写法 C:/x）、..、反斜杠、空段、
 * 以 / 结尾、含 NUL 的值。
 * 返回 null = 调用方必须报错/跳过，绝不「尽力而为」地拼一个路径出来。
 */
export function normalizeHomeRel(value) {
    if (typeof value !== 'string')
        return null;
    const v = value.trim().replace(/\\/g, '/');
    if (v === '' || v.startsWith('/') || /^[A-Za-z]:/.test(v) || v.includes('\u0000'))
        return null;
    if (v.endsWith('/'))
        return null;
    for (const part of v.split('/')) {
        if (part === '' || part === '.' || part === '..')
            return null;
    }
    return v;
}
/** rel 是否等于 base 或落在 base 之下（完整路径段边界，不看字符串前缀） */
function isRelWithin(rel, base) {
    return rel === base || rel.startsWith(base + '/');
}
/**
 * 单元 id 里的 root 前缀：dshHome 用 `@$`，osHome 不加前缀。
 *
 * 例：`areaKey('osHome','bot') === 'bot'`，`areaKey('dshHome','bot') === '@$bot'`。
 * rel 必须已经是 normalizeHomeRel 的结果（逐字相等）：编码函数不做「顺手修一下」，
 * 否则同一个物理目录会算出两个身份。非法输入返回 null。
 */
export function areaKey(root, rel) {
    const norm = normalizeHomeRel(rel);
    if (norm === null || norm !== rel)
        return null;
    return root === 'dshHome' ? '@$' + norm : norm;
}
/**
 * 包内 ref 的编码：dshHome 用 `@$/`，osHome 不加前缀。
 *
 * 与 areaKey 分开是因为两种载体形状不同（单元 id 是 `<section>:<key>`，包内 ref 是
 * `<rel>` / `@$/rel`）；两者共用同一份 root 语义，编解码必须互逆。
 */
export function encodeRootRef(root, rel) {
    const norm = normalizeHomeRel(rel);
    if (norm === null || norm !== rel)
        return null;
    return root === 'dshHome' ? '@$/' + norm : norm;
}
/**
 * 包内 ref 的解码：`@$/rel` → dshHome，其余合法 home 相对路径 → osHome。
 *
 * 明确拒绝（返回 null，不剥前缀猜根）：
 *  - 非字符串 / 空串 / 含反斜杠（编码形态只有 POSIX）；
 *  - 以 `@$` 开头但不是 `@$/rel` 的任何形状（裸 `@$`、`@$foo`、`@$$x`）——
 *    `@$` 是 dshHome 的保留前缀，绝不回退成 osHome 路径，避免与 dshHome 身份碰撞；
 *  - `@$/` 后为空、`..`、`.`、空段、绝对路径等 normalizeHomeRel 拒绝的形状。
 */
export function splitRootRef(ref) {
    if (typeof ref !== 'string' || ref === '' || ref.includes('\\'))
        return null;
    if (ref.startsWith('@$/')) {
        const rel = ref.slice(3);
        const norm = normalizeHomeRel(rel);
        if (norm === null || norm !== rel)
            return null;
        return { root: 'dshHome', rel };
    }
    // `@$` 是 dshHome 的保留前缀：只接受 `@$/rel`，其余一律拒绝，绝不回退成 osHome 路径
    if (ref.startsWith('@$'))
        return null;
    const norm = normalizeHomeRel(ref);
    if (norm === null || norm !== ref)
        return null;
    return { root: 'osHome', rel: ref };
}
/** 目录比较前的折叠：去首尾空白、反斜杠折 POSIX、去尾斜杠（根 `/` 保留） */
function foldDir(value) {
    const folded = value.trim().replace(/\\/g, '/').replace(/\/+$/, '');
    return folded === '' ? '/' : folded;
}
/** 是否 Windows 形态的绝对目录（盘符或 UNC）；只有这种形态才按大小写不敏感比较 */
function looksLikeWindowsAbs(value) {
    return /^[A-Za-z]:\//.test(value) || value.startsWith('//');
}
/**
 * dshHome 相对 OS home 的前缀（规划术语：`dshHomePrefixInOsHome`）。
 *
 * 只认同一个目录边界：`C:/Users/x` 与 `C:/Users/x/.dsh` → `.dsh`；`C:/Users/x2/.dsh` → null。
 * dshHome 不在 OS home 内、或任一参数缺失 → null（调用方据此判定「不是 A 声明场景」）。
 * 两者相等（dshHome === osHome）→ 空串（合法前缀：声明路径就是 dshHome 相对路径）。
 * Windows 形态路径按大小写不敏感比较（NTFS），返回的后缀保留 dshHomeDir 的原始大小写。
 */
export function dshHomePrefixInOsHome(osHomeDir, dshHomeDir) {
    if (typeof osHomeDir !== 'string' || typeof dshHomeDir !== 'string')
        return null;
    const home = foldDir(osHomeDir);
    const dsh = foldDir(dshHomeDir);
    if (home === '/' || dsh === '/')
        return null;
    const caseFold = looksLikeWindowsAbs(home) || looksLikeWindowsAbs(dsh);
    const cmpHome = caseFold ? home.toLowerCase() : home;
    const cmpDsh = caseFold ? dsh.toLowerCase() : dsh;
    if (cmpDsh === cmpHome)
        return '';
    if (!cmpDsh.startsWith(cmpHome + '/'))
        return null;
    const rel = dsh.slice(home.length + 1);
    return rel === '' ? null : rel;
}
/**
 * 把「OS home 相对路径」换算成「dshHome 相对路径」：`('.dsh', '.dsh/bot')` → `'bot'`。
 *
 * 前缀必须按完整路径段匹配：`.dshx/bot` 不命中 `.dsh` → null。
 * rel 等于前缀 → 空串（dshHome 根本身）。prefix 为 null（未知）→ null；prefix 为空串
 * （两个根重合）→ rel 原样返回。Windows 下按大小写不敏感比较（NTFS）。
 * rel 必须已经归一化：本函数只做换算，不替调用方修路径。
 */
export function dshHomeRelOfOsHomeRel(prefix, rel) {
    if (prefix === null)
        return null;
    const normRel = normalizeHomeRel(rel);
    if (normRel === null || normRel !== rel)
        return null;
    const foldedPrefix = prefix.replace(/\\/g, '/').replace(/\/+$/, '');
    if (foldedPrefix === '')
        return normRel;
    const normPrefix = normalizeHomeRel(foldedPrefix);
    if (normPrefix === null || normPrefix !== foldedPrefix)
        return null;
    const caseFold = process.platform === 'win32';
    const cmpPrefix = caseFold ? normPrefix.toLowerCase() : normPrefix;
    const cmpRel = caseFold ? normRel.toLowerCase() : normRel;
    if (cmpRel === cmpPrefix)
        return '';
    if (!cmpRel.startsWith(cmpPrefix + '/'))
        return null;
    return normRel.slice(normPrefix.length + 1);
}
/**
 * 收集所有 cache 区域的洞（只报告、不收录）。
 *
 * 内置来源里的 cache 区域与自述声明里的 cache 区域都算：只要区域角色是 cache，它的
 * relPath 与整棵子树就必须在收集侧被挖掉（否则「配置区域在前、cache 文件在后」的遍历顺序
 * 会把缓存悄悄带进包）。按 root + rel 去重，保持来源顺序。
 */
export function cacheHolesOf(sources) {
    const holes = [];
    const seen = new Set();
    for (const source of sources) {
        for (const area of source.areas) {
            if (area.role !== 'cache')
                continue;
            const rel = normalizeHomeRel(area.relPath);
            if (rel === null)
                continue;
            const key = area.root + '\u0000' + rel;
            if (seen.has(key))
                continue;
            seen.add(key);
            holes.push({ root: area.root, rel });
        }
    }
    return holes;
}
/**
 * rel 是否落在某个 cache 洞里（root 必须相等，按完整路径段判定）。
 *
 * `bot/chat-index.sqlite` 命中洞 `bot/chat-index.sqlite`；`bot/chat-index.sqlite.bak`
 * 与 `botx/chat-index.sqlite` 都不命中。rel 先归一化，非法路径一律不命中。
 */
export function isUnderCacheHole(root, rel, holes) {
    const norm = normalizeHomeRel(rel);
    if (norm === null)
        return false;
    for (const hole of holes) {
        if (hole.root !== root)
            continue;
        if (isRelWithin(norm, hole.rel))
            return true;
    }
    return false;
}
/**
 * 目录区域的排除判定（issue：**excludeRel 是区域相对路径，rel 是 home 相对路径**）。
 *
 * 必须先把 rel 折成区域相对再比：`excludeRel: ['uploads']` 配 `.dsh-wallpaper-engine` 区域时，
 * 真正的判别对象是 `uploads/a.mp4`（区域相对），不是 `.dsh-wallpaper-engine/uploads/a.mp4`（home 相对）——
 * 直接拿 home 相对路径去 startsWith，排除项永远不命中，缓存与大资产会悄悄跟着配置分区一起进包。
 */
export function isExcludedRel(area, rel) {
    const inner = rel === area.relPath
        ? ''
        : rel.startsWith(area.relPath + '/') ? rel.slice(area.relPath.length + 1) : null;
    if (inner === null || inner === '')
        return false;
    for (const ex of area.excludeRel ?? []) {
        // 通配形态（`*.upload.tmp`）：`*` 只吃一个路径段内的字符。不带 `/` 的模式同时按 basename 比对，
        // 这样 `*.upload.tmp` 也能命中 `sub/wallpaper.upload.tmp`（上传中途文件的落点不受声明方控制）。
        if (ex.includes('*')) {
            if (globSegmentMatch(ex, inner))
                return true;
            if (!ex.includes('/') && globSegmentMatch(ex, inner.slice(inner.lastIndexOf('/') + 1)))
                return true;
            continue;
        }
        if (inner === ex || inner.startsWith(ex + '/'))
            return true;
    }
    return false;
}
/** 单段通配：`*` → 任意非 `/` 字符，其余字符按字面量（与路径判据一样区分大小写）。 */
function globSegmentMatch(pattern, value) {
    let re = '^';
    for (const ch of pattern) {
        if (ch === '*')
            re += '[^/]*';
        else
            re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp(re + '$').test(value);
}
/** rel 是否属于该区域（文件区域 = 精确相等；目录区域 = 精确相等或前缀） */
export function relInArea(area, rel) {
    if (rel === area.relPath)
        return true;
    return rel.startsWith(area.relPath + '/');
}
export function areaOfPath(entries, rootOrRel, maybeRel) {
    let root;
    let rel;
    if (maybeRel === undefined) {
        root = 'osHome';
        rel = rootOrRel;
    }
    else {
        root = rootOrRel;
        rel = maybeRel;
    }
    const norm = normalizeHomeRel(rel);
    if (norm === null)
        return null;
    let best = null;
    for (const entry of entries) {
        if (entry.area.root !== root)
            continue;
        if (!relInArea(entry.area, norm))
            continue;
        if (isExcludedRel(entry.area, norm))
            continue;
        if (best === null || entry.area.relPath.length > best.area.relPath.length)
            best = entry;
    }
    return best;
}
/** 内置区域的覆盖集：按 root 分组，只收「可收集」角色（cache 不产生覆盖） */
function builtinCoverage(builtin) {
    const cover = { osHome: [], dshHome: [] };
    for (const source of builtin) {
        for (const area of source.areas) {
            // 内置 cache 是「知道但不带」，不得挡住用户对同一路径的声明（计划 D2a）。
            if (sectionOfRole(area.role) === null)
                continue;
            const rel = normalizeHomeRel(area.relPath);
            if (rel === null)
                continue;
            if (area.root === 'dshHome')
                cover.dshHome.push(rel);
            else
                cover.osHome.push(rel);
        }
    }
    return cover;
}
/** rel 是否被任一同 root 的内置区域覆盖（含其子树） */
function coveredBy(rel, bases) {
    return bases.some((base) => isRelWithin(rel, base));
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
export function resolveDeclaredOverlaps(builtin, declared, prefix = null) {
    const cover = builtinCoverage(builtin);
    const prefixRel = prefix === null ? null : prefix === '' ? '' : normalizeHomeRel(prefix);
    const kept = [];
    const dropped = [];
    const shadowed = [];
    for (const source of declared) {
        const pkg = source.packages[0] ?? source.id;
        const remaining = [];
        for (const area of source.areas) {
            const rel = normalizeHomeRel(area.relPath);
            let covered = false;
            if (rel !== null) {
                if (area.root === 'dshHome') {
                    covered = coveredBy(rel, cover.dshHome);
                    if (!covered && prefixRel !== null) {
                        const asOsHome = prefixRel === '' ? rel : prefixRel + '/' + rel;
                        covered = coveredBy(asOsHome, cover.osHome);
                    }
                }
                else {
                    covered = coveredBy(rel, cover.osHome);
                    if (!covered && prefixRel !== null) {
                        // A 声明落在 $DSH_HOME 内：换算成 dshHome 相对再看内置是否已覆盖。
                        const mapped = dshHomeRelOfOsHomeRel(prefixRel, rel);
                        if (mapped !== null && mapped !== '')
                            covered = coveredBy(mapped, cover.dshHome);
                    }
                }
            }
            if (covered)
                shadowed.push({ pkg, path: area.relPath });
            else
                remaining.push(area);
        }
        if (remaining.length === 0)
            dropped.push(source);
        else
            kept.push({ ...source, areas: remaining });
    }
    return { kept, dropped, shadowed };
}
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
export const RESERVED_PLUGIN_DATA_ROOT = 'plugin-data';
/**
 * extras 必须让位的 `$DSH_HOME` 顶层段。
 *
 * `prefix` 是本机「OS home → $DSH_HOME」的相对前缀（`dshHomePrefixInOsHome` 的结果）：
 * 传了就**同时**把 osHome 区域换算进 dshHome 命名空间 —— 当 `$DSH_HOME` 落在系统家目录
 * 里面时（默认 `~/.dsh` 就是），`.dsh/xxx` 与 `xxx` 指的是同一块数据；只认 dshHome 区域
 * 会让 pluginData 收 `xxx`、extras 又收一遍 `.dsh/xxx`（审计 AU-4 的双收）。
 * 缺省 null = 不换算（静态清单口径，供源码级守卫与本机无关的场景用）。
 */
export function claimedDshHomeTopLevels(sources = BUILTIN_PLUGIN_DATA_SOURCES, prefix = null) {
    // C 方案的预留根不是「来源区域」，但同样归 pluginData 管：一并让位，别让它落进 extras。
    const out = new Set([RESERVED_PLUGIN_DATA_ROOT]);
    for (const source of sources) {
        for (const area of source.areas) {
            const rel = area.root === 'dshHome'
                ? area.relPath
                : (prefix === null ? null : dshHomeRelOfOsHomeRel(prefix, area.relPath));
            if (rel === null)
                continue;
            const top = rel.split('/')[0];
            if (top !== undefined && top !== '')
                out.add(top);
        }
    }
    return [...out].sort();
}
/** 预留根清单的读取上限（超过即停并报码：目录可能被其它进程灌满，遍历成本不受控） */
export const RESERVED_ROOT_MAX_ENTRIES = 1000;
export function reservedRootSources(packageNames) {
    const out = [];
    const seen = new Set();
    for (const name of packageNames) {
        if (typeof name !== 'string' || !isNpmPackageName(name))
            continue;
        if (seen.has(name))
            continue;
        seen.add(name);
        const base = 'plugin-data/' + name;
        out.push({
            id: 'reserved:' + name,
            packages: [name],
            evidence: 'fixture',
            areas: [
                { root: 'dshHome', relPath: base, role: 'config', excludeRel: ['assets', 'cache'] },
                { root: 'dshHome', relPath: base + '/assets', role: 'assets' },
                { root: 'dshHome', relPath: base + '/cache', role: 'cache' },
            ],
        });
    }
    return out;
}
/** npm 包名（含 scope）的保守形状：全小写；不含 `/` 以外的路径分隔符；拒绝 `.`/`..` 段 */
function isNpmPackageName(name) {
    if (name.includes('..') || name.includes('\\'))
        return false;
    return /^(@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/.test(name);
}
/** 把声明里的 path 原值变成可读的报告文本（不回读、不修正；toString 抛错时退回空串） */
function describeDeclaredPath(value) {
    if (typeof value === 'string')
        return value;
    if (value === undefined || value === null)
        return '';
    try {
        return String(value);
    }
    catch {
        return '';
    }
}
/** 显示名的长度上限（界面一行放得下；超出按非法处理，不截断也不丢区域） */
const MAX_AREA_LABEL_CHARS = 40;
/**
 * 归一化声明方的显示名：**只影响文案**，所以形状不合就当成「没写」—— 不丢区域、不猜修正。
 * 拒绝：非字符串 / 空白 / 含控制字符（换行会把界面撑破）/ 超过 40 字符。
 */
function normalizeAreaLabel(value) {
    if (typeof value !== 'string')
        return undefined;
    const text = value.trim();
    if (text === '' || text.length > MAX_AREA_LABEL_CHARS)
        return undefined;
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(text))
        return undefined;
    return text;
}
/**
 * 归一化声明方的稳定身份：小写字母/数字开头，其余只允许小写字母、数字、`.`、`_`、`-`，
 * 总长 1–40。
 *
 * 形状非法返回 null（调用方据此丢弃**整条区域**：身份是勾选状态的锚，静默改名会让用户
 * 的勾选悄悄漂到另一块数据上）。
 */
export function normalizeAreaId(value) {
    if (typeof value !== 'string')
        return null;
    const text = value.trim();
    if (text === '' || text.length > 40)
        return null;
    return /^[a-z0-9][a-z0-9._-]*$/.test(text) ? text : null;
}
/** rel 是否落在任一条 `prefixes` 之下（完整路径段边界；空清单 = 全部命中） */
export function isWithinAnyPrefix(rel, prefixes) {
    if (prefixes.length === 0)
        return true;
    for (const prefix of prefixes) {
        if (isRelWithin(rel, prefix))
            return true;
    }
    return false;
}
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
export function parseDeclaredAreas(packageName, manifest) {
    const empty = { source: null, areas: [], dropped: [] };
    if (manifest === null || typeof manifest !== 'object')
        return empty;
    const dsh = manifest.dsh;
    if (dsh === null || typeof dsh !== 'object')
        return empty;
    const raw = dsh.dataDirs;
    if (!Array.isArray(raw) || raw.length === 0)
        return empty;
    const areas = [];
    const dropped = [];
    const usedIds = new Set();
    for (let index = 0; index < raw.length; index += 1) {
        const item = raw[index];
        if (item === null || typeof item !== 'object') {
            dropped.push({ path: `(dataDirs[${index}])`, reason: 'not-an-object' });
            continue;
        }
        const rec = item;
        // `@$` 是 dshHome 的保留前缀：自述声明一律相对 OS home，出现该前缀说明条目在试探编码空间，
        // 整条丢弃（不剥前缀、不猜根），避免与 dshHome 区域撞同一身份。
        if (typeof rec.path === 'string' && rec.path.trim().startsWith('@$')) {
            dropped.push({ path: rec.path, reason: 'reserved-prefix' });
            continue;
        }
        const relPath = normalizeHomeRel(rec.path);
        if (relPath === null) {
            dropped.push({ path: describeDeclaredPath(rec.path), reason: 'invalid-path' });
            continue;
        }
        const role = rec.role === 'assets' ? 'assets' : rec.role === 'cache' ? 'cache' : 'config';
        // kind 是 role 的正式名；两个都写时以 kind 为准（老插件 log 只需改一个字段）
        const kind = rec.kind === 'assets' ? 'assets'
            : rec.kind === 'cache' ? 'cache'
                : rec.kind === 'config' ? 'config'
                    : role;
        const backup = rec.backup === 'skip' ? 'skip' : 'take';
        const areaId = rec.id === undefined ? null : normalizeAreaId(rec.id);
        if (rec.id !== undefined && areaId === null) {
            dropped.push({ path: relPath, reason: 'invalid-id' });
            continue;
        }
        if (areaId !== null && usedIds.has(areaId)) {
            dropped.push({ path: relPath, reason: 'duplicate-id' });
            continue;
        }
        if (areaId !== null)
            usedIds.add(areaId);
        const includes = Array.isArray(rec.include)
            ? rec.include.map((e) => normalizeHomeRel(e)).filter((e) => e !== null)
            : [];
        const envOverrides = Array.isArray(rec.env)
            ? rec.env.filter((e) => typeof e === 'string' && e !== '')
            : [];
        const excludes = Array.isArray(rec.exclude)
            ? rec.exclude.map((e) => normalizeHomeRel(e)).filter((e) => e !== null)
            : [];
        // 自述声明一律相对 OS home（A 类）；$DSH_HOME 内的声明由 D2a 重叠消解处理，不在这里改 root。
        const label = normalizeAreaLabel(rec.label);
        areas.push({
            root: 'osHome',
            relPath,
            role,
            ...(kind !== role ? { kind } : {}),
            ...(backup === 'skip' ? { backup } : {}),
            ...(areaId !== null ? { areaId } : {}),
            ...(includes.length > 0 ? { includeRel: includes } : {}),
            ...(rec.required === true ? { required: true } : {}),
            ...(label !== undefined ? { label } : {}),
            ...(envOverrides.length > 0 ? { envOverrides } : {}),
            ...(excludes.length > 0 ? { excludeRel: excludes } : {}),
        });
    }
    const source = areas.length === 0
        ? null
        : { id: 'declared:' + packageName, packages: [packageName], evidence: 'documented', areas };
    return { source, areas, dropped };
}
/**
 * 旧契约薄包装：形状不认识或**任一区域非法** → 整条 null（parseDeclaredDataDirs 的历史语义）。
 *
 * src/adapters/plugins.ts 仍在用这条签名；新代码应改用 parseDeclaredAreas 拿到逐区域
 * 明细。这里只做转调，不复制解析逻辑，避免两套语义分叉。
 */
export function parseDeclaredDataDirs(packageName, manifest) {
    const parsed = parseDeclaredAreas(packageName, manifest);
    if (parsed.dropped.length > 0)
        return null;
    return parsed.source;
}
//# sourceMappingURL=plugin-data-registry.js.map