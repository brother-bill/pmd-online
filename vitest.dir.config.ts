import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { constructorParametersDownlevelTransform } from '@angular/compiler-cli/private/tooling';
import ts from 'typescript';
import { configDefaults, defineConfig, type Plugin } from 'vitest/config';
import { ForksPoolWorker, type PoolOptions } from 'vitest/node';
import { vitestWorkers } from './config/test-workers.mjs';
import { UnitProfileReporter } from './vitest-profile-reporter';
import { recyclingForks, workerHeapLimitBytes } from './vitest-recycling-pool';

/**
 * `pnpm run test:dir <dir>`: the unit specs under one directory, on plain
 * vitest, without `ng test`'s bundle.
 *
 * `ng test --include <dir>` still costs 60-100s here because
 * `@angular/build:unit-test` builds the WHOLE spec program (type-check plus
 * AOT compile) before vitest sees a file: 72s of build for 3.6s of tests on
 * `src/app/features/restaurant/lib/kitchen` (a 4-CPU development box, 2026-10-12). This config lets
 * vitest load the sources itself, so only the modules the chosen specs import
 * get transformed. The same directory takes 8s.
 *
 * It is the builder's test run rebuilt by hand. Each part names what it
 * copies from `@angular/build/src/builders/unit-test/runners/vitest/`, so it
 * can be checked against that builder when Angular is bumped:
 *
 * - `plugins.js` `createVitestConfigPlugin`: `globals`, `isolate: false`,
 *   `sequence.setupFiles: 'list'`, the `resolve` conditions and main fields,
 *   and the environment (`happy-dom` if installed, else `jsdom`; not
 *   installed here).
 * - `build-options.js`: the two setup files it generates, now
 *   `src/testing/angular-jit.setup.ts`; then `angular.json`'s own
 *   `setupFiles`, read from there so the two runs cannot drift apart.
 * - the application builder's compile: tsconfig `paths` (the `ngx-*` libs
 *   are aliased to their SOURCE, as `ng build` resolves them), and
 *   `useDefineForClassFields: false`, which it forces for an ES2022 target.
 *
 * What it does NOT copy is ahead-of-time compilation. Components go through
 * Angular's JIT compiler instead, after the transform the CLI itself uses
 * for `aot: false` (`angularJitPlugin` below). That is why a scoped run is
 * not the gate: AOT's template type-checking only happens in `ng test` and
 * `pnpm run typecheck`, and a spec's module-sharing neighbours differ from
 * the full suite's. Iterate here; run the full suite once at the end.
 */

const appRoot = dirname(fileURLToPath(import.meta.url));
const MiB = 1024 ** 2;

/**
 * What a run costs in memory, for the worker cap (see `vitest.config.ts`
 * for the full suite's). Measured 2026-10-12 on the development box by sampling
 * every vitest process's RSS each 250ms over `test:dir src` (all 805 files,
 * the worst case; a directory costs less):
 *
 * - main: the vitest process peaked at 813 MiB with a cold module cache,
 *   428 MiB warm. No `ng test` bundle lives in it.
 * - workers: 3.7 GiB summed at 3 workers, 5.2 GiB at 6, i.e. ~2.2 GiB the
 *   suite costs whatever the split plus ~0.5 GiB per worker (each one loads
 *   the shared modules again). The fixed part is counted under main.
 */
const DIR_RUN_MEMORY = { mainBytes: 3072 * MiB, workerBytes: 512 * MiB };

interface AngularJson {
    projects: Record<string, { architect: { test: { options: { setupFiles?: string[] } } } }>;
}
const angularJson = JSON.parse(readFileSync(resolve(appRoot, 'angular.json'), 'utf8')) as AngularJson;
const ngTestSetupFiles = angularJson.projects['pmd-online']!.architect.test.options.setupFiles ?? [];

/**
 * tsconfig `paths` that point at TypeScript source; a `.d.ts` target resolves
 * as a package. Read from this app's own `tsconfig.json`, the paths `ng test`
 * compiles with, each resolved against its `baseUrl`.
 */
function tsconfigSourceAliases(): { find: RegExp; replacement: string }[] {
    const own = ts.readConfigFile(resolve(appRoot, 'tsconfig.json'), ts.sys.readFile);
    if (own.error) throw new Error(ts.flattenDiagnosticMessageText(own.error.messageText, '\n'));
    const options = (own.config?.compilerOptions ?? {}) as { baseUrl?: string; paths?: Record<string, string[]> };
    const baseUrl = resolve(appRoot, options.baseUrl ?? '.');
    return Object.entries(options.paths ?? {})
        .filter(([key, [target]]) => !key.includes('*') && target && /(?<!\.d)\.ts$/.test(target))
        .map(([key, [target]]) => ({
            find: new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`),
            replacement: resolve(baseUrl, target!),
        }));
}

/** `sass` is the application builder's own dependency, not this app's, so it is typed here. */
interface Sass {
    compileString(source: string, options: { url: URL; loadPaths: string[] }): { css: string };
}
const sass = createRequire(createRequire(import.meta.url).resolve('@angular/build/package.json'))('sass') as Sass;

function compileScss(source: string, file: string): string {
    return sass.compileString(source, { url: new URL(`file://${file}`), loadPaths: [dirname(file)] }).css;
}

const JIT_COMPILER_OPTIONS: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    experimentalDecorators: true,
    useDefineForClassFields: false,
    isolatedModules: true,
    noResolve: true,
    noLib: true,
    noCheck: true,
    types: [],
    importHelpers: false,
    sourceMap: true,
    inlineSources: true,
};

/**
 * Inline a component's `templateUrl` / `styleUrl(s)` and compile its styles
 * from SCSS (`inlineStyleLanguage` is `scss`), which JIT would otherwise
 * fetch over HTTP and take as plain CSS. Edits are spliced in by position,
 * each padded with the newlines it replaced, so every line below keeps its
 * number for the source map.
 */
function inlineComponentResources(source: string, file: string): string {
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.ES2022, true);
    const edits: { start: number; end: number; text: string }[] = [];
    const readSibling = (spec: ts.Expression): string | undefined =>
        ts.isStringLiteralLike(spec) ? readFileSync(resolve(dirname(file), spec.text), 'utf8') : undefined;
    const styleText = (path: string, text: string) =>
        JSON.stringify(path.endsWith('.css') ? text : compileScss(text, path));

    const visit = (node: ts.Node): void => {
        if (
            ts.isDecorator(node) &&
            ts.isCallExpression(node.expression) &&
            ts.isIdentifier(node.expression.expression) &&
            node.expression.expression.text === 'Component' &&
            node.expression.arguments[0] &&
            ts.isObjectLiteralExpression(node.expression.arguments[0])
        ) {
            const props = node.expression.arguments[0].properties;
            // A component with BOTH `styleUrl(s)` and `styles` (a shared
            // sheet plus its own rules) gets one `styles` array holding both,
            // as the AOT compiler gives it: two `styles` keys would leave JIT
            // only the last one.
            const inlineStyles = props.find(
                (prop): prop is ts.PropertyAssignment =>
                    ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name) && prop.name.text === 'styles',
            );
            for (const prop of props) {
                if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
                const span = { start: prop.getStart(sf), end: prop.getEnd() };
                const init = prop.initializer;
                if (prop.name.text === 'templateUrl') {
                    const html = readSibling(init);
                    if (html !== undefined) edits.push({ ...span, text: `template: ${JSON.stringify(html)}` });
                } else if (prop.name.text === 'styleUrl' || prop.name.text === 'styleUrls') {
                    const urls = ts.isArrayLiteralExpression(init) ? [...init.elements] : [init];
                    const css = urls.flatMap((url) => {
                        if (!ts.isStringLiteralLike(url)) return [];
                        const path = resolve(dirname(file), url.text);
                        return [styleText(path, readFileSync(path, 'utf8'))];
                    });
                    if (inlineStyles && ts.isArrayLiteralExpression(inlineStyles.initializer)) {
                        // The sheet's rules go first in the component's own
                        // array, and this property (with its comma) goes.
                        // (The edit takes the `[` itself, so it can never
                        // share a start with the edit to the first rule.)
                        const open = inlineStyles.initializer.getStart(sf);
                        edits.push({ start: open, end: open + 1, text: `[${css.map((rule) => `${rule}, `).join('')}` });
                        const comma = /^\s*,/.exec(source.slice(span.end))?.[0].length ?? 0;
                        edits.push({ start: span.start, end: span.end + comma, text: '' });
                    } else {
                        edits.push({ ...span, text: `styles: [${css.join(', ')}]` });
                    }
                } else if (prop.name.text === 'styles') {
                    const items = ts.isArrayLiteralExpression(init) ? [...init.elements] : [init];
                    for (const item of items) {
                        // A template with substitutions is left to JIT as written.
                        if (!ts.isStringLiteral(item) && !ts.isNoSubstitutionTemplateLiteral(item)) continue;
                        edits.push({
                            start: item.getStart(sf),
                            end: item.getEnd(),
                            text: styleText(file, item.text),
                        });
                    }
                }
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    let out = source;
    for (const edit of edits.sort((a, b) => b.start - a.start)) {
        const lines = out.slice(edit.start, edit.end).split('\n').length - 1;
        out = out.slice(0, edit.start) + edit.text + '\n'.repeat(lines) + out.slice(edit.end);
    }
    return out;
}

/**
 * Angular's decorators and initializer APIs (`input()`, `viewChild()`, …)
 * through `constructorParametersDownlevelTransform` — the CLI's JIT-mode
 * transform, exported for it by `@angular/compiler-cli/private/tooling` —
 * in a one-file TypeScript program. Files that never import
 * `@angular/core` are left to vite's esbuild.
 */
function angularJitPlugin(): Plugin {
    const host = ts.createCompilerHost(JIT_COMPILER_OPTIONS);
    const angularSource = (code: string, id: string): string | undefined => {
        const file = id.split('?')[0]!;
        if (!file.endsWith('.ts') || file.endsWith('.d.ts') || file.includes('/node_modules/')) return undefined;
        return code.includes('@angular/core') ? file : undefined;
    };
    return {
        name: 'pmd:angular-jit',
        enforce: 'pre',
        configureVitest({ experimental_defineCacheKeyGenerator }) {
            // The fs module cache keys a module on its own text. A component
            // that reads a template, a stylesheet or a Sass partial is keyed on
            // what it inlines instead, so editing the .html is a cache miss.
            experimental_defineCacheKeyGenerator(({ id, sourceCode }) => {
                const file = angularSource(sourceCode, id);
                if (!file || !/templateUrl|styleUrls?\b|@(use|import|forward)\b/.test(sourceCode)) return undefined;
                return inlineComponentResources(sourceCode, file);
            });
        },
        transform(code, id) {
            const file = angularSource(code, id);
            if (!file) return null;

            const source = inlineComponentResources(code, file);
            const program = ts.createProgram({
                rootNames: [file],
                options: JIT_COMPILER_OPTIONS,
                host: {
                    ...host,
                    getSourceFile: (name, lang) =>
                        name === file
                            ? ts.createSourceFile(name, source, lang, true)
                            : host.getSourceFile(name, lang),
                },
            });
            let js = '';
            let map: string | undefined;
            program.emit(
                program.getSourceFile(file),
                (name, text) => {
                    if (name.endsWith('.map')) map = text;
                    else js = text.replace(/\n\/\/# sourceMappingURL=.*$/, '');
                },
                undefined,
                false,
                { before: [constructorParametersDownlevelTransform(program)] },
            );
            return { code: js, map: map ?? null };
        },
    };
}

export default defineConfig({
    root: appRoot,
    plugins: [angularJitPlugin()],
    esbuild: {
        tsconfigRaw: { compilerOptions: { experimentalDecorators: true, useDefineForClassFields: false } },
    },
    resolve: {
        // A bare `phaser` is the shared test double even where no `vi.mock`
        // is registered: the gap at a spec file's start, before its setup
        // files have run, where a previous file's leftover `import()` loaded
        // real Phaser and its canvas probe threw (`src/testing/phaser.stand-in.ts`).
        alias: [{ find: /^phaser$/, replacement: resolve(appRoot, 'src/testing/phaser.stand-in.ts') }, ...tsconfigSourceAliases()],
        mainFields: ['es2020', 'module', 'main'],
        conditions: ['es2015', 'es2020', 'module'],
    },
    test: {
        include: ['src/**/*.spec.ts', 'src/**/*.test.ts'],
        // The nested library submodules carry their own specs, which their
        // own repositories run; never this app's runner.
        exclude: [...configDefaults.exclude, 'libs/**'],
        environment: 'jsdom',
        globals: true,
        isolate: false,
        setupFiles: ['src/testing/angular-jit.setup.ts', ...ngTestSetupFiles],
        sequence: { setupFiles: 'list' },
        // Transformed modules persist between runs (34s -> 8s for a warm
        // `features/multiplayer/services`). Keyed on content, the config files and the
        // lockfile; `vitest --clearCache` or deleting the folder resets it.
        experimental: { fsModuleCache: true, fsModuleCachePath: 'node_modules/.cache/vitest-dir' },
        maxWorkers: vitestWorkers({ memory: DIR_RUN_MEMORY }),
        // The full suite's `[unit-profile]` block too: the slowest files and
        // the summed test time, printed after vitest's summary, never a gate
        // (`vitest-profile-reporter.ts`). No heap half here.
        reporters: ['default', new UnitProfileReporter()],
        // The full suite's pool: a worker past the heap mark is replaced
        // before its next file (`vitest-recycling-pool.ts`). One worker over
        // all of `src` ran out of heap at file 830 of 1368 without it.
        pool: recyclingForks({
            heapLimitBytes: workerHeapLimitBytes(),
            createInner: (options: PoolOptions) => new ForksPoolWorker(options),
        }),
    },
});
