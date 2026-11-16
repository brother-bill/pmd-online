import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The test API is a lazy chunk (audit PMD-06), held by a spec rather than by
 * care — the 3D views' boundary (`home-3d-chunk.spec.ts`), for a tool no
 * player uses.
 *
 * `test-api.service.ts` is ~4,800 lines and reaches into nearly every
 * service and dialog. It is wanted in a dev build, in the e2e build and by
 * an admin under `?debug`, so it has to ship; it must not ship in the MAIN
 * chunk every player downloads. Two holds:
 *
 * 1. **Its one door.** The only reference from outside its own folder is
 *    `DebugToolsService`'s `TEST_API_LOADER`, a dynamic `import()` behind the
 *    gate. What the scenes call while a run plays goes through
 *    `TestApiHooks` (`test-api-hooks.service.ts`), which stays small.
 * 2. **The app graph.** Every module `src/main.ts` reaches, static and
 *    dynamic imports alike, resolved by esbuild the way the app build
 *    resolves them, with ONE edge cut: the gate's `import()` of the test API.
 *    The test API is not in that graph, so nothing a player loads (the shell,
 *    the game, a route, a 3D view) reaches it any other way. A dynamic import
 *    of a module nothing else imports is its own chunk in the app build.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'src/app/core/services/test-api')))!;
const SRC = join(APP_ROOT, 'src');
const TEST_API_DIR = join(SRC, 'app/core/services/test-api');
const TEST_API = join(TEST_API_DIR, 'test-api.service.ts');
const GATE = join(SRC, 'app/features/dev-tools/services/debug-tools.service.ts');
const HOOKS = join(TEST_API_DIR, 'test-api-hooks.service.ts');

/** Every static import's module path, `import type` excluded (it is erased). */
const STATIC_IMPORT = /^\s*(?:import|export)\s+(?!type\b)[^;]*?\bfrom\s+['"]([^'"]+)['"]/gm;
const DYNAMIC_IMPORT = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;

const GRAPH_SCRIPT = String.raw`
const { createRequire } = require('node:module');
const { join } = require('node:path');
const { APP_ROOT, GATE, TEST_API } = process.env;
const fromApp = createRequire(join(APP_ROOT, 'package.json'));
const esbuild = createRequire(fromApp.resolve('@angular/build/package.json'))('esbuild');
const cut = [];
esbuild.build({
    entryPoints: [join(APP_ROOT, 'src/main.ts')], absWorkingDir: APP_ROOT, bundle: true, write: false, metafile: true,
    format: 'esm', target: 'es2022', platform: 'browser', logLevel: 'silent',
    tsconfig: join(APP_ROOT, 'tsconfig.app.json'),
    loader: { '.html': 'text', '.css': 'empty', '.scss': 'empty', '.svg': 'empty', '.png': 'empty' },
    plugins: [{ name: 'static-app-graph', setup(build) {
        build.onResolve({ filter: /.*/ }, args => {
            if (args.kind === 'entry-point') return undefined;
            // Packages and workspace libs cannot import the app's files.
            if (!args.path.startsWith('.')) return { path: args.path, external: true };
            // The one edge cut: the gate's lazy load of the test API.
            const target = join(args.resolveDir, args.path).replace(/\.ts$/, '');
            if (target === TEST_API.replace(/\.ts$/, '')) {
                cut.push({ importer: args.importer, kind: args.kind });
                if (args.kind === 'dynamic-import' && args.importer === GATE) return { path: args.path, external: true };
            }
            return undefined;
        });
    }}],
}).then(result => {
    process.stdout.write(JSON.stringify({ inputs: Object.keys(result.metafile.inputs), cut }));
}, error => { process.stderr.write(String(error)); process.exit(1); });
`;

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sources(path);
        return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
    });
}

function matches(pattern: RegExp, text: string): string[] {
    return [...text.matchAll(pattern)].map(match => match[1]);
}

const namesTestApi = (specifier: string) => /(^|\/)test-api\.service$/.test(specifier);

describe('Test API lazy chunk (audit PMD-06)', () => {
    it('is reached only by the gate, through a dynamic import', () => {
        const staticImporters: string[] = [];
        const dynamicImporters: string[] = [];
        for (const path of sources(SRC)) {
            if (path === TEST_API) continue;
            const text = readFileSync(path, 'utf-8');
            if (matches(STATIC_IMPORT, text).some(namesTestApi)) staticImporters.push(relative(APP_ROOT, path));
            if (matches(DYNAMIC_IMPORT, text).some(namesTestApi)) dynamicImporters.push(relative(APP_ROOT, path));
        }
        expect(staticImporters).toEqual([]);
        expect(dynamicImporters).toEqual([relative(APP_ROOT, GATE)]);
    });

    it('keeps what the scenes call small and free of the test API', () => {
        const hooks = readFileSync(HOOKS, 'utf-8');
        // Types only: the hooks import nothing that runs.
        expect(matches(STATIC_IMPORT, hooks)).toEqual(['@angular/core']);
        expect(hooks.split('\n').length).toBeLessThan(120);
    });

    it('is reached from src/main.ts only through the gate\'s import()', () => {
        const graph = JSON.parse(
            execFileSync(process.execPath, ['-e', GRAPH_SCRIPT], {
                env: { ...process.env, APP_ROOT, GATE, TEST_API },
                encoding: 'utf-8',
                timeout: 120_000,
                maxBuffer: 64 * 1024 * 1024,
            }),
        ) as { inputs: string[]; cut: { importer: string; kind: string }[] };
        const inputs = graph.inputs.map(input => join(APP_ROOT, input));
        // Sanity: the walk really covered the game, through the lazy app
        // chunk main.ts imports, so a broken plugin cannot pass by resolving
        // nothing — and it met the gate's import, so the cut is the real one.
        expect(inputs.length).toBeGreaterThan(1000);
        expect(inputs).toContain(join(SRC, 'app/app.component.ts'));
        expect(inputs).toContain(join(SRC, 'app/features/dungeon/scenes/dungeon.scene.ts'));
        expect(inputs).toContain(GATE);
        expect(inputs).toContain(HOOKS);
        expect(graph.cut).toEqual([{ importer: GATE, kind: 'dynamic-import' }]);

        expect(inputs.filter(input => input.startsWith(TEST_API_DIR + sep)).map(input => relative(APP_ROOT, input)))
            .not.toContain(relative(APP_ROOT, TEST_API));
    }, 120_000);
});
