import type { HostContext, PlanItem } from '../core/types.ts';
import type { WorkspacesSection } from '../schema/types.ts';
import { type WorkspaceRootPair } from './workspace-paths.ts';
import type { MergeSectionResult } from './merge.ts';
export declare function emptyProjectApply(rows: readonly MergeSectionResult[]): boolean;
/** Only a file present in our own common ancestor and absent from the accepted result can be removed. */
export declare function projectRemovals(ctx: HostContext, roots: readonly WorkspaceRootPair[], previous: WorkspacesSection | undefined, accepted: WorkspacesSection | undefined): Promise<PlanItem[]>;
