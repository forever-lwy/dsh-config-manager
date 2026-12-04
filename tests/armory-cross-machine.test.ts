import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createAdapters } from '../src/adapters/index.ts';
import { makeContext, MemSnapshotStore } from '../src/adapters/test-helpers.ts';
import { tryDecryptCredentials } from '../src/routes/route-support.ts';
import { WorkspaceProjectFiles, validProjectPath } from '../src/core/workspace-project-files.ts';
import { Importer } from '../src/core/importer.ts';
import { SyncEngine } from '../src/sync/sync-engine.ts';
import { decryptSectionsPayload } from '../src/sync/snapshot-crypto.ts';
import { isEncryptedSections } from '../src/sync/transport.ts';
import type { SectionId } from '../src/schema/types.ts';
import { FakeTransport } from './sync-merge/helpers.ts';

const ns = 'session-title-pattern';
const defaults = { template: '{topic}', provider: '', model: '', timeoutMs: 30000 };
const custom = { template: '{date} | {topic}', provider: 'example', model: 'title', timeoutMs: 9000 };
const mcpPath = '.dsh/mcp.json';
const projectKey = 'project-credential-fixture';
const globalKey = 'global-credential-fixture';
const sections: SectionId[] = ['workspaces', 'mcp', 'settings'];

async function machine(root: string, device: string, transport: FakeTransport) {
  const home = path.join(root, device);
  await fs.mkdir(home);
  const ctx = makeContext('linux', home, 'web');
  Object.assign(ctx, { projectFiles: new WorkspaceProjectFiles(ctx.workspace) });
  ctx.settings.ns.set(ns, { value: defaults, base: defaults, user: {}, revision: 0, secrets: [] });
  const adapters = createAdapters({ namespaces: [ns] });
  const importer = new Importer({ ctx, adapters, snapshotStore: new MemSnapshotStore() });
  const engine = new SyncEngine({ ctx, adapters, importer, transport, sections, optInSections: sections,
    stateDir: path.join(home, 'state'), localSnapshotsDir: path.join(home, 'ancestors') });
  return { ctx, engine, importer, home };
}

test('encrypted push and pull restore Armory credentials, isolated project files and pristine title settings on a second machine', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dcm-armory-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const transport = new FakeTransport();
  const source = await machine(root, 'source', transport);
  const target = await machine(root, 'target', transport);
  const url = 'https://example.invalid/mcp';
  const digest = createHash('sha256').update(url).digest('hex').slice(0, 32);
  const tokenFile = path.join('armory-oauth', digest + '.json');
  const token = JSON.stringify({ serverUrl: url, tokens: { access_token: 'oauth-test-fixture' } });
  await fs.mkdir(path.join(source.home, 'armory-oauth'));
  await fs.writeFile(path.join(source.home, tokenFile), token);
  const layer = 'profiles/web/cordis.patch.yml';
  source.ctx.patchFile.bucket(layer).set('mcp-example', { lineId: 'mcp-example',
    raw: { id: 'mcp-example', name: '@deepseek-ai/dsh-mcp-client', disabled: true,
      config: { serverName: 'example', transport: 'streamable-http', toolCallTimeoutMs: 40000, reconnect: { enabled: true }, url, headers: { 'X-Arbitrary': globalKey, 'X-Expression': { __jsExpr: '(process.env.DEMO ?? "opaque-fallback")' } } } } });
  source.ctx.settings.ns.set(ns, { value: custom, base: defaults, revision: 1, secrets: [] });

  for (const id of ['project-a', 'project-b']) {
    const project = path.join(source.home, id);
    await source.ctx.workspace.writeRecord({ id, path: project, sessionIds: [] });
    const skill = id === 'project-a' ? '.agents/skills/review' : '.dsh/skills/review';
    await fs.mkdir(path.join(project, skill), { recursive: true });
    await fs.mkdir(path.join(project, '.dsh'), { recursive: true });
    await fs.writeFile(path.join(project, skill, 'SKILL.md'), '# ' + id);
    await fs.writeFile(path.join(project, skill, 'tool'), Buffer.from([0, 255, 23]), { mode: 0o700 });
    await fs.writeFile(path.join(project, mcpPath), JSON.stringify({ exclude: ['shared'], mcpServers: {
      same: { command: 'node', env: { FREEFORM: projectKey + id, API_KEY: '${FROM_ENV}' } },
    } }));
  }
  const password = 'temporary test password';
  const push = await source.engine.push({ password, encrypt: true, includeSecrets: true });
  assert.equal(push.ok, true, JSON.stringify(push.warnings));
  const snap = await transport.download(push.snapshotId);
  assert.ok(isEncryptedSections(snap.sections));
  assert.ok(snap.credentials, 'MCP credentials alone must generate a credential payload');
  const payload = await decryptSectionsPayload(snap.sections.encrypted, password);
  for (const secret of [projectKey, globalKey, 'opaque-fallback', 'oauth-test-fixture']) assert.ok(!JSON.stringify(payload).includes(secret));
  const preview = await target.engine.preview({ snapshotId: push.snapshotId, password });
  assert.ok(preview.plan, preview.message);
  t.after(() => fs.rm(preview.zipPath, { force: true }));
  const downloaded = await target.engine.downloadSnapshot({ snapshotId: push.snapshotId, password, dir: target.home });
  const wizardCredentials = await tryDecryptCredentials(downloaded.path, password);
  const wizard = await target.importer.createImportPlan(downloaded.path, { strategy: 'merge', resolutions: {}, pathMappings: [] },
    { decryptedCredentials: wizardCredentials });
  assert.ok(wizard.items.some(i => i.id === 'armory-token:' + digest && i.kind === 'Create'));
  const { plan } = preview;
  assert.equal(plan.items.find(i => i.id === 'settings:' + ns)?.kind, 'Create');
  assert.ok(plan.items.some(i => i.id === 'armory-token:' + digest && i.kind === 'Create'));
  assert.equal(plan.items.filter(i => i.id.startsWith('workspace-file:')).length, 6);
  for (const secret of [projectKey, globalKey, 'opaque-fallback', 'oauth-test-fixture']) assert.ok(!JSON.stringify(plan).includes(secret));
  const applied = await target.engine.applyItems(preview.zipPath, plan, { credentials: preview.credentials,
    remoteSnapshotId: push.snapshotId, ancestorPassword: password });
  assert.equal(applied.ok, true, JSON.stringify({ failed: applied.failed, warnings: applied.warnings }));
  assert.deepEqual((await target.ctx.settings.describe(ns)).value, custom);
  const restored = target.ctx.patchFile.bucket(layer).get('mcp-example')?.raw as { disabled: boolean; config: { toolCallTimeoutMs: number; reconnect: unknown; headers: Record<string,string> } };
  assert.equal(restored.disabled, true);
  assert.equal(restored.config.toolCallTimeoutMs, 40000);
  assert.deepEqual(restored.config.reconnect, { enabled: true });
  assert.equal(restored.config.headers['X-Arbitrary'], globalKey);
  assert.deepEqual(restored.config.headers['X-Expression'], { __jsExpr: '(process.env.DEMO ?? "opaque-fallback")' });
  assert.equal(await fs.readFile(path.join(target.home, tokenFile), 'utf8'), token);
  assert.equal((await fs.stat(path.join(target.home, tokenFile))).mode & 0o777, 0o600);
  for (const id of ['project-a', 'project-b']) {
    const project = path.join(target.home, id);
    const skill = id === 'project-a' ? '.agents/skills/review' : '.dsh/skills/review';
    const mcp = JSON.parse(await fs.readFile(path.join(project, mcpPath), 'utf8'));
    assert.equal(mcp.mcpServers.same.env.FREEFORM, projectKey + id);
    assert.equal(mcp.mcpServers.same.env.API_KEY, '${FROM_ENV}');
    assert.deepEqual(mcp.exclude, ['shared']);
    assert.equal(await fs.readFile(path.join(project, skill, 'SKILL.md'), 'utf8'), '# ' + id);
    assert.deepEqual(await fs.readFile(path.join(project, skill, 'tool')), Buffer.from([0, 255, 23]));
    assert.ok((await fs.stat(path.join(project, skill, 'tool'))).mode & 0o100);
  }
  const again = await target.engine.preview({ snapshotId: push.snapshotId, password });
  assert.ok(again.plan);
  t.after(() => fs.rm(again.zipPath, { force: true }));
  assert.ok(again.plan.items.filter(i => i.id === 'mcp:example' || i.id.startsWith('workspace-file:') ||
    i.id === 'settings:' + ns || i.id.startsWith('armory-token:')).every(i => i.kind === 'Skip'));
});

test('a plain MCP snapshot preserves local secrets and a new encrypted snapshot carries a secret-only rotation', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dcm-mcp-rotation-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const transport = new FakeTransport();
  const source = await machine(root, 'source', transport);
  const target = await machine(root, 'target', transport);
  function set(device: typeof source, key: string) {
    device.ctx.patchFile.lines.set('mcp-rot', { lineId: 'mcp-rot', raw: { id: 'mcp-rot',
      config: { serverName: 'rot', command: 'node', env: { REMOTE: key } } } });
  }
  set(source, globalKey);
  set(target, 'existing-target-value');
  const plain = await source.engine.push({ sections: ['mcp'] });
  assert.equal(plain.ok, true);
  const payload = await transport.download(plain.snapshotId);
  assert.ok(!JSON.stringify(payload).includes(globalKey));
  assert.equal(payload.credentials, undefined);
  const retained = await target.engine.preview({ snapshotId: plain.snapshotId });
  assert.ok(retained.plan);
  t.after(() => fs.rm(retained.zipPath, { force: true }));
  assert.equal(retained.plan.items.find(i => i.id === 'mcp:rot')?.kind, 'Skip');
  const password = 'temporary test password';
  const rotated = await source.engine.push({ sections: ['mcp'], encrypt: true, includeSecrets: true, password });
  assert.equal(rotated.ok, true);
  const incoming = await target.engine.preview({ snapshotId: rotated.snapshotId, password, strategy: 'replace' });
  assert.ok(incoming.plan);
  t.after(() => fs.rm(incoming.zipPath, { force: true }));
  assert.notEqual(incoming.plan.items.find(i => i.id === 'mcp:rot')?.kind, 'Skip');
  const applied = await target.engine.applyItems(incoming.zipPath, incoming.plan, { credentials: incoming.credentials, ancestorPassword: password });
  assert.equal(applied.ok, true, JSON.stringify(applied.failed));
  const row = target.ctx.patchFile.lines.get('mcp-rot')?.raw as { config: { env: Record<string,string> } };
  assert.equal(row.config.env.REMOTE, globalKey);

  set(target, 'second-target-value');
  const differences = await target.engine.merge({ snapshotId: rotated.snapshotId, password });
  assert.notEqual(differences.sections.find(s => s.id === 'mcp')?.decision, 'skip', 'secret-only differences are visible in merge');
  const local = await target.engine.applyMergeResolutions([{ id: 'mcp', action: 'keepLocal' }], { snapshotId: rotated.snapshotId, password });
  assert.equal(local.ok, true);
  const currentValue = () => (target.ctx.patchFile.lines.get('mcp-rot')!.raw as typeof row).config.env.REMOTE;
  assert.equal(currentValue(), 'second-target-value');
  const remote = await target.engine.applyMergeResolutions([{ id: 'mcp', action: 'useRemote' }], { snapshotId: rotated.snapshotId, password });
  assert.equal(remote.ok, true, JSON.stringify(remote.warnings));
  assert.equal(currentValue(), globalKey);
});

test('workspace selection, path mapping, symlinks and local credentials', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dcm-project-selection-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const transport = new FakeTransport();
  const source = await machine(root, 'source', transport);
  const target = await machine(root, 'target', transport);
  const project = path.join(root, 'first');
  const second = path.join(root, 'second');
  const mapped = path.join(root, 'mapped');
  for (const dir of [project, second, mapped]) await fs.mkdir(path.join(dir, '.dsh'), { recursive: true });
  const skill = '.agents/skills/helper';
  await fs.mkdir(path.join(project, skill), { recursive: true });
  await fs.writeFile(path.join(project, skill, 'SKILL.md'), '# helper');
  await fs.symlink(source.home, path.join(project, skill, 'external'));
  await fs.writeFile(path.join(project, skill, '.env'), 'outside the export selection');
  await fs.symlink(path.join(project, '.dsh', 'mcp.json'), path.join(second, mcpPath));
  const mcp = (key: string, command: string) => JSON.stringify({ mcpServers: { cli: { command, env: { NAME: key } } } });
  await fs.writeFile(path.join(project, mcpPath), mcp(globalKey, 'node'));
  await fs.writeFile(path.join(mapped, mcpPath), mcp('local-only', 'python'));
  await source.ctx.workspace.writeRecord({ id: 'one', path: project, sessionIds: [] });
  await source.ctx.workspace.writeRecord({ id: 'two', path: second, sessionIds: [] });
  await target.ctx.workspace.writeRecord({ id: 'local-id', path: mapped, sessionIds: [] });
  const adapter = createAdapters({ namespaces: [] }).find(a => a.id === 'workspaces')!;
  const selection = await adapter.export(source.ctx, { includeSecrets: false, includeItems: { workspaces: ['workspace:one'] } });
  const contents = JSON.stringify(selection.data);
  assert.deepEqual((selection.data as { workspaces: { id: string }[] }).workspaces.map(w => w.id), ['one']);
  assert.ok(!contents.includes(globalKey) && !contents.includes('.env') && !contents.includes('external'));
  assert.equal(validProjectPath('.agents/skills/helper/../../outside'), false);
  const pushed = await source.engine.push({ sections: ['workspaces'] });
  assert.equal(pushed.ok, true);
  const preview = await target.engine.preview({ snapshotId: pushed.snapshotId, strategy: 'replace',
    pathMappings: [{ oldPrefix: project, newPrefix: mapped, appliesTo: ['workspaces'] },
      { oldPrefix: second, newPrefix: path.join(root, 'other-target'), appliesTo: ['workspaces'] }] });
  assert.ok(preview.plan);
  t.after(() => fs.rm(preview.zipPath, { force: true }));
  assert.equal(preview.plan.items.filter(i => i.id.includes('workspace-file:two:')).length, 0);
  const applied = await target.engine.applyItems(preview.zipPath, preview.plan, { remoteSnapshotId: pushed.snapshotId });
  assert.equal(applied.ok, true, JSON.stringify(applied.failed));
  const actual = JSON.parse(await fs.readFile(path.join(mapped, mcpPath), 'utf8'));
  assert.deepEqual(actual.mcpServers.cli, { command: 'node', env: { NAME: 'local-only' } });
  assert.equal(await fs.readFile(path.join(mapped, skill, 'SKILL.md'), 'utf8'), '# helper');
  assert.equal(await fs.readFile(path.join(project, mcpPath), 'utf8'), mcp(globalKey, 'node'));
});

test('inactive installed title plugins transfer their explicit profile settings without changing activation', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dcm-title-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const transport = new FakeTransport();
  const source = await machine(root, 'source', transport);
  const target = await machine(root, 'target', transport);
  const file = 'profiles/web/cordis.patch.yml';
  for (const device of [source, target]) {
    device.ctx.settings.registered.delete(ns);
    device.ctx.patchFile.chain = { failures: [], sources: [{ file: 'bundles:dsh-session-title-pattern/cordis.patch.yml',
      doc: [{ insert: [{ id: ns, name: 'dsh-session-title-pattern' }] }] }] };
    device.ctx.patchFile.bucket(file).set(ns, { lineId: ns, raw: { id: ns, disabled: true,
      ...(device === source ? { config: custom } : {}) } });
  }
  const pushed = await source.engine.push({ sections: ['settings'] });
  assert.equal(pushed.ok, true);
  const preview = await target.engine.preview({ snapshotId: pushed.snapshotId });
  assert.ok(preview.plan);
  t.after(() => fs.rm(preview.zipPath, { force: true }));
  assert.equal(preview.plan.items.find(i => i.id === 'settings:' + ns)?.kind, 'Create');
  const report = await target.engine.applyItems(preview.zipPath, preview.plan, { remoteSnapshotId: pushed.snapshotId });
  assert.equal(report.ok, true, JSON.stringify(report.failed));
  assert.deepEqual(target.ctx.patchFile.bucket(file).get(ns)?.raw, { id: ns, disabled: true, config: custom });
});
