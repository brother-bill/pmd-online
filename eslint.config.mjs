import { createAngularConfig } from '@singularity/eslint-config';
import a11yConfig from '@singularity/eslint-config/a11y';
import noGlobalPhaser from './eslint-rules/no-global-phaser.mjs';
import noFeatureImport from './eslint-rules/no-feature-import.mjs';
import noShellImport from './eslint-rules/no-shell-import.mjs';
import featureOrder from './eslint-rules/feature-order.mjs';
import noInjectorGet from './eslint-rules/no-injector-get.mjs';
import noRawFrameListener from './eslint-rules/no-raw-frame-listener.mjs';
import noAsyncWaitPredicate from './eslint-rules/no-async-wait-predicate.mjs';
import interactionStyles, { plainTextParser } from './eslint-rules/no-component-interaction-styles.mjs';
import noPrivateScale from './eslint-rules/no-private-scale.mjs';
import focusableHasRing from './eslint-rules/focusable-has-ring.mjs';
import noNativeTitle from './eslint-rules/no-native-title.mjs';
import noRawInteractive from './eslint-rules/no-raw-interactive.mjs';
import noHardcodedText from './eslint-rules/no-hardcoded-text.mjs';
import { allowance } from './eslint-rules/lib-allowlist.mjs';
import releaseNodeChildrenParser from './eslint-rules/release-node-children-parser.mjs';
import { libraryBoundaryPatterns } from './scripts/eslint/library-boundary.mjs';

/** One plugin object: ESLint refuses a second definition of `pmd`. */
const pmd = {
    rules: {
        'no-global-phaser': noGlobalPhaser,
        'no-feature-import': noFeatureImport,
        'no-shell-import': noShellImport,
        'feature-order': featureOrder,
        'no-injector-get': noInjectorGet,
        'no-raw-frame-listener': noRawFrameListener,
        'no-async-wait-predicate': noAsyncWaitPredicate,
        'no-component-interaction-styles': interactionStyles,
        'no-private-scale': noPrivateScale,
        'focusable-has-ring': focusableHasRing,
        'no-native-title': noNativeTitle,
        'no-raw-interactive': noRawInteractive,
        'no-hardcoded-text': noHardcodedText,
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
        // The nested library submodules (libs/kit, libs/pmd-shared): their own
        // repositories lint them, under their own configs.
        'libs/**',
        'scripts/**/*.js',
        // Node CLI scripts (run via --experimental-transform-types) live
        // outside the app tsconfig projects, so the typed linter can't parse
        // them. Same for the ESM resolver hook those scripts load with
        // `--import` (scripts/ts-extension-resolver.mjs).
        'scripts/**/*.ts',
        'scripts/**/*.mjs',
        // …except the doc-followups check, plain untyped ESM on Node
        // builtins that the base rules read like eslint-rules/*.mjs
        // (`pnpm exec eslint scripts/doc-followups` is its gate).
        '!scripts/doc-followups/*.mjs',
        // …and the CommonJS Playwright probes, which run under plain node
        // against a built app rather than under the app's TS project.
        'scripts/**/*.cjs',
        // Exclude dungeon-mystery library fork from linting
        'src/app/shared/lib/floor-generator/**',
        // Playwright output (gitignored). A persistent CI workspace or a local
        // e2e run leaves minified trace-viewer bundles here, and linting them
        // produced 1,096 no-undef errors that held a pointer bump (2026-09-27).
        'playwright-report/**',
        'test-results/**',
        'e2e/playwright-report/**',
        'e2e/test-results/**',
    ],
});

// The typed parser, letting go of each file's TypeScript node children once
// its tokens are built: ~0.8 GB of the spec program's live heap otherwise
// (eslint-rules/release-node-children-parser.mjs; scripts/lint-eslint.mjs
// is the rest of the memory budget).
config.push({
    files: ['**/*.ts'],
    languageOptions: { parser: releaseNodeChildrenParser },
});

// Phaser is imported, never read off the UMD global (doc 47, P4-0).
config.push({
    files: ['**/*.ts'],
    plugins: { pmd },
    rules: { 'pmd/no-global-phaser': 'error' },
});

// A scene is reused across visits, so its frame listeners go through
// `BaseScene.onFrame`, which removes them at shutdown (audit PMD-03).
config.push({
    files: ['src/app/core/scenes/**/*.ts', 'src/app/features/*/scenes/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    plugins: { pmd },
    rules: { 'pmd/no-raw-frame-listener': 'error' },
});

// Playwright's `waitForFunction` takes a Promise as true, so an async
// predicate waits for nothing (#8433).
config.push({
    files: ['e2e/**/*.ts'],
    plugins: { pmd },
    rules: { 'pmd/no-async-wait-predicate': 'error' },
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
        'pmd/no-native-title': 'error',
        'pmd/no-raw-interactive': ['error', { allow: allowance('pmd/no-raw-interactive') }],
    },
});
// The dev-only script reader draws a thousand rows, each naming its key on
// hover: a tooltip directive per row made opening it take seconds.
config.push({
    files: ['src/app/features/dev-tools/ui/dialog/story-dev-dialog/story-script-reader.component.ts/**/*.html'],
    rules: { 'pmd/no-native-title': 'off' },
});
// Words a player reads come from the translation packs (en/es/ja), never a
// template literal (eslint-rules/no-hardcoded-text.mjs, 2026-12-03). Out of
// scope: developer-only screens, the English-only wiki, and index.html (the
// pre-Angular landing page; its boot messages carry their own language table).
config.push({
    files: ['src/**/*.html'],
    ignores: [
        'src/index.html',
        'src/app/features/dev-tools/**',
        'src/app/features/wiki/**',
        'src/app/features/dungeon/ui/dialog/dialog-dungeon-generator/**',
        'src/app/features/dungeon/ui/hud/dungeon-damage-trace.component.ts/**',
    ],
    plugins: { pmd },
    rules: { 'pmd/no-hardcoded-text': ['error', { allow: allowance('pmd/no-hardcoded-text') }] },
});
// …and none sets a size of its own (no-private-scale): the UI scale model does.
const privateScaleRule = ['error', { allow: allowance('pmd/no-private-scale') }];
const interactionStylesRule = [
    'error',
    { allow: allowance('pmd/no-component-interaction-styles') },
];
config.push({
    files: ['src/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    plugins: { pmd },
    rules: { 'pmd/no-component-interaction-styles': interactionStylesRule, 'pmd/no-private-scale': privateScaleRule },
});
config.push({
    files: ['src/**/*.scss'],
    ignores: ['src/styles.scss'],
    languageOptions: { parser: plainTextParser },
    plugins: { pmd },
    rules: { 'pmd/no-component-interaction-styles': interactionStylesRule, 'pmd/no-private-scale': privateScaleRule },
});

// Override specific rules for pmd-online. Each 'off' below is a backlog, not
// a rule: they come back one rule per ticket, existing violations into
// eslint-suppressions.json (ESLint's bulk suppressions, a COUNTED file that
// only shrinks: a fixed violation leaves an unused suppression, and lint
// fails until `--prune-suppressions` lowers it). no-floating-promises came
// back first (audit LIB-41).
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

// Unawaited work is either awaited, returned, or detached with a `void` and a
// comment saying why. no-floating-promises is the shared base's 'error'
// app-wide (the map above no longer turns it off); pure logic also gets
// no-misused-promises, which is still off everywhere else. Must come AFTER
// the map, or the map's 'off' wins. dungeon-mystery stays out through the
// ignores above.
overridden.push({
    files: ['src/app/shared/lib/**/*.ts', 'src/app/features/*/lib/**/*.ts'],
    rules: {
        '@typescript-eslint/no-misused-promises': 'error',
    },
});

// Import direction (scripts/restructure/README.md): core/ and shared/ are the
// platform every feature builds on, so they do not import a feature. The
// imports that already do are counted in eslint-suppressions.json; a new one
// fails. Specs are exempt: a platform audit may read any feature.
overridden.push({
    files: ['src/app/core/**/*.ts', 'src/app/shared/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    rules: { 'pmd/no-feature-import': 'error' },
});

// The shell is the composition root: it imports everything, and nothing
// below it imports it back (eslint-rules/no-shell-import.mjs).
overridden.push({
    files: ['src/app/core/**/*.ts', 'src/app/shared/**/*.ts', 'src/app/features/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    rules: { 'pmd/no-shell-import': 'error' },
});

// Features import each other in one direction, the order in
// eslint-rules/feature-order.mjs. The back edges that predate the rule are
// counted in eslint-suppressions.json; a new one fails.
overridden.push({
    files: ['src/app/features/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    rules: { 'pmd/feature-order': 'error' },
});

// A class declares what it depends on with inject(); a lookup through the
// injector hides it (eslint-rules/no-injector-get.mjs). The few legitimate
// lookups carry a disable comment that says why.
overridden.push({
    files: ['src/app/core/**/*.ts', 'src/app/shared/**/*.ts', 'src/app/features/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    rules: { 'pmd/no-injector-get': 'error' },
});

// pmd-online calls api-time through route definitions from
// `@singularity/pmd-contracts` (`pmdRoute`), `@singularity/auth-contract` and
// ngx-utils' `callRoute`, never the generated `@singularity/contracts` client
// (epic 74). The app has no dependency on contracts and no path to it, so a
// build needs no generated SDK. This holds that: types included, every
// subpath, specs and scripts too. Flat config replaces a rule's options rather
// than merging them, so the shared library-boundary patterns are restated.
const CONTRACTS_MESSAGE =
    'pmd-online does not use `@singularity/contracts` (epic 74). Call api-time through a route definition in ' +
    '`@singularity/pmd-contracts` (`pmdRoute` / `pmdRouteSend`) or `@singularity/auth-contract`; a missing route ' +
    'or schema goes into that library.';
overridden.push({
    files: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
    rules: {
        'no-restricted-imports': ['error', {
            paths: [{ name: '@singularity/contracts', message: CONTRACTS_MESSAGE }],
            patterns: [
                ...libraryBoundaryPatterns,
                { group: ['@singularity/contracts/*'], message: CONTRACTS_MESSAGE },
            ],
        }],
    },
});

export default overridden;
