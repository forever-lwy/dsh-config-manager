import { type WorkspaceRootPair } from './workspace-paths.ts';
import type { SectionData, SectionId } from '../schema/types.ts';
/** Used on outbound payloads, local observations and both generations of inbound snapshots. */
export declare function portableConfig(id: SectionId, data: SectionData, roots?: readonly WorkspaceRootPair[]): SectionData;
