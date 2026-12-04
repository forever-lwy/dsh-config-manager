import { BundleCredentials } from '../security/credentials-yaml.ts';
import type { SectionData, SectionId } from '../schema/types.ts';
import type { MergeSectionResult } from './merge.ts';
export declare function markMcpCredentialConflicts(sections: MergeSectionResult[], remote: Map<string, string> | undefined, local: ReadonlyMap<string, string>): void;
/** Apply private values only to selected remote sections or servers actually taken from the remote. */
export declare function credentialsForMerge(apply: readonly MergeSectionResult[], remote: Partial<Record<SectionId, SectionData>>, credentials: Map<string, string> | undefined): BundleCredentials | undefined;
