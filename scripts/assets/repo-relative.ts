/**
 * The CDN's provenance stamp (`meta/versions.lock.json`) records the asset
 * pipeline's checkout as an absolute path on the operator's machine, which
 * names a user's home folder. public/ ships with the live site, so the copy
 * kept there records paths relative to that checkout: `root` becomes "." and
 * any path under it loses the prefix. Every other field (remotes, commits,
 * dirty flags) is kept exactly as fetched.
 *
 * Any OTHER absolute path is an error rather than a silent pass, so a new
 * field in the stamp cannot carry one into public/ unnoticed.
 */

/** A filesystem path no reader of a public file should see: POSIX, `~`, or a drive letter. */
export const ABSOLUTE_PATH = /^(?:\/(?!\/)|~\/|[A-Za-z]:[\\/])/;

export function repoRelativeStamp<T>(stamp: T): T {
    const root = (stamp as { root?: unknown }).root;
    const prefix = typeof root === 'string' ? root.replace(/[\\/]+$/, '') : null;
    const relative = (value: unknown, at: string): unknown => {
        if (typeof value === 'string') {
            if (prefix !== null && value.replace(/[\\/]+$/, '') === prefix) return '.';
            if (prefix !== null && (value.startsWith(`${prefix}/`) || value.startsWith(`${prefix}\\`))) {
                return value.slice(prefix.length + 1);
            }
            if (ABSOLUTE_PATH.test(value)) throw new Error(`Absolute path outside the stamp root at ${at}: ${value}`);
            return value;
        }
        if (Array.isArray(value)) return value.map((item, index) => relative(item, `${at}[${index}]`));
        if (value && typeof value === 'object') {
            return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, relative(item, `${at}.${key}`)]));
        }
        return value;
    };
    return relative(stamp, '$') as T;
}
