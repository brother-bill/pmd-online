import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';

/**
 * The app's source tree, read once per worker: one index for every spec
 * that sweeps `src/` for a pattern (a raw call, a key, an import).
 *
 * Forty-odd specs each carried their own recursive `readdirSync` walk over
 * `src/` (about 4,000 files under `src/app`), and most then read every file
 * they found. Under `isolate: false` one worker runs many of those files,
 * and each walked and read the whole tree again. Here a directory is listed
 * once and a file is read once, the first time a spec asks for it.
 *
 * - `appSourceFiles(root, query)` lists the files under `root` (a path
 *   relative to the app root, or absolute, inside `src/`), depth first in
 *   `readdirSync`'s own order, which is the order the hand-written walks
 *   produced. `extensions` keeps the files whose name ends in one of them;
 *   `.spec.ts` files are left out unless `specs: true`. The array is
 *   frozen, so no spec's sort or push can reach the next spec's listing:
 *   copy it (`[...files]`) to reorder it.
 * - `appSourceText(file)` is a file's text, read on first use and cached.
 *   Strings cannot be edited in place, so the cache cannot leak an edit.
 *
 * No reset in `worker-state.setup.ts`, on purpose. What this holds is the
 * text of a source tree that does not change while a test run is going,
 * so a worker's later spec files read exactly what a fresh walk would have
 * read. A spec that writes a file under `src/` and wants it seen again is
 * the one thing it cannot serve: read such a file with `readFileSync`.
 *
 * Only `src/` is indexed. A spec that sweeps `public/`, `e2e/` or the whole
 * app (`private-infra.spec.ts`) keeps its own walk: those trees are not the
 * app source, and a root outside `src/` throws here.
 */

/** The app's root folder (`apps/pmd-online`), from either runner's cwd. */
export const APP_ROOT: string = (() => {
    const found = ['.', 'apps/pmd-online']
        .map(base => join(process.cwd(), base))
        .find(base => existsSync(join(base, 'src', 'app')));
    if (!found) throw new Error(`app-sources: no src/app under ${process.cwd()}`);
    return found;
})();

const SRC = join(APP_ROOT, 'src');

export interface AppSourceQuery {
    /** Keep only files whose name ends in one of these (`['.ts', '.html']`). Every file when absent. */
    readonly extensions?: readonly string[];
    /** Keep `.spec.ts` files too. Off by default. */
    readonly specs?: boolean;
}

interface Listing {
    readonly files: readonly string[];
    readonly dirs: ReadonlySet<string>;
    /** Every entry, files and folders, in `readdirSync` order. */
    readonly order: readonly string[];
}

const listings = new Map<string, Listing>();
const walks = new Map<string, readonly string[]>();
const queries = new Map<string, readonly string[]>();
const texts = new Map<string, string>();

function listing(dir: string): Listing {
    let found = listings.get(dir);
    if (!found) {
        const files: string[] = [];
        const dirs = new Set<string>();
        const order: string[] = [];
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) {
                dirs.add(path);
                order.push(path);
            } else if (entry.isFile()) {
                files.push(path);
                order.push(path);
            }
        }
        found = { files, dirs, order };
        listings.set(dir, found);
    }
    return found;
}

/** Every file under `dir`, depth first, each folder in `readdirSync` order. */
function walk(dir: string): readonly string[] {
    let found = walks.get(dir);
    if (!found) {
        const out: string[] = [];
        const visit = (at: string): void => {
            const { dirs, order } = listing(at);
            for (const path of order) {
                if (dirs.has(path)) visit(path);
                else out.push(path);
            }
        };
        visit(dir);
        found = Object.freeze(out);
        walks.set(dir, found);
    }
    return found;
}

function resolveRoot(root: string): string {
    const abs = isAbsolute(root) ? join(root) : join(APP_ROOT, root);
    const under = relative(SRC, abs);
    if (under.startsWith('..') || isAbsolute(under)) {
        throw new Error(`app-sources indexes src/ only, not ${root}: read that tree in the spec`);
    }
    return abs.length > 1 && abs.endsWith(sep) ? abs.slice(0, -1) : abs;
}

/**
 * The files under `root` (default `src/app`), absolute paths, depth first.
 * Frozen: copy before sorting or adding.
 */
export function appSourceFiles(root = 'src/app', query: AppSourceQuery = {}): readonly string[] {
    const dir = resolveRoot(root);
    const extensions = query.extensions ?? [];
    const specs = query.specs ?? false;
    const key = `${dir}\0${extensions.join('|')}\0${specs}`;
    let found = queries.get(key);
    if (!found) {
        found = Object.freeze(
            walk(dir).filter(
                file =>
                    (extensions.length === 0 || extensions.some(ext => file.endsWith(ext))) &&
                    (specs || !file.endsWith('.spec.ts')),
            ),
        );
        queries.set(key, found);
    }
    return found;
}

/** A file's text (absolute, or relative to the app root, inside `src/`), read once per worker. */
export function appSourceText(file: string): string {
    const abs = resolveRoot(file);
    let text = texts.get(abs);
    if (text === undefined) {
        text = readFileSync(abs, 'utf8');
        texts.set(abs, text);
    }
    return text;
}

/** Whether `file`'s text has been read in this worker yet: for the index's own spec. */
export function appSourceCached(file: string): boolean {
    return texts.has(resolveRoot(file));
}
