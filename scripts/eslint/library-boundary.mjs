/**
 * Workspace libraries are reached by package name, never by path (audit
 * LIB-02). `import … from '@singularity/ngx-auth'` resolves through `paths`
 * in tsconfig.base.json to the library's public entry; a relative path into
 * `libs/<name>/src` or `libs/<group>/<name>/src` (or `generated`) reaches
 * past that entry into a private file, and a deep `@singularity/<name>/src/…`
 * does the same by name.
 *
 * Neither is a declared dependency, so Turbo neither orders nor invalidates on
 * it, and from a submodule (pmd-online, brobot-*) the path only resolves while
 * the submodule sits inside this superproject: renaming the file here breaks
 * that repository at its next pointer bump, with no typecheck in between.
 *
 * If a library does not export what you need, export it from its barrel (or
 * add a subpath to its package.json `exports` and tsconfig.base.json `paths`).
 *
 * Spread into eslint.config.mjs (every Node/Nest package) and
 * eslint.angular-base.config.mjs (every Angular package). Repository tooling
 * importing a library's build scripts (`libs/contracts/scripts/…`) is not
 * package code and stays allowed.
 */

const message =
    'Import a workspace library by its package name (`@singularity/<name>`), not a path into its source. ' +
    "If it is not exported, export it from the library's public entry (audit LIB-02).";

/**
 * A relative specifier that climbs out to `libs/<name>/src` or
 * `libs/<name>/generated`, or to the same in a library group
 * (`libs/<group>/<name>/src`, libs/pmd-shared).
 */
export const RELATIVE_LIBRARY_SOURCE = String.raw`^(?:\./)?(?:\.\./)+libs/(?:[^/]+/)?[^/]+/(?:src|generated)(?:/|$)`;

/** A package specifier that reaches past a library's entry into its source. */
export const DEEP_LIBRARY_SOURCE = String.raw`^@singularity/[^/]+/(?:src|generated)(?:/|$)`;

/** `no-restricted-imports` options; also exported for packages that extend the rule. */
export const libraryBoundaryPatterns = [
    { regex: RELATIVE_LIBRARY_SOURCE, message },
    { regex: DEEP_LIBRARY_SOURCE, message },
];

/** One flat-config block holding the rule, for every script and source file. */
export const libraryBoundaryConfig = {
    files: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
    rules: {
        'no-restricted-imports': ['error', { patterns: libraryBoundaryPatterns }],
    },
};
