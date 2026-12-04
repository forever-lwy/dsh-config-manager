import { BundleCredentials } from '../security/credentials-yaml.ts';
import type { SectionData, SectionId } from '../schema/types.ts';
import type { MergeSectionResult } from './merge.ts';
/** Attached refs follow the chosen plugin settings. Unbound refs have their own explicit merge decision. */
export declare function addRefConflicts(sections: MergeSectionResult[], remote: Partial<Record<SectionId, SectionData>>, local: Partial<Record<SectionId, SectionData>>, creds: Map<string, string>, localRefs?: Map<string, string>): void;
export declare function markMcpCredentialConflicts(sections: MergeSectionResult[], remote: Map<string, string> | undefined, local: ReadonlyMap<string, string>): void;
/** Apply private values only to selected remote sections or servers actually taken from the remote. */
export declare function credentialsForMerge(apply: readonly MergeSectionResult[], remote: Partial<Record<SectionId, SectionData>>, credentials: Map<string, string> | undefined): BundleCredentials | undefined;
