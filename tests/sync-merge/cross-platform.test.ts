import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDevice, createSharedDevices, makeRoot } from './helpers.ts';
import { SettingsAdapter } from '../../src/adapters/settings.ts';
import { WorkspaceProjectFiles } from '../../src/core/workspace-project-files.ts';
import { portableConfig } from '../../src/sync/portable-config.ts';
import { localProjects, portableProjects, parseWorkspaceRoots, readWorkspaceRoots, writeWorkspaceRoots } from '../../src/sync/workspace-paths.ts';
import { merge } from '../../src/sync/merge.ts';
import { loadSyncState, saveSyncState } from '../../src/sync/sync-state.ts';
import { buildWatchTargets } from '../../src/sync/watch-scope.ts';
import { effectiveNamespaceValue } from '../../src/core/namespace-overrides.ts';
import type { WorkspacesSection, SettingsSection, PluginsSection } from '../../src/schema/types.ts';
import { reuseConnectorFields, exportConnectorRecord, refillFieldsOf } from '../../src/core/mcp-connector-store.ts';

test('desktop/web settings, plugin descriptors and MCP compare the configuration that can travel', () => {
  const general = (base: string, revision: number, color: string): SettingsSection => ({ version: 1, namespaces: {
    general: { value: { font: base, color }, base: { font: base, color: 'system' }, revision, secrets: [] },
  } });
  const win = portableConfig('ui', general('Windows',14,'blue')) as SettingsSection;
  const linux = portableConfig('ui', general('Linux',3,'blue')) as SettingsSection;
  assert.deepEqual(win,linux);
  assert.deepEqual(effectiveNamespaceValue({font:'Linux',color:'system'},win.namespaces.general!.value), {font:'Linux',color:'blue'});
  const next = portableConfig('ui',general('Linux',4,'red'));
  assert.equal(merge({ui:win},{ui:next},{ui:linux}).sections[0]?.decision,'useRemote');
  assert.equal(merge({ui:portableConfig('ui',general('Windows',15,'green'))},{ui:next},{ui:linux}).sections[0]?.decision,'conflict');
  const plugins = (profile: string, pnpmWorkspace: string): PluginsSection => ({version:1,plugins:[],pnpmWorkspace,
    patch:[{file:`profiles/${profile}/cordis.patch.yml`,lineId:'helper',raw:{id:'helper',config:{active:true}}}]});
  assert.deepEqual(portableConfig('plugins',plugins('desktop','storeDir: D:/cache\r\nnodeLinker: hoisted\r\nallowBuilds: {}\r\n')),
    portableConfig('plugins',plugins('web','allowBuilds: {}\n# local comment\nnodeLinker: hoisted\n')));
  const server = (profile: string) => ({version:1 as const,servers:[{serverName:'mineru',type:'stdio' as const,command:'uvx',
    args:['mineru-open-mcp'],env:{MINERU_API_TOKEN:''},sourceLineId:'mcp-mineru',sourceFile:`profiles/${profile}/cordis.patch.yml`,
    ...(profile==='desktop' ? {options:{disabled:false}} : {})}]});
  assert.deepEqual(portableConfig('mcp',server('desktop')),portableConfig('mcp',server('web')));
});

test('multisearch credential references survive settings sync with and without inherited defaults', async t => {
  const defaults = { sources: { exa: { apiKey: 'EXA_API_KEY' }, openai: { apiKey: 'OPENAI_API_KEY' } } };
  const openai = { apiKey: 'AXONHUB_OPENAI_API_KEY' };
  const value = { sources: { ...defaults.sources, openai } };
  const stale = { sources: { exa: { apiKey: '' }, openai: { apiKey: '' } } };
  for (const base of [undefined, defaults]) {
    const root = await makeRoot('multisearch');
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const { transport, devices } = await createSharedDevices(root, ['desktop', 'web'], {
      sections: ['settings'], adapters: () => [new SettingsAdapter(['multisearch'])],
    });
    const source = devices.desktop!, target = devices.web!;
    source.ctx.settings.ns.set('multisearch', { value, base, revision: 1, secrets: [] });
    target.ctx.settings.ns.set('multisearch', { value: stale, base, revision: 1, secrets: [] });

    const pushed = await source.engine.push();
    assert.ok(pushed.ok, JSON.stringify(pushed.warnings));
    const { sections } = await transport.download(pushed.snapshotId);
    const record = (sections as { settings: SettingsSection }).settings.namespaces.multisearch!;
    assert.deepEqual(record.value, base ? { sources: { openai } } : value);

    const applied = await target.engine.applyMergeResolutions([{ id: 'settings', action: 'useRemote' }]);
    assert.ok(applied.ok, JSON.stringify(applied.warnings));
    assert.deepEqual((await target.ctx.settings.describe('multisearch')).value, value);
    assert.equal(await target.engine.hasLocalChanges(), false);
  }
});

test('a mapped Windows/Linux workspace survives independent registry IDs and process restarts', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'dsh-paired-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const pairs = parseWorkspaceRoots([{shared:'D:\\workspace\\dsh',local:'/home/node'}]);
  await writeWorkspaceRoots(root,'s3',pairs);
  assert.deepEqual(readWorkspaceRoots(root,'s3'),pairs);
  assert.deepEqual(readWorkspaceRoots(root,'git'),[]);
  const section = (id: string, dir: string): WorkspacesSection => ({version:1,workspaces:[{id,path:dir,sessionIds:[id],
    updatedAt:id, projectFiles:[{path:'.dsh/mcp.json',mcp:{mcpServers:{}}}]}]});
  const win = portableProjects(section('desktop-uuid','D:\\workspace\\dsh\\工作'),[]);
  const cloud = section('cloud-uuid','/home/node/工作');
  assert.deepEqual(portableProjects(cloud,pairs),win);
  assert.deepEqual(portableProjects(portableProjects(cloud,[]),pairs),win);
  assert.deepEqual(portableProjects({version:1,workspaces:[...win.workspaces,...cloud.workspaces]},pairs),win);
  assert.equal(localProjects(win,pairs,cloud.workspaces).workspaces[0]!.path,'/home/node/工作');
});

test('project changes flow both ways through real import, including deletion, and a second pull is idle', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'dsh-project-sync-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const aRoot = path.join(root,'desktop'), bRoot = path.join(root,'web');
  const aDir = path.join(aRoot,'project'), bDir = path.join(bRoot,'project');
  const skill = '.agents/skills/example/SKILL.md';
  const clock = (() => { let time = Date.UTC(2026,0,1); return () => new Date(time++); })();
  const scope = { sections: ['workspaces'] as ['workspaces'], optInSections: ['workspaces'] as const, clock };
  const a = await createDevice(root,'a',scope), b = await createDevice(root,'b',scope);
  for (const [device,dir,id] of [[a,aDir,'A'],[b,bDir,'B']] as const) {
    device.ctx.workspace.records.set(id,{id,path:dir,title:id,sessionIds:[id],updatedAt:id});
    Object.assign(device.ctx, {projectFiles: new WorkspaceProjectFiles(device.ctx.workspace)});
    await fs.mkdir(path.join(dir,'.dsh'),{recursive:true});
  }
  const left = () => a.makeEngine({workspaceRoots:[]});
  const right = () => b.makeEngine({transport:a.transport, workspaceRoots:[{shared:aRoot,local:bRoot}]});
  const apply = async (engine: ReturnType<typeof left>) => {
    const report = await engine.applyMergeResolutions([]);
    assert.deepEqual(report.pendingConflicts,[]);
    assert.equal(report.ok,true,JSON.stringify(report.warnings));
    assert.deepEqual(report.ineffective ?? [],[]);
  };
  const mcp = path.join(aDir,'.dsh/mcp.json');
  await fs.writeFile(mcp,JSON.stringify({mcpServers:{one:{command:'tool'}}}));
  await fs.mkdir(path.dirname(path.join(aDir,skill)),{recursive:true});
  await fs.writeFile(path.join(aDir,skill),'first');
  const first = await left().push();
  assert.equal(first.ok,true,JSON.stringify(first));
  const wire = a.transport.snapshots.get(first.snapshotId)?.sections as {workspaces?: WorkspacesSection};
  assert.equal(wire?.workspaces?.workspaces[0]?.projectFiles?.length,2, JSON.stringify({first,wire}));
  assert.equal((await right().merge()).sections[0]?.decision,'useRemote');
  await apply(right());
  assert.equal(await fs.readFile(path.join(bDir,skill),'utf8'),'first');
  assert.equal((await right().merge()).sections[0]?.decision,'skip');
  const state = await loadSyncState(b.stateDir);
  await saveSyncState(b.stateDir,{...state,unlandedSections:['workspaces'],
    pendingMerge:{remoteSnapshotId:first.snapshotId,sections:['workspaces'],since:clock().toISOString()}});
  await apply(right());
  const recovered = await loadSyncState(b.stateDir);
  assert.equal(recovered.pendingMerge,undefined);
  assert.equal(recovered.unlandedSections,undefined);
  await fs.writeFile(path.join(bDir,skill),'second');
  assert.equal((await right().push()).ok,true);
  await apply(left());
  assert.equal(await fs.readFile(path.join(aDir,skill),'utf8'),'second');
  await fs.unlink(path.join(aDir,skill));
  assert.equal((await left().push()).ok,true);
  await apply(right());
  await assert.rejects(fs.stat(path.join(bDir,skill)),{code:'ENOENT'});
  assert.equal((await right().merge()).sections[0]?.decision,'skip');
  assert.equal(await right().hasLocalChanges(),false);
  assert.deepEqual([...b.ctx.workspace.records.keys()],['B']);
});

test('workspace watches only include MCP, skill directories and their creation notifications', () => {
  const root = path.resolve('project');
  const watched = buildWatchTargets({homeDir:path.resolve('home'), workspaceDirs:[root]});
  const recursive = watched.filter(w => w.rootDir === root && w.recursive).map(w => w.relPath).sort();
  assert.deepEqual(recursive,['.agents/skills','.dsh/skills']);
  assert.ok(watched.some(w => w.rootDir === root && w.relPath === '.dsh/mcp.json'));
});

test('connector credentials already present locally survive a public edit, and cannot move to another endpoint', () => {
  const existing = { key:'a',connectorId:'plugin',kind:'manual' as const,name:'test',serverName:'one',
    transport:'streamable-http' as const,url:'https://one.example/mcp',headers:{Authorization:'sample-private'},enabled:true };
  const snapshot = {...exportConnectorRecord(existing),enabled:false};
  const resolved = reuseConnectorFields(snapshot,existing);
  assert.deepEqual(refillFieldsOf(resolved),[]);
  assert.equal(resolved.headers?.Authorization,existing.headers.Authorization);
  assert.ok(refillFieldsOf(reuseConnectorFields({...snapshot,url:'https://two.example/mcp'},existing)).length);
  assert.ok(refillFieldsOf(reuseConnectorFields(snapshot,{...existing,headers:{}})).length);
});
