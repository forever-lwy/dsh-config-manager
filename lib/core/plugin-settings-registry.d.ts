export interface PluginSettingsStore {
    ref: string;
    versioned?: boolean;
    fields?: readonly string[];
    privateAccount?: boolean;
}
export declare const pluginSettingsStores: Map<string, PluginSettingsStore>;
export declare function pluginSettingRef(store: PluginSettingsStore, profile?: string): string;
export declare function watchedPluginSettings(profile: string): string[];
