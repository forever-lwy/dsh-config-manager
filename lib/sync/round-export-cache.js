function optionsKeyOf(id, opts) {
    const limit = opts.sessions?.limit ?? '';
    const items = opts.includeItems?.[id];
    const itemKey = items !== undefined ? items.join('\u0000') : '';
    return `${limit}:${itemKey}`;
}
export class RoundExportCache {
    entries = new Map();
    async getOrExport(adapter, ctx, opts) {
        if (opts.includeSecrets) {
            return adapter.export(ctx, opts);
        }
        const key = `${adapter.id}\u0001${optionsKeyOf(adapter.id, opts)}`;
        const hit = this.entries.get(key);
        if (hit !== undefined)
            return hit;
        const result = await adapter.export(ctx, opts);
        this.entries.set(key, result);
        return result;
    }
    /** 使指定分区的全部导出参数变体失效（applyMergePlan 写入磁盘后调用）。 */
    invalidate(ids) {
        if (ids.length === 0)
            return;
        const prefixes = ids.map((id) => `${id}\u0001`);
        for (const key of this.entries.keys()) {
            if (prefixes.some((prefix) => key.startsWith(prefix))) {
                this.entries.delete(key);
            }
        }
    }
    clear() {
        this.entries.clear();
    }
}
//# sourceMappingURL=round-export-cache.js.map