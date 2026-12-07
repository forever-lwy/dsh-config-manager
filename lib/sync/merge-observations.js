import { hashSection } from './sync-state.js';
export function matchingSections(inputs) {
    if (!inputs)
        return {};
    return Object.fromEntries(Object.entries(inputs.local).filter(([key, data]) => {
        const other = inputs.remote[key];
        return other !== undefined && hashSection(data) === hashSection(other);
    }));
}
/** A successful apply may retain a device-local representation of the same remote configuration. */
export function reconcileObservations(rows, state, local, remote) {
    for (const row of rows) {
        const left = local[row.id], right = remote[row.id], base = state.sections[row.id];
        if (!base?.acceptedRemoteHash || !left || !right || base.needsPush
            || state.unlandedSections?.includes(row.id) || state.pendingMerge?.sections.includes(row.id))
            continue;
        const localUnchanged = hashSection(left) === base.hash;
        const remoteUnchanged = hashSection(right) === base.acceptedRemoteHash;
        if (remoteUnchanged && localUnchanged) {
            row.decision = 'skip';
            row.conflicts = [];
            delete row.merged;
        }
        else if (row.decision === 'conflict' && (localUnchanged || remoteUnchanged)
            && row.conflicts.every(c => c.kind === 'key' && c.reason !== 'format' && c.reason !== 'section')) {
            row.decision = remoteUnchanged ? 'keepLocal' : 'useRemote';
            row.merged = remoteUnchanged ? left : right;
            row.conflicts = [];
        }
    }
}
//# sourceMappingURL=merge-observations.js.map