const scalarFields = ['command', 'cwd', 'url'];
function mapValues(config, visit) {
    const result = { ...config };
    for (const field of scalarFields)
        if (field in result)
            result[field] = visit(result[field], [field]);
    if (Array.isArray(result.args))
        result.args = result.args.map((v, i) => visit(v, ['args', String(i)]));
    for (const field of ['env', 'headers']) {
        const dict = result[field];
        if (dict && typeof dict === 'object' && !Array.isArray(dict))
            result[field] = Object.fromEntries(Object.entries(dict).map(([key, value]) => [key, visit(value, [field, key])]));
    }
    return result;
}
export function readMcpPatchValues(config) {
    const taggedFields = [];
    const fields = mapValues(config, (value, path) => {
        if (!value || typeof value !== 'object' || !('__jsExpr' in value) || typeof value.__jsExpr !== 'string')
            return value;
        taggedFields.push(JSON.stringify(path));
        return '!!js ' + value.__jsExpr;
    });
    return { fields, taggedFields };
}
export function writeMcpPatchValues(config, taggedFields) {
    if (!taggedFields?.length)
        return config;
    const tagged = new Set(taggedFields);
    return mapValues(config, (value, path) => tagged.has(JSON.stringify(path)) && typeof value === 'string' && value.startsWith('!!js ')
        ? { __jsExpr: value.slice(5) } : value);
}
export function armoryServerOptions(config, disabled) {
    const options = {};
    if (typeof disabled === 'boolean')
        options.disabled = disabled;
    if (typeof config.toolCallTimeoutMs === 'number')
        options.toolCallTimeoutMs = config.toolCallTimeoutMs;
    if (typeof config.failOnStartupError === 'boolean')
        options.failOnStartupError = config.failOnStartupError;
    const reconnect = config.reconnect;
    if (reconnect && typeof reconnect === 'object' && !Array.isArray(reconnect)) {
        options.reconnect = Object.fromEntries(Object.entries(reconnect).filter(([key, value]) => key === 'enabled' ? typeof value === 'boolean' :
            ['initialDelayMs', 'maxDelayMs', 'maxAttempts'].includes(key) && typeof value === 'number'));
    }
    return Object.keys(options).length ? options : undefined;
}
//# sourceMappingURL=mcp-patch-values.js.map