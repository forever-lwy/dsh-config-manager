import { profilePatchRel } from './patch-layers.ts';

export interface PluginSettingsStore {
  ref: string;
  versioned?: boolean;
  fields?: readonly string[];
  privateAccount?: boolean;
}

// Keys are stable across machines. Paths come exclusively from this registry and the target profile.
export const pluginSettingsStores = new Map<string, PluginSettingsStore>(Object.entries({
  'context-recall': { ref: '@$/storages/context-recall-settings.json', versioned: true },
  'instabox': { ref: '@$/storages/instabox/settings.json', versioned: true },
  'armory/marketplaces': { ref: '@$/armory/marketplaces.json' },
  'armory/suites': { ref: '@$/armory/suites.json' },
  'armory/skill-favorites': { ref: '@$/armory/skill-favorites.json' },
  'sessions-manager/stars': { ref: '@$/sessions-manager/star.json' },
  'sessions-manager/tags': { ref: '@$/sessions-manager/tags.json' },
  'sessions-manager/saved-filters': { ref: '@$/sessions-manager/saved-filters.json' },
  'sessions-manager/auto-archive': { ref: '@$/sessions-manager/auto-archive.json', fields:['settings'] },
  'sessions-manager/trash-settings': { ref: '@$/sessions-manager-trash/index.json', fields: ['settings'] },
  'dshmarket/presets': { ref: '@profile/.dsh-market/presets.json', fields: ['presets'] },
  'dshmarket/preferences': { ref: '@profile/.dsh-market/state.json', fields: ['disabled','groups','groupOrder','notes',
    'channel','region','regionAuto','favorites','blocked','updateExempt','backgroundUpdateChecks',
    'backgroundUpdateIntervalHours','githubProxy','userCatalogs','sidebarEntry','settingsSection','pluginsTab','buildEnv'] },
  'dshmarket/telemetry': { ref: '@$/dsh-market/telemetry.json', fields: ['enabled'] },
  'dshmarket/webdav': { ref: '@$/dsh-market/webdav.json', privateAccount: true },
  'mnemon/git': { ref: '.mnemon/state/sync-git.json', privateAccount: true },
}));

export function pluginSettingRef(store: PluginSettingsStore, profile?: string): string {
  if (!store.ref.startsWith('@profile/')) return store.ref;
  if (profile && (/[\\/]/.test(profile) || profile === '.' || profile === '..')) throw new Error('Invalid DSH profile');
  return '@$/' + profilePatchRel(profile).replace(/[^/]+$/, '') + store.ref.slice('@profile/'.length);
}

export function watchedPluginSettings(profile: string): string[] {
  return [...pluginSettingsStores.values()].filter(store => !store.privateAccount)
    .map(store => pluginSettingRef(store, profile)).filter(ref => ref.startsWith('@$/')).map(ref => ref.slice(3));
}
