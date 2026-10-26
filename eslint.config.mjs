import { createAngularConfig } from '../../eslint.angular-base.config.mjs';
import a11yConfig from '../../eslint.angular-a11y.config.mjs';
import angular from 'angular-eslint';
import noGlobalPhaser from './eslint-rules/no-global-phaser.mjs';
import interactionStyles, { plainTextParser } from './eslint-rules/no-component-interaction-styles.mjs';
import focusableHasRing from './eslint-rules/focusable-has-ring.mjs';
import noRawInteractive from './eslint-rules/no-raw-interactive.mjs';
import { allowance } from './eslint-rules/lib-allowlist.mjs';

/** One plugin object: ESLint refuses a second definition of `pmd`. */
const pmd = {
    rules: {
        'no-global-phaser': noGlobalPhaser,
        'no-component-interaction-styles': interactionStyles,
        'focusable-has-ring': focusableHasRing,
        'no-raw-interactive': noRawInteractive,
    },
};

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
    plugins: { pmd },
    rules: { 'pmd/no-global-phaser': 'error' },
});

/*
 * Accessibility, enforced where the templates and styles actually are.
 *
 * Nearly every template in this app is INLINE (`template:` in a .ts; 144
 * components against 11 .html files, 2026-10-26), and the shared config
 * applies the angular-eslint template rules (interactive-supports-focus,
 * click-events-have-key-events, role-has-required-aria, no-positive-tabindex,
 * button-has-type …) to .html files only — so until this block they had
 * never read a single inline template. The processor below hands each one to
 * them as a virtual .html file. Specs are left out: their templates are
 * fixtures for a behaviour, not UI a player meets.
 */
config.push({
    files: ['src/app/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    processor: angular.processInlineTemplates,
});

// The shared UI lib owns every control's focus, hover and selected state, so
// one fix reaches every screen (the Colosseum HUD, 2026-10-26, is what a
// screen that hand-rolls its controls ships). Two static rules hold it,
// each with the counted, shrinking allowlist in eslint-rules/lib-allowlist.mjs:
// - templates outside the lib compose lib controls (no-raw-interactive);
// - styles outside the lib carry no focus/hover/selected rules
//   (no-component-interaction-styles; inside the lib it guards the one
//   focus ring in src/styles.scss instead).
// focusable-has-ring makes every focusable element one the global ring can see.
config.push({
    files: ['src/**/*.html'],
    plugins: { pmd },
    rules: {
        'pmd/focusable-has-ring': 'error',
        'pmd/no-raw-interactive': ['error', { allow: allowance('pmd/no-raw-interactive') }],
    },
});
const interactionStylesRule = [
    'error',
    { allow: allowance('pmd/no-component-interaction-styles') },
];
config.push({
    files: ['src/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    plugins: { pmd },
    rules: { 'pmd/no-component-interaction-styles': interactionStylesRule },
});
config.push({
    files: ['src/**/*.scss'],
    ignores: ['src/styles.scss'],
    languageOptions: { parser: plainTextParser },
    plugins: { pmd },
    rules: { 'pmd/no-component-interaction-styles': interactionStylesRule },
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
