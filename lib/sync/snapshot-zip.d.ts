import type { SectionId } from '../schema/types.ts';
import type { SyncSnapshot } from './transport.ts';
import { type WorkspaceRootPair } from './workspace-paths.ts';
import type { HostContext } from '../core/types.ts';
export declare function localizeSyncSnapshot(snapshot: SyncSnapshot, roots: readonly WorkspaceRootPair[] | undefined, ctx: HostContext): Promise<SyncSnapshot>;
export declare function buildSnapshotZip(input: {
    snapshot: SyncSnapshot;
    portableIds: ReadonlySet<SectionId>;
    exporterVersion: string;
    zipDir?: string;
    keepCredentials?: boolean;
    stillEncryptedMessage: string;
}): Promise<string>;
