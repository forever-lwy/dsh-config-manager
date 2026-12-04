import type { SectionId } from '../schema/types.ts';
import type { SyncSnapshot } from './transport.ts';
export declare function buildSnapshotZip(input: {
    snapshot: SyncSnapshot;
    portableIds: ReadonlySet<SectionId>;
    exporterVersion: string;
    zipDir?: string;
    keepCredentials?: boolean;
    stillEncryptedMessage: string;
}): Promise<string>;
