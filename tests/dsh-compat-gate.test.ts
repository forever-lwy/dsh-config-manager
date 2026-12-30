import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { evaluatePluginCompatibility } from '@deepseek-ai/dsh-app-boot';

const repoRoot = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
  name: string;
  version: string;
  engines: Record<string, string>;
  peerDependencies: Record<string, string>;
};

const manifest = {
  name: pkg.name,
  version: pkg.version,
  engines: pkg.engines,
  peerDependencies: pkg.peerDependencies,
};

test('DSH 0.4.0-rc.2 is the first supported release', () => {
  for (const runtime of ['0.4.0-rc.2', '0.4.0', '0.4.9', '0.5.0', '1.0.0']) {
    assert.equal(
      evaluatePluginCompatibility(manifest, {}, runtime),
      undefined,
      `${runtime} 应被兼容闸放行`,
    );
  }
  for (const runtime of ['0.3.0-rc.4', '0.4.0-alpha.1', '0.4.0-rc.1']) {
    assert.notEqual(
      evaluatePluginCompatibility(manifest, {}, runtime),
      undefined,
      `${runtime} 应仍被兼容闸拦下`,
    );
  }
});
