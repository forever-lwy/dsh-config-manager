import type { WorkspaceProjectFile, WorkspaceRecord } from '../schema/types.ts';
import type { ExportOptions, HostContext, PlanItem, WorkspaceFacade } from './types.ts';
export declare const PROJECT_FILES_LIMIT: number;
export declare function validProjectPath(rel: string): boolean;
export declare function validProjectFile(file: unknown): file is WorkspaceProjectFile;
type LocalFile = {
    bytes: Buffer;
    mode: number;
};
/** File I/O is limited to the Armory paths beneath an actual DSH workspace. */
export declare class WorkspaceProjectFiles {
    private readonly registry;
    constructor(registry: WorkspaceFacade);
    private registered;
    private location;
    read(root: string, rel: string): Promise<LocalFile | null>;
    write(root: string, rel: string, bytes: Uint8Array | null, mode?: number): Promise<void>;
    collect(rec: WorkspaceRecord, opts: ExportOptions, budget: {
        remaining: number;
        files: number;
    }): Promise<WorkspaceProjectFile[]>;
}
export declare function projectFileId(id: string, rel: string): string;
export declare function desiredProjectFile(rec: WorkspaceRecord, file: WorkspaceProjectFile, local: LocalFile | null, credentials?: Map<string, string>, projectOnly?: boolean): {
    bytes: Buffer<ArrayBuffer>;
    mode: number;
};
export declare function projectFileMatches(file: WorkspaceProjectFile, current: LocalFile, desired: LocalFile): boolean;
export declare function projectRemovalFingerprint(file: LocalFile): string;
export declare function planProjectFiles(ctx: HostContext, records: WorkspaceRecord[], credentials?: Map<string, string>, registeredOnly?: boolean): Promise<PlanItem[]>;
export {};
