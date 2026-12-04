/** 台账上限：来源数 / 每来源区域数（防一次畸形 profile 把状态文件撑爆） */
export const LEDGER_MAX_PACKAGES = 200;
export const LEDGER_MAX_AREAS = 50;
export const EMPTY_LEDGER = { version: 1, packages: {} };
export const EMPTY_DRIFT = { added: [], removed: [], moved: [] };
/** 区域 → 台账记录（纯投影，字段一一对应，不做任何猜测） */
export function recordOf(area) {
    return {
        relPath: area.relPath,
        kind: area.kind ?? area.role,
        backup: area.backup ?? ((area.kind ?? area.role) === 'cache' ? 'skip' : 'take'),
        ...(area.areaId !== undefined ? { areaId: area.areaId } : {}),
    };
}
/** 台账 key：同一包在不同档案里可以有不同的声明，必须分开记 */
export function ledgerKey(profile, packageName) {
    return profile + '|' + packageName;
}
/**
 * 两份声明集合的差异。
 *
 * 配对规则（先 id 后路径，绝不按相似度猜）：
 *  - 双方都带 `areaId`：同 id = 同一个区域；路径变了记 `moved`，没变 = 未变化；
 *  - 至少一方没 id：按 `relPath` 精确配对，配不上的进 added / removed。
 */
export function diffDeclarations(previous, next) {
    if (previous === undefined || previous.length === 0)
        return EMPTY_DRIFT;
    const added = [];
    const removed = [];
    const moved = [];
    const byId = new Map();
    const byPath = new Map();
    for (const rec of previous) {
        if (rec.areaId !== undefined)
            byId.set(rec.areaId, rec);
        else
            byPath.set(rec.relPath, rec);
    }
    const matched = new Set();
    for (const rec of next) {
        const prev = rec.areaId !== undefined ? byId.get(rec.areaId) : byPath.get(rec.relPath);
        if (prev === undefined) {
            added.push(rec);
            continue;
        }
        matched.add(prev);
        if (prev.relPath !== rec.relPath)
            moved.push({ from: prev, to: rec });
    }
    for (const rec of previous) {
        if (!matched.has(rec))
            removed.push(rec);
    }
    return { added, removed, moved };
}
export function isEmptyDrift(drift) {
    return drift.added.length === 0 && drift.removed.length === 0 && drift.moved.length === 0;
}
/** 漂移里的路径清单（给告警文案用；超出上限折叠为「等 N 条」） */
export function driftPaths(drift, limit) {
    const out = [];
    for (const rec of drift.removed)
        out.push(rec.relPath);
    for (const pair of drift.moved)
        out.push(pair.from.relPath + ' → ' + pair.to.relPath);
    for (const rec of drift.added)
        out.push(rec.relPath);
    if (out.length <= limit)
        return out;
    return [...out.slice(0, limit), '+' + String(out.length - limit)];
}
/** 解析台账：形状不认识 = 空台账（只丢历史提示，绝不阻塞收集） */
export function parseLedger(raw) {
    if (raw === null || typeof raw !== 'object')
        return EMPTY_LEDGER;
    const rec = raw;
    if (rec.version !== 1)
        return EMPTY_LEDGER;
    if (rec.packages === null || typeof rec.packages !== 'object')
        return EMPTY_LEDGER;
    const packages = {};
    for (const [key, value] of Object.entries(rec.packages)) {
        if (value === null || typeof value !== 'object')
            continue;
        const entry = value;
        if (typeof entry.at !== 'string' || !Array.isArray(entry.areas))
            continue;
        const areas = [];
        for (const item of entry.areas) {
            if (item === null || typeof item !== 'object')
                continue;
            const area = item;
            if (typeof area.relPath !== 'string' || area.relPath === '')
                continue;
            const kind = area.kind === 'assets' ? 'assets' : area.kind === 'cache' ? 'cache' : 'config';
            const backup = area.backup === 'skip' ? 'skip' : 'take';
            areas.push({
                relPath: area.relPath,
                kind,
                backup,
                ...(typeof area.areaId === 'string' && area.areaId !== '' ? { areaId: area.areaId } : {}),
            });
            if (areas.length >= LEDGER_MAX_AREAS)
                break;
        }
        packages[key] = { at: entry.at, areas };
        if (Object.keys(packages).length >= LEDGER_MAX_PACKAGES)
            break;
    }
    return { version: 1, packages };
}
/** 写入一个来源的最新声明（不可变更新；超出上限时丢弃最早的一条 key） */
export function withPackage(ledger, key, areas, at) {
    const packages = { ...ledger.packages, [key]: { at, areas } };
    const keys = Object.keys(packages);
    if (keys.length > LEDGER_MAX_PACKAGES) {
        for (const stale of keys.slice(0, keys.length - LEDGER_MAX_PACKAGES))
            delete packages[stale];
    }
    return { version: 1, packages };
}
//# sourceMappingURL=plugin-data-drift.js.map