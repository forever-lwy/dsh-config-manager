import { desiredProjectFile, projectFileId, projectFileMatches, projectRemovalFingerprint, validProjectFile } from '../core/workspace-project-files.js';
import { localProjects } from './workspace-paths.js';
import { isDeepStrictEqual } from 'node:util';
export function emptyProjectApply(rows) {
    if (rows.length !== 1 || rows[0]?.id !== 'workspaces')
        return false;
    const data = rows[0].merged;
    return data?.projectConfigOnly === true && data.workspaces.every(r => !r.projectFiles?.length);
}
/** Only a file present in our own common ancestor and absent from the accepted result can be removed. */
export async function projectRemovals(ctx, roots, previous, accepted) {
    if (!previous?.projectConfigOnly || !accepted?.projectConfigOnly || !ctx.projectFiles)
        return [];
    const wanted = new Set(accepted.workspaces.flatMap(r => (r.projectFiles ?? []).map(f => projectFileId(r.id, f.path))));
    const known = new Set(accepted.workspaces.map(r => r.id));
    const registered = await ctx.workspace.listRecords();
    const items = [];
    for (const rec of localProjects(previous, roots, registered).workspaces) {
        if (!known.has(rec.id) || !registered.some(r => r.path === rec.path))
            continue;
        for (const file of rec.projectFiles ?? []) {
            const id = projectFileId(rec.id, file.path);
            if (wanted.has(id) || !validProjectFile(file))
                continue;
            const current = await ctx.projectFiles.read(rec.path, file.path);
            if (!current)
                continue;
            // Compare the public ancestor itself. A local-only MCP secret makes deletion unprovable.
            const same = file.mcp ? isDeepStrictEqual(JSON.parse(current.bytes.toString('utf8')), file.mcp)
                : projectFileMatches(file, current, desiredProjectFile(rec, file, null));
            items.push({ id, kind: same ? 'Update' : 'Error', adapter: 'workspaces', severity: same ? 'info' : 'error',
                description: rec.path + ' / ' + file.path, ...(same ? { target: { adapter: 'workspaces', workspacePath: rec.path,
                        ref: file.path, removeIfHash: projectRemovalFingerprint(current) } } : {}) });
        }
    }
    return items;
}
//# sourceMappingURL=project-removals.js.map