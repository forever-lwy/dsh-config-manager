import type { WorkspaceRecord, WorkspacesSection } from '../schema/types.ts';
import type { SyncTransportType } from './sync-config.ts';
export interface WorkspaceRootPair {
    shared: string;
    local: string;
}
export declare function workspacePathKey(input: string): string;
export declare function parseWorkspaceRoots(raw: unknown): WorkspaceRootPair[];
export declare function readWorkspaceRoots(dir: string, channel: SyncTransportType): WorkspaceRootPair[];
export declare function writeWorkspaceRoots(dir: string, channel: SyncTransportType, roots: WorkspaceRootPair[]): Promise<void>;
export declare function mappedWorkspacePath(input: string, roots: readonly WorkspaceRootPair[], to: 'shared' | 'local'): string;
/** Only absolute, explicitly mapped process paths travel between operating systems. */
export declare function mapMcpPaths<T extends object>(server: T, roots: readonly WorkspaceRootPair[], to: 'shared' | 'local'): T;
/** Project-only snapshots never depend on registry UUIDs, session lists, timestamps or display order. */
export declare function portableProjects(data: WorkspacesSection, roots: readonly WorkspaceRootPair[], privateValues?: Map<string, string>): WorkspacesSection;
export declare function localProjects(data: WorkspacesSection, roots: readonly WorkspaceRootPair[], registry: WorkspaceRecord[]): WorkspacesSection;
