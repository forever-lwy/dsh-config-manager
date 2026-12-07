import type { SectionData, SectionId } from '../schema/types.ts';
import type { MergeSectionResult } from './merge.ts';
import { type SyncState } from './sync-state.ts';
type Sections = Partial<Record<SectionId, SectionData>>;
export interface MergeObservations {
    local: Sections;
    remote: Sections;
    ancestor: Sections;
}
export declare function matchingSections(inputs: MergeObservations | null): Sections;
/** A successful apply may retain a device-local representation of the same remote configuration. */
export declare function reconcileObservations(rows: MergeSectionResult[], state: SyncState, local: Sections, remote: Sections): void;
export {};
