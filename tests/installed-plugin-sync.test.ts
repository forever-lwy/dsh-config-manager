import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAdapters } from '../src/adapters/index.ts';
import { makeContext, makeImportContext, MemSnapshotStore } from '../src/adapters/test-helpers.ts';
import { SettingsAdapter } from '../src/adapters/settings.ts';
import { Importer } from '../src/core/importer.ts';
import { Exporter } from '../src/core/exporter.ts';
import { createEncryptionProvider } from '../src/security/encryption.ts';
import { createSecretScanner } from '../src/security/secret-scanner.ts';
import { BundleCredentials } from '../src/security/credentials-yaml.ts';
import { tryDecryptCredentials } from '../src/routes/route-support.ts';
import { parseZip } from '../src/utils/zip.ts';
import type { SettingsFacade } from '../src/core/types.ts';
import { SyncEngine } from '../src/sync/sync-engine.ts';
import { decryptSectionsPayload } from '../src/sync/snapshot-crypto.ts';
import { isEncryptedSections } from '../src/sync/transport.ts';
import { FakeTransport } from './sync-merge/helpers.ts';
import type { SectionId } from '../src/schema/types.ts';

const recall = 'storages/context-recall-settings.json';
const instabox = 'storages/instabox/settings.json';
const market = 'profiles/web/.dsh-market/state.json';
const webdav = 'dsh-market/webdav.json';
const layer = 'profiles/web/cordis.patch.yml';
const sections: SectionId[] = ['settings','plugins'];
const ref = 'EXAMPLE_EMBEDDING';
const password = 'temporary-fixture-passphrase';
const opaque = 'opaque-fixture-embedding';
const encode = (o: unknown) => Buffer.from(JSON.stringify(o));
const decode = (bytes: Uint8Array) => JSON.parse(Buffer.from(bytes).toString());

async function machine(root: string, id: string, transport: FakeTransport) {
  const dir = path.join(root,id);
  await fs.mkdir(dir);
  const ctx = makeContext('linux',dir,'web');
  const adapters = createAdapters({namespaces:[]});
  const importer = new Importer({ctx,adapters,snapshotStore:new MemSnapshotStore()});
  const engine = new SyncEngine({ctx,adapters,importer,transport,sections,optInSections:sections,scanner:createSecretScanner(),
    stateDir:path.join(dir,'sync'),localSnapshotsDir:path.join(dir,'ancestors')});
  return {ctx,engine,adapters,importer};
}

test('a fresh DSH home restores independent plugin files, credential bindings and inline keys; rotations and plain imports stay scoped', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'dcm-plugin-settings-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const transport = new FakeTransport();
  const source = await machine(root,'a',transport), target = await machine(root,'b',transport);
  const embedding = {enabled:true,model:'test-model',apiKeyRef:ref};
  const box = {apiKeyRef:'EXAMPLE_BOX',modelToolsEnabled:false};
  await source.ctx.fs.writeFile(recall,encode({revision:42,config:{embedding,compression:{enabled:true},recall:{limit:7}}}));
  await source.ctx.fs.writeFile(instabox,encode({revision:9,config:box}));
  await source.ctx.fs.writeFile('storages/instabox/control-leases.json',encode({leases:['lease-must-stay-local']}));
  await source.ctx.fs.writeFile(webdav,encode({url:'https://dav.invalid',username:'tester',password:'opaque-webdav-fixture'}));
  await source.ctx.fs.writeFile(market,encode({groups:{tools:['test']},installTimes:{source:77},buildEnv:{CUSTOM:'custom-env-fixture'}}));
  await target.ctx.fs.writeFile(market,encode({installTimes:{target:15}}));
  await source.ctx.fs.writeFile('.credentials.yaml',encode({version:1,refs:{[ref]:'embedding-ref-fixture',EXAMPLE_BOX:'box-ref-fixture'}}));
  const row = (apiKey: string) => ({id:'mnemon',config:{embedding:{apiKey},routes:[{'a.b':{password:'opaque-dot-fixture'}}]}});
  source.ctx.patchFile.bucket(layer).set('mnemon',{lineId:'mnemon',raw:row(opaque)});
  const pushed = await source.engine.push({encrypt:true,includeSecrets:true,password});
  assert.ok(pushed.ok,JSON.stringify(pushed.warnings));
  const snapshot = await transport.download(pushed.snapshotId);
  assert.ok(isEncryptedSections(snapshot.sections));
  const publicData = JSON.stringify(await decryptSectionsPayload(snapshot.sections.encrypted,password));
  for (const secret of [opaque,'opaque-dot-fixture','embedding-ref-fixture','box-ref-fixture','opaque-webdav-fixture','custom-env-fixture','lease-must-stay-local']) {
    assert.equal(publicData.includes(secret),false,secret);
  }
  const preview = await target.engine.preview({snapshotId:pushed.snapshotId,password,strategy:'replace'});
  t.after(() => fs.rm(preview.zipPath,{force:true}));
  assert.ok(preview.plan);
  const applied = await target.engine.applyItems(preview.zipPath,preview.plan,{credentials:preview.credentials,
    remoteSnapshotId:pushed.snapshotId,ancestorPassword:password});
  assert.ok(applied.ok,JSON.stringify(applied));
  assert.deepEqual(decode(await target.ctx.fs.readFile(recall)),{revision:1,config:{embedding,compression:{enabled:true},recall:{limit:7}}});
  assert.deepEqual(decode(await target.ctx.fs.readFile(instabox)).config,box);
  assert.equal(target.ctx.credentials.values.get(ref),'embedding-ref-fixture');
  assert.equal(target.ctx.credentials.values.get('EXAMPLE_BOX'),'box-ref-fixture');
  assert.deepEqual(target.ctx.patchFile.bucket(layer).get('mnemon')?.raw,row(opaque));
  assert.equal(decode(await target.ctx.fs.readFile(webdav)).password,'opaque-webdav-fixture');
  assert.deepEqual(decode(await target.ctx.fs.readFile(market)),{groups:{tools:['test']},installTimes:{target:15},buildEnv:{CUSTOM:'custom-env-fixture'}});
  assert.equal(await target.ctx.fs.exists('storages/instabox/control-leases.json'),false);

  source.ctx.patchFile.bucket(layer).set('mnemon',{lineId:'mnemon',raw:row('rotated-inline-fixture')});
  await source.ctx.fs.writeFile('.credentials.yaml',encode({version:1,refs:{[ref]:'rotated-ref-fixture'}}));
  const rotated = await source.engine.push({password,includeSecrets:true,encrypt:true});
  const keep = await target.engine.applyMergeResolutions([{id:'plugins',action:'keepLocal'},{id:'settings',action:'keepLocal'}],
    {snapshotId:rotated.snapshotId,password});
  assert.equal(keep.ok,true);
  assert.equal(target.ctx.credentials.values.get(ref),'embedding-ref-fixture');
  assert.deepEqual(target.ctx.patchFile.bucket(layer).get('mnemon')?.raw,row(opaque));
  const take = await target.engine.applyMergeResolutions([{id:'plugins',action:'useRemote'},{id:'settings',action:'useRemote'}],
    {snapshotId:rotated.snapshotId,password});
  assert.ok(take.ok,JSON.stringify(take.warnings));
  assert.equal(target.ctx.credentials.values.get(ref),'rotated-ref-fixture');
  assert.deepEqual(target.ctx.patchFile.bucket(layer).get('mnemon')?.raw,row('rotated-inline-fixture'));

  const plain = await source.engine.push({sections});
  const snap = await transport.download(plain.snapshotId);
  assert.equal(snap.credentials,undefined);
  assert.ok(!JSON.stringify(snap.sections).includes('rotated-inline-fixture'));
  const other = await machine(root,'c',transport);
  other.ctx.patchFile.bucket(layer).set('mnemon',{lineId:'mnemon',raw:row('local-key-fixture')});
  assert.ok((await other.engine.pull({snapshotId:plain.snapshotId,strategy:'replace'})).ok);
  assert.deepEqual(other.ctx.patchFile.bucket(layer).get('mnemon')?.raw,row('local-key-fixture'));
  assert.equal(await other.ctx.fs.exists(webdav),false);
});

test('a password-protected ZIP round trip carries schema-declared secrets without exposing values in the plan', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'dcm-plugin-zip-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const transport = new FakeTransport();
  const source = await machine(root,'a',transport), target = await machine(root,'b',transport);
  const ns = 'plugin-example', hidden = 'opaque-schema-test-value';
  const setup = (m: typeof source, config: Record<string,string>) => {
    m.ctx.settings.ns.set(ns,{revision:0,value:config,secrets:[]});
    const original = m.ctx.settings.describe.bind(m.ctx.settings);
    m.ctx.settings.describe = async (id: string, opts?: {redactSecrets?: boolean}) => {
      const desc = await original(id);
      const value = desc.value as Record<string,string>;
      if (id !== ns) return desc;
      const visible = Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'opaqueField'));
      return {...desc,value:opts?.redactSecrets === false ? value : visible,secrets:[{path:['opaqueField'],set:Object.hasOwn(value,'opaqueField')}]};
    };
  };
  setup(source,{opaqueField:hidden,model:'demo'}); setup(target,{});
  const adapters = [new SettingsAdapter([ns])];
  const exportZip = (includeSecrets: boolean) => new Exporter({ctx:source.ctx,adapters,encryption:createEncryptionProvider(password)})
    .export({includeSecrets,only:['settings'],outPath:path.join(root,includeSecrets ? 'enc.zip':'redacted.zip')});
  await source.ctx.fs.writeFile(recall,encode({revision:4,config:{embedding:{apiKeyRef:ref}}}));
  await source.ctx.fs.writeFile('.credentials.yaml',encode({version:1,refs:{[ref]:'zip-test-ref',
    DSH_CONFIG_MANAGER_SYNC_ENCRYPT_PASSWORD_GIT:'source-device-password'},records:{browser:{kind:'grant',payload:'login-test-grant'}}}));
  const {zipPath} = await exportZip(true);
  const creds = await tryDecryptCredentials(zipPath,password);
  assert.ok(creds && !creds.has('DSH_CONFIG_MANAGER_SYNC_ENCRYPT_PASSWORD_GIT'));
  assert.equal(creds.get(ref),'zip-test-ref');
  const archive = parseZip(await fs.readFile(zipPath));
  assert.ok(!archive.readEntryText('config/settings.json').includes(hidden));
  const importer = new Importer({ctx:target.ctx,adapters,snapshotStore:new MemSnapshotStore()});
  const plan = await importer.createImportPlan(zipPath,{strategy:'replace',resolutions:{},pathMappings:[]},{decryptedCredentials:creds});
  assert.ok(!JSON.stringify(plan).includes(hidden));
  const applied = await importer.executeImportPlan(zipPath,plan,{confirm:true,decryptedCredentials:creds});
  assert.equal(applied.ok,true);
  const restored = await (target.ctx.settings as SettingsFacade).describe(ns,{redactSecrets:false});
  assert.equal((restored.value as Record<string,string>).opaqueField,hidden);
  assert.equal(decode(await target.ctx.fs.readFile(recall)).config.embedding.apiKeyRef,ref);
  const plain = await exportZip(false);
  assert.equal((await tryDecryptCredentials(plain.zipPath,password))?.size,0);
});

test('file selection, target profile, live save and unknown plugin file names', async () => {
  const source = makeContext('linux','/source','web'), target = makeContext('linux','/target','other');
  const adapter = new SettingsAdapter([]);
  await source.fs.writeFile(recall,encode({revision:6,config:{embedding:{apiKeyRef:ref}}}));
  await source.fs.writeFile(instabox,encode({revision:3,config:{apiKeyRef:ref}}));
  await source.fs.writeFile(market,encode({region:'cn',installTimes:{a:1}}));
  const selection = ['settings:plugin-file/context-recall','settings:plugin-file/dshmarket/preferences'];
  const {data} = await adapter.export(source,{includeSecrets:false,includeItems:{settings:selection}});
  assert.deepEqual(Object.keys(data.namespaces).sort(),selection.map(s=>s.slice(9)).sort());
  const ctx = makeImportContext(target,new Map([['settings',data]]));
  let saved = false;
  ctx.target.savePluginConfig = async (service,config,revision) => {
    assert.equal(service,'contextRecall'); assert.deepEqual(config,{embedding:{apiKeyRef:ref}}); assert.equal(revision,0);
    saved = true; return true;
  };
  for (const item of await adapter.analyzeImport(data,ctx)) assert.equal((await adapter.applyItem(item,ctx)).ok,true);
  assert.equal(saved,true);
  assert.deepEqual(decode(await target.fs.readFile('profiles/other/.dsh-market/state.json')),{region:'cn'});
  const bad = {version:1 as const,namespaces:{'plugin-file/../../outside':{value:{x:1},secrets:[],revision:0}}};
  assert.equal((await adapter.analyzeImport(bad,ctx))[0]?.kind,'MissingDependency');
});

test('a plugin using a built-in credential name can merge a key rotation on its own', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'dcm-plugin-ref-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const transport = new FakeTransport();
  const a = await machine(root,'a',transport), b = await machine(root,'b',transport);
  const name = 'EXAMPLE_BUILTIN_KEY';
  await a.ctx.fs.writeFile('.credentials.yaml',encode({version:1,refs:{[name]:'fresh-opaque-ref'}}));
  await b.ctx.fs.writeFile('.credentials.yaml',encode({version:1,refs:{[name]:'original-opaque-ref'}}));
  await b.ctx.credentials.set(name,'original-opaque-ref');
  const pushed = await a.engine.push({encrypt:true,includeSecrets:true,password});
  const options = {snapshotId:pushed.snapshotId,password};
  const view = await b.engine.previewMerge(options);
  assert.equal(view.sections.find(s=>s.id==='credentialsStatus')?.decision,'conflict');
  assert.ok(!JSON.stringify(view).includes('opaque-ref'));
  assert.ok((await b.engine.applyMergeResolutions([{id:'credentialsStatus',action:'keepLocal'}],options)).ok);
  assert.equal(b.ctx.credentials.values.get(name),'original-opaque-ref');
  assert.ok((await b.engine.applyMergeResolutions([{id:'credentialsStatus',action:'useRemote'}],options)).ok);
  assert.equal(b.ctx.credentials.values.get(name),'fresh-opaque-ref');
});

test('Armory, Sessions Manager, dshmarket and Mnemon restore portable records while retaining local activity and history',async () => {
  const a = makeContext('linux','/source','web').withOsHome(), b = makeContext('linux','/target','web').withOsHome();
  const ordinary: Record<string,unknown> = {
    'armory/marketplaces.json':{version:1,marketplaces:[{url:'https://example.invalid/plugins'}]},
    'armory/suites.json':{version:1,suites:[{name:'demo',skills:['format']}]},
    'armory/skill-favorites.json':{version:1,skillIds:['demo/format']},
    'sessions-manager/star.json':{schemaVersion:1,starredSessionIds:['demo']},
    'sessions-manager/tags.json':{schemaVersion:4,tags:['demo'],assignments:{}},
    'sessions-manager/saved-filters.json':{schemaVersion:1,filters:[{label:'work'}]},
    'profiles/web/.dsh-market/presets.json':{presets:[{name:'work'}]},
    '.mnemon/state/sync-git.json':{repoUrl:'https://example.invalid/repo',branch:'main',token:'test-git-credential'},
  };
  const mixed: [string,object,object][] = [
    ['sessions-manager-trash/index.json',{settings:{retentionDays:14}},{schemaVersion:1,items:['destination-trash']}],
    ['sessions-manager/auto-archive.json',{settings:{inactiveDays:60,skipStarred:true}},{lastRunAt:123}],
    ['dsh-market/telemetry.json',{enabled:false},{id:'destination-machine',lastDay:'2000-01-01'}],
  ];
  for (const [file,doc] of Object.entries(ordinary)) await a.fs.writeFile(file,encode(doc));
  for (const [file,prefs,device] of mixed) {
    await a.fs.writeFile(file,encode({...prefs,activity:'source-only-state'}));
    await b.fs.writeFile(file,encode(device));
  }
  const adapter = new SettingsAdapter([]);
  const credentials = new BundleCredentials();
  const {data} = await adapter.export(a,{includeSecrets:true,mcpSecrets:credentials.mcp});
  assert.ok(!JSON.stringify(data).includes('source-only-state'));
  assert.ok(!JSON.stringify(data).includes('test-git-credential'));
  const ctx = makeImportContext(b,new Map([['settings',data]]),{decryptedCredentials:credentials});
  for (const item of await adapter.analyzeImport(data,ctx)) assert.equal((await adapter.applyItem(item,ctx)).ok,true);
  for (const [file,doc] of Object.entries(ordinary)) assert.deepEqual(decode(await b.fs.readFile(file)),doc);
  for (const [file,prefs,device] of mixed) assert.deepEqual(decode(await b.fs.readFile(file)),{...device,...prefs});
  assert.ok((await adapter.analyzeImport(data,ctx)).every(item=>item.kind === 'Skip'));
});
