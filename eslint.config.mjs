import { createAngularConfig } from '../../eslint.angular-base.config.mjs';
import a11yConfig from '../../eslint.angular-a11y.config.mjs';
import noGlobalPhaser from './eslint-rules/no-global-phaser.mjs';

const config = createAngularConfig({
    prefix: 'app',
    tsconfigRootDir: import.meta.dirname,
    includeA11y: true,
    a11yConfig,
});

// Add ignore patterns for scripts and third-party library forks
config.push({
    ignores: [
        'scripts/**/*.js',
        // Node CLI scripts (run via --experimental-transform-types) live
        // outside the app tsconfig projects, so the typed linter can't parse
        // them. Same for the ESM resolver hook those scripts load with
        // `--import` (scripts/ts-extension-resolver.mjs).
        'scripts/**/*.ts',
        'scripts/**/*.mjs',
        // …and the CommonJS Playwright probes, which run under plain node
        // against a built app rather than under the app's TS project.
        'scripts/**/*.cjs',
        // Exclude dungeon-mystery library fork from linting
        'src/app/shared/lib/dungeon-mystery/**',
        // Playwright output (gitignored). A persistent CI workspace or a local
        // e2e run leaves minified trace-viewer bundles here, and linting them
        // produced 1,096 no-undef errors that held a pointer bump (2026-09-27).
        'playwright-report/**',
        'test-results/**',
        'e2e/playwright-report/**',
        'e2e/test-results/**',
    ],
});

// Phaser is imported, never read off the UMD global (doc 47, P4-0).
config.push({
    files: ['**/*.ts'],
    plugins: { pmd: { rules: { 'no-global-phaser': noGlobalPhaser } } },
    rules: { 'pmd/no-global-phaser': 'error' },
});

// Override specific rules for pmd-online
const overridden = config.map(conf => {
    if (conf.rules) {
        return {
            ...conf,
            rules: {
                ...conf.rules,
                '@typescript-eslint/no-unnecessary-condition': 'off',
                '@typescript-eslint/no-misused-promises': 'off',
                '@typescript-eslint/no-explicit-any': 'off',
                '@typescript-eslint/no-empty-function': 'off',
                '@typescript-eslint/no-floating-promises': 'off',
                '@typescript-eslint/prefer-nullish-coalescing': 'off',
                '@typescript-eslint/prefer-for-of': 'off',
                '@typescript-eslint/no-empty-object-type': 'off',
                'no-console': 'off',
                // Note: consistent-type-imports and prefer-inject now enabled
                // Migrating to modern inject() pattern for DI compatibility
            },
        };
    }
    return conf;
});

// Unawaited work in pure logic is either awaited, returned, or detached with a
// `void` and a comment saying why — the app-wide 'off' above is the backlog,
// not the rule (the per-folder counts are in the PR that added this block).
// Must come AFTER the map, or the map's 'off' wins. dungeon-mystery stays out
// through the ignores above.
overridden.push({
    files: ['src/app/shared/lib/**/*.ts'],
    rules: {
        '@typescript-eslint/no-floating-promises': 'error',
        '@typescript-eslint/no-misused-promises': 'error',
    },
});

export default overridden;
