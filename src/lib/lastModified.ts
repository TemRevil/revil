import { execFileSync } from 'node:child_process';

/**
 * When a page's own source last changed, for the sitemap's <lastmod>: the committer
 * date of the newest commit that touched any of its files, as YYYY-MM-DD.
 *
 * Server-only (the build). The date is the page's code and copy, not a deploy time and
 * not "today": a sitemap that stamps every URL with each build teaches Google to ignore
 * the field. Content the owner edits in the dashboard reaches the page through the CI
 * snapshot, which is not committed, so a project page's date follows its template and
 * copy in the repo, not an edit made in Canary since.
 *
 * Returns undefined, and the sitemap leaves <lastmod> out, when git can't tell: no git,
 * no history for these paths, or a shallow clone (where the newest commit of every path
 * is the clone's one commit, i.e. a wrong date). CI checks out the whole history for this.
 */
export type Git = (args: string[]) => string;

const run: Git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

export function lastModified(paths: string[], git: Git = run): string | undefined {
    try {
        if (git(['rev-parse', '--is-shallow-repository']) !== 'false') return undefined;
        const day = git(['log', '-1', '--format=%cs', '--', ...paths]);
        return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined;
    } catch {
        return undefined;
    }
}

/** The newest of several dates (YYYY-MM-DD sorts as text); undefined when none is known. */
export const newest = (...days: (string | undefined)[]) => days.filter((d): d is string => !!d).sort().pop();
