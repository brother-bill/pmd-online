/**
 * Where a workspace package is mounted, found by package resolution.
 *
 * The generators write into `@singularity/pmd-contracts`' source, and they
 * used to reach it as `../../../libs/pmd-contracts`: right only while the
 * lib sits at that path in this monorepo. Once the shared libs are mounted
 * from their own repositories (epic 74), the directory is wherever
 * `node_modules/@singularity/pmd-contracts` points, so that is what this asks.
 *
 * `require.resolve('<name>/package.json')` is the first try. Neither PMD lib
 * exports `./package.json` (every export is a `dist/` file pair, and the
 * superproject's library-resolution tests hold them to that), so the usual
 * answer is ERR_PACKAGE_PATH_NOT_EXPORTED. Then the lookup walks the same
 * `node_modules` directories Node would (`require.resolve.paths`) and takes
 * the first `<dir>/<name>/package.json` whose `name` is the one asked for.
 * Either way the answer is the real path, symlinks followed, as Node's own
 * resolution gives it.
 *
 * `{ source: true }` also requires a `src/` directory: a generator writing
 * into a published, dist-only copy would write somewhere nobody reads.
 */
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export interface PackageDirOptions {
    /** Refuse a package with no `src/` (a build-only install). */
    readonly source?: boolean;
}

function namedPackage(file: string, name: string): boolean {
    try {
        return (JSON.parse(readFileSync(file, 'utf8')) as { name?: unknown }).name === name;
    } catch {
        return false;
    }
}

/**
 * The directory of package `name` as resolved from the module at `fromUrl`
 * (pass `import.meta.url`). Throws, naming the package and where it looked,
 * when it is not installed there.
 */
export function packageDir(name: string, fromUrl: string | URL, options: PackageDirOptions = {}): string {
    const require = createRequire(fromUrl);
    let dir: string | undefined;
    try {
        dir = dirname(require.resolve(`${name}/package.json`));
    } catch (error) {
        const code = (error as { code?: unknown }).code;
        if (code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED' && code !== 'MODULE_NOT_FOUND') throw error;
        for (const base of require.resolve.paths(name) ?? []) {
            const file = join(base, name, 'package.json');
            if (existsSync(file) && namedPackage(file, name)) {
                dir = realpathSync(dirname(file));
                break;
            }
        }
    }
    if (!dir) {
        throw new Error(
            `${name} is not installed where ${String(fromUrl)} can resolve it. ` +
                'Run `pnpm install` from the workspace root (or check out the submodule it is mounted from).',
        );
    }
    if (options.source) {
        const src = join(dir, 'src');
        if (!existsSync(src) || !statSync(src).isDirectory()) {
            throw new Error(`${name} resolves to ${dir}, which has no src/ to generate into (a build-only install?).`);
        }
    }
    return dir;
}
