/**
 * Does `THIRD_PARTY_NOTICES.md` name the npm packages the game depends on
 * and ships, and only those? (Owner, 2026-11-20: the notices and the
 * Credits screen named PostHog, which no pmd-online code uses.)
 *
 * The notices' "Libraries the game is built with" table names each package
 * in backticks in its first column (`` `phaser` ``, `` `@angular/*` `` for a
 * whole scope). Two checks read that list, with this module's functions:
 *
 * - `notice-packages.spec.ts`, in the unit suite, against what the app
 *   DECLARES: its `dependencies` and those of the `@singularity/*`
 *   workspace packages it reaches through theirs (Zod comes in that way,
 *   through pmd-contracts). A declared package the table does not name
 *   fails, and so does a named one nothing declares.
 * - `scripts/check-notice-packages.ts`, after the production `ng build`
 *   (package.json's `build`), against what the build SHIPS: every npm
 *   package in an output file of esbuild's `stats.json`. A shipped package
 *   at the first-party boundary (declared as above, or a peer of a workspace
 *   package, which is how posthog-js reached the bundle through ngx-utils)
 *   that the table does not name fails, and so does a named one that does
 *   not ship. A third-party package's own dependencies (tslib, dexie under
 *   RxDB) are that package's to credit: its licence file ships with it.
 *
 * The same table's Version column is written, not typed:
 * `withNoticeVersions` sets each row from the installed packages (what the
 * lockfile pins), `pnpm run generate:notice-versions` writes it, and the
 * spec fails when a cell no longer matches (Trystero read 0.25 for a month
 * after the app moved to 0.26: audit §5).
 *
 * `credits.generated.ts` is the notices' own output (`notice-credits.spec.ts`
 * fails when it is stale), so the Credits screen lists exactly these rows.
 *
 * A leaf on purpose (no imports), like `notice-credits.ts`: the build check
 * runs it under `node --experimental-strip-types`. File access stays with
 * the callers, through `PackageLookup`.
 */

/** The notices' heading over the npm packages' table. */
export const NOTICE_LIBRARIES_HEADING = 'Libraries the game is built with';

/** An npm package name, or `@scope/*` for every package of a scope. */
const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/(?:\*|[a-z0-9][a-z0-9._~-]*)|[a-z0-9][a-z0-9._~-]*)$/;

/** The table rows under one `##` heading of a markdown file. */
function sectionTableRows(markdown: string, heading: string): string[] {
    const rows: string[] = [];
    let inside = false;
    for (const raw of markdown.split(/\r?\n/)) {
        const line = raw.trim();
        const title = /^#{1,6}\s+(.*)$/.exec(line);
        if (title) {
            inside = title[1].trim() === heading;
        } else if (inside && line.startsWith('|')) {
            rows.push(line);
        }
    }
    return rows;
}

/**
 * Every package (or `@scope/*`) the notices' libraries table names, in
 * table order: the backticked names in each body row's first column. A
 * backticked path (`examples/jsm/libs/draco/gltf/`) is not a name.
 */
export function noticePackages(markdown: string): string[] {
    const rows = sectionTableRows(markdown, NOTICE_LIBRARIES_HEADING);
    if (rows.length < 3) {
        throw new Error(`THIRD_PARTY_NOTICES.md has no table under "## ${NOTICE_LIBRARIES_HEADING}"`);
    }
    const names: string[] = [];
    for (const row of rows.slice(2)) {
        const work = row.replace(/^\|/, '').split(/(?<!\\)\|/)[0] ?? '';
        for (const [, code] of work.matchAll(/`([^`]+)`/g)) {
            if (PACKAGE_NAME.test(code) && !names.includes(code)) names.push(code);
        }
    }
    return names;
}

/** Does a notices name (`phaser`, `@angular/*`) cover this package? */
export function packageMatches(pattern: string, name: string): boolean {
    return pattern.endsWith('/*') ? name.startsWith(pattern.slice(0, -1)) : pattern === name;
}

/** The slice of a package.json this reads. */
export interface PackageJson {
    readonly name?: string;
    readonly version?: string;
    readonly dependencies?: Readonly<Record<string, string>>;
    readonly optionalDependencies?: Readonly<Record<string, string>>;
    readonly peerDependencies?: Readonly<Record<string, string>>;
}

/** A package as installed: its manifest, and whether it is workspace code. */
export interface InstalledPackage {
    readonly dir: string;
    readonly json: PackageJson;
    /** A `@singularity/*` library of this monorepo (its real path is outside every node_modules). */
    readonly workspace: boolean;
}

/** Finds `name` as Node would from `fromDir`; undefined when it is not installed. */
export type PackageLookup = (name: string, fromDir: string) => InstalledPackage | undefined;

/** The file access `nodeLookup` needs (node:fs's own functions will do). */
export interface LookupFs {
    existsSync(path: string): boolean;
    readFileSync(path: string, encoding: 'utf8'): string;
    realpathSync(path: string): string;
}

/**
 * Node's lookup over a real install: `node_modules/<name>` in `fromDir` or
 * any directory above it (POSIX paths). A package whose real directory is in
 * no `node_modules` is a workspace link.
 */
export function nodeLookup(fs: LookupFs): PackageLookup {
    return (name, fromDir) => {
        for (let dir = fromDir.replace(/\/+$/, ''); ; dir = dir.slice(0, dir.lastIndexOf('/'))) {
            const manifest = `${dir}/node_modules/${name}/package.json`;
            if (fs.existsSync(manifest)) {
                const real = fs.realpathSync(manifest.slice(0, -'/package.json'.length));
                return {
                    dir: real,
                    json: JSON.parse(fs.readFileSync(manifest, 'utf8')) as PackageJson,
                    workspace: !real.split('/').includes('node_modules'),
                };
            }
            if (!dir.includes('/')) return undefined;
        }
    };
}

/** What the app answers for, split by how it got there. Sorted, no workspace packages. */
export interface DependencyBoundary {
    /** The app's `dependencies` and those of every workspace package it reaches. */
    readonly declared: readonly string[];
    /** Peers of those workspace packages: the app's to provide if it ships them. */
    readonly peers: readonly string[];
    /**
     * The installed version(s) of each declared package, sorted, as found
     * from the package that declares it (pnpm installs what the lockfile
     * pins). Empty for a package that is not installed.
     */
    readonly versions: Readonly<Record<string, readonly string[]>>;
}

const runtimeDeps = (json: PackageJson): string[] => [
    ...Object.keys(json.dependencies ?? {}),
    ...Object.keys(json.optionalDependencies ?? {}),
];

/**
 * The app's first-party boundary: what the app and its workspace packages
 * pull in by name. Workspace packages are walked through their dependencies
 * and peers alike (ngx-auth peers on ngx-utils); third-party ones are not
 * walked at all.
 */
export function dependencyBoundary(app: InstalledPackage, lookup: PackageLookup): DependencyBoundary {
    const declared = new Set<string>();
    const peers = new Set<string>();
    const versions = new Map<string, Set<string>>();
    const seen = new Set<string>();
    const visit = (pkg: InstalledPackage, isApp: boolean): void => {
        const deps = runtimeDeps(pkg.json);
        const peerDeps = isApp ? [] : Object.keys(pkg.json.peerDependencies ?? {});
        for (const [names, into] of [
            [deps, declared],
            [peerDeps, peers],
        ] as const) {
            for (const name of names) {
                const found = lookup(name, pkg.dir);
                if (found?.workspace) {
                    if (!seen.has(name)) {
                        seen.add(name);
                        visit(found, false);
                    }
                } else {
                    into.add(name);
                    if (into === declared) {
                        const held = versions.get(name) ?? new Set<string>();
                        if (found?.json.version) held.add(found.json.version);
                        versions.set(name, held);
                    }
                }
            }
        }
    };
    visit(app, true);
    for (const name of declared) peers.delete(name);
    return {
        declared: [...declared].sort(),
        peers: [...peers].sort(),
        versions: Object.fromEntries([...versions].sort(([a], [b]) => a.localeCompare(b)).map(([name, held]) => [name, [...held].sort()])),
    };
}

/** The slice of esbuild's metafile (`stats.json`) this reads. */
export interface BuildMetafile {
    readonly outputs: Readonly<Record<string, { readonly inputs?: Readonly<Record<string, unknown>> }>>;
}

/**
 * Every npm package with a module in some output file, sorted. A module
 * counts even at 0 bytes (Trystero's entry only re-exports its parts), and
 * an orphan chunk counts too: esbuild emits a chunk for every `import()` it
 * parses, called or not, and the deploy publishes it.
 */
export function shippedPackages(metafile: BuildMetafile): string[] {
    const names = new Set<string>();
    for (const output of Object.values(metafile.outputs)) {
        for (const input of Object.keys(output.inputs ?? {})) {
            const at = input.lastIndexOf('node_modules/');
            if (at < 0) continue;
            const [first, second] = input.slice(at + 'node_modules/'.length).split('/');
            if (first && first !== '.pnpm' && !first.startsWith('.')) {
                names.add(first.startsWith('@') && second ? `${first}/${second}` : first);
            }
        }
    }
    return [...names].sort();
}

/** What disagrees between the notices and a set of packages. */
export interface NoticeAudit {
    /** Packages that must be named and are not. */
    readonly unlisted: readonly string[];
    /** Names the notices carry that match no package that may be named. */
    readonly stale: readonly string[];
}

/**
 * `named` against `required` (each must be covered by a name) and
 * `available` (each name must cover at least one of these).
 */
export function auditNoticePackages(
    named: readonly string[],
    required: readonly string[],
    available: readonly string[],
): NoticeAudit {
    return {
        unlisted: required.filter(name => !named.some(pattern => packageMatches(pattern, name))),
        stale: named.filter(pattern => !available.some(name => packageMatches(pattern, name))),
    };
}

/**
 * Declared packages whose entry is one `export * from` another package of
 * the same project, and the package that holds the code. Since Trystero 0.27
 * marks its entry free of side effects, esbuild links past it: only
 * `@trystero-p2p/nostr` and what that needs are in `stats.json`, though the
 * app imports `trystero` and that is the name to credit.
 */
export const RE_EXPORTING_PACKAGES: Readonly<Record<string, string>> = { trystero: '@trystero-p2p/nostr' };

/**
 * The build check's audit: what ships at the boundary, against what ships at
 * all. A re-exporting package ships when the package behind it does.
 */
export function auditShippedNotices(
    named: readonly string[],
    boundary: DependencyBoundary,
    shipped: readonly string[],
    reExporting: Readonly<Record<string, string>> = RE_EXPORTING_PACKAGES,
): NoticeAudit {
    const atBoundary = new Set([...boundary.declared, ...boundary.peers]);
    const behind = Object.keys(reExporting).filter(name => atBoundary.has(name) && shipped.includes(reExporting[name]));
    const all = [...new Set([...shipped, ...behind])];
    return auditNoticePackages(
        named,
        all.filter(name => atBoundary.has(name)),
        all,
    );
}

/** One line per disagreement, for a failing check's output. */
export function describeNoticeAudit(audit: NoticeAudit, against: string): string[] {
    return [
        ...audit.unlisted.map(
            name => `${name} is ${against} but THIRD_PARTY_NOTICES.md does not name it (add a row, then pnpm run generate:credits)`,
        ),
        ...audit.stale.map(
            name => `THIRD_PARTY_NOTICES.md names ${name}, which is not ${against} (drop the row, then pnpm run generate:credits)`,
        ),
    ];
}

/** The libraries table's column that states each row's version. */
export const NOTICE_VERSION_COLUMN = 'Version';

/**
 * How the notices state a version: the part a caret range keeps fixed, so
 * the column changes when the license is worth reading again (a major
 * release), not on every patch. `21.2.25` → `21`, `0.26.0` → `0.26`,
 * `0.0.3` → `0.0.3`. A prerelease or build tag is dropped.
 */
export function noticeVersion(version: string): string {
    const [major = '', minor = '', patch = ''] = version.replace(/[-+].*$/, '').split('.');
    if (major !== '0') return major;
    return minor !== '0' ? `0.${minor}` : `0.0.${patch}`;
}

/**
 * The Version cell for a row naming `names`: the stated version of every
 * declared package the names cover (a scope glob covers several), distinct
 * and joined with commas. Throws when a name covers nothing installed, which
 * the spec's package audit reports first.
 */
export function noticeVersionCell(names: readonly string[], boundary: DependencyBoundary): string {
    const stated = new Set<string>();
    for (const name of boundary.declared) {
        if (!names.some(pattern => packageMatches(pattern, name))) continue;
        for (const version of boundary.versions[name] ?? []) stated.add(noticeVersion(version));
    }
    if (!stated.size) throw new Error(`no installed version for ${names.join(', ')}`);
    return [...stated]
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
        .join(', ');
}

/** One Version cell that disagrees with what is installed. */
export interface NoticeVersionDrift {
    readonly names: readonly string[];
    readonly stated: string;
    readonly installed: string;
}

/**
 * The notices with every Version cell of the libraries table set from
 * `boundary`, and what changed. A row that names no package (Draco and
 * Basis ship inside three.js) keeps its cell as written.
 */
export function withNoticeVersions(
    markdown: string,
    boundary: DependencyBoundary,
): { readonly markdown: string; readonly drift: readonly NoticeVersionDrift[] } {
    const lines = markdown.split('\n');
    const drift: NoticeVersionDrift[] = [];
    let inside = false;
    let found = false;
    let column = -1;
    let bodyRow = 0;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        const title = /^#{1,6}\s+(.*)$/.exec(line);
        if (title) {
            inside = title[1].trim() === NOTICE_LIBRARIES_HEADING;
            column = -1;
            bodyRow = 0;
            continue;
        }
        if (!inside || !line.startsWith('|')) continue;
        const cells = line.replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/);
        bodyRow++;
        if (bodyRow === 1) {
            column = cells.findIndex(cell => cell.trim() === NOTICE_VERSION_COLUMN);
            if (column < 0) throw new Error(`the "${NOTICE_LIBRARIES_HEADING}" table has no ${NOTICE_VERSION_COLUMN} column`);
            found = true;
            continue;
        }
        if (bodyRow === 2) continue;
        const names = [...(cells[0] ?? '').matchAll(/`([^`]+)`/g)].map(([, code]) => code).filter(code => PACKAGE_NAME.test(code));
        if (!names.length) continue;
        const stated = (cells[column] ?? '').trim();
        const installed = noticeVersionCell(names, boundary);
        if (stated === installed) continue;
        drift.push({ names, stated, installed });
        cells[column] = ` ${installed} `;
        lines[i] = `|${cells.join('|')}|`;
    }
    if (!found) throw new Error(`THIRD_PARTY_NOTICES.md has no table under "## ${NOTICE_LIBRARIES_HEADING}"`);
    return { markdown: lines.join('\n'), drift };
}
