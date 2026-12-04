// Cordis reads YAML !!js scalars as { __jsExpr }. Armory represents the same expression
// as text in project JSON. Track the YAML tags separately so the public and private
// field handling can share the text form without evaluating any expression.
type Config = Record<string, unknown>;
const scalarFields = ['command', 'cwd', 'url'] as const;

function mapValues(config: Config, visit: (value: unknown, path: string[]) => unknown): Config {
  const result = { ...config };
  for (const field of scalarFields) if (field in result) result[field] = visit(result[field], [field]);
  if (Array.isArray(result.args)) result.args = result.args.map((v, i) => visit(v, ['args', String(i)]));
  for (const field of ['env', 'headers']) {
    const dict = result[field];
    if (dict && typeof dict === 'object' && !Array.isArray(dict)) result[field] = Object.fromEntries(
      Object.entries(dict).map(([key, value]) => [key, visit(value, [field, key])]));
  }
  return result;
}

export function readMcpPatchValues(config: Config) {
  const taggedFields: string[] = [];
  const fields = mapValues(config, (value, path) => {
    if (!value || typeof value !== 'object' || !('__jsExpr' in value) || typeof value.__jsExpr !== 'string') return value;
    taggedFields.push(JSON.stringify(path));
    return '!!js ' + value.__jsExpr;
  });
  return { fields, taggedFields };
}

export function writeMcpPatchValues(config: Config, taggedFields?: readonly string[]): Config {
  if (!taggedFields?.length) return config;
  const tagged = new Set(taggedFields);
  return mapValues(config, (value, path) => tagged.has(JSON.stringify(path)) && typeof value === 'string' && value.startsWith('!!js ')
    ? { __jsExpr: value.slice(5) } : value);
}

export interface ArmoryServerOptions {
  disabled?: boolean;
  toolCallTimeoutMs?: number;
  failOnStartupError?: boolean;
  reconnect?: Record<string, number | boolean>;
}

export function armoryServerOptions(config: Config, disabled: unknown): ArmoryServerOptions | undefined {
  const options: ArmoryServerOptions = {};
  if (typeof disabled === 'boolean') options.disabled = disabled;
  if (typeof config.toolCallTimeoutMs === 'number') options.toolCallTimeoutMs = config.toolCallTimeoutMs;
  if (typeof config.failOnStartupError === 'boolean') options.failOnStartupError = config.failOnStartupError;
  const reconnect = config.reconnect;
  if (reconnect && typeof reconnect === 'object' && !Array.isArray(reconnect)) {
    options.reconnect = Object.fromEntries(Object.entries(reconnect).filter(([key, value]) =>
      key === 'enabled' ? typeof value === 'boolean' :
        ['initialDelayMs', 'maxDelayMs', 'maxAttempts'].includes(key) && typeof value === 'number'));
  }
  return Object.keys(options).length ? options : undefined;
}
