import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../../testing/app-sources';
import { describe, expect, it } from 'vitest';

/**
 * The lazy-load boundary (doc 44 §8), held by a spec rather than by care.
 *
 * 1. **The chunk's size.** The Lakeside view is bundled the way the app
 *    build does it (esbuild, minified, tree-shaken, ES2022) with everything
 *    the MAIN chunk already carries marked external — Angular, the app's
 *    services and configs — so what is measured is exactly what opening the
 *    tab downloads: three.js, this folder, and `shared/lib/three/` (the
 *    sprite billboard, F3D-2, and the model library, doc 44 §13). The doc
 *    measured the spike's chunk at 145,785 B gzip; the view has to stay
 *    under 150 KB. The model library's loaders are its dynamic imports, a
 *    chunk of their own that the view does not download until a shipped
 *    model is asked for, so they are not counted here
 *    (`pmd-model-library-chunk.spec.ts` holds them).
 * 2. **Nothing else imports three.** A stray `import * as THREE` in a shared
 *    file would put the renderer in the main chunk for every player; the
 *    `@defer` in the pond overlay is the only door, so this folder and
 *    `shared/lib/three/` are the only places allowed to hold the key — and
 *    the lib, in turn, only opens for this folder.
 *
 * esbuild is borrowed from `@angular/build`, the builder these specs run
 * under, so the measurement uses the same bundler version the build does.
 * The bundler's measure of gzip is level 9, as the doc's was.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'src/app/features/fishing/view-3d')))!;
const FEATURE_DIR = join(APP_ROOT, 'src/app/features/fishing/view-3d');
const HOME_FEATURE_DIR = join(APP_ROOT, 'src/app/features/home/view-3d/home');
/**
 * Every lazy 3D feature: the only folders outside the lib that may hold
 * three. `camp-3d` is the camp's view (ticket #3303): three.js too, so it
 * is lazy like the others and never reaches the main chunk; its one door
 * is the camp walk host's @defer (`camp-3d-chunk.spec.ts`).
 */
const LAZY_3D_DIRS = [
    FEATURE_DIR,
    HOME_FEATURE_DIR,
    join(APP_ROOT, 'src/app/features/colosseum/view-3d'),
    join(APP_ROOT, 'src/app/features/home/view-3d/camp'),
    // The Dev tools model viewer's stage: only ever the dialog's dynamic
    // import, made when a row is chosen (`model-viewer-chunk.spec.ts`).
    join(APP_ROOT, 'src/app/features/dev-tools/lib/model-viewer'),
    // The furnished rooms, the same way (`pack-room-chunk.spec.ts`).
    join(APP_ROOT, 'src/app/features/home/view-3d/rooms'),
];
/**
 * Main-chunk capability gates: each may read `three-view-capability` (which
 * imports nothing) and nothing else from the lib. The lake's lives in its
 * feature folder; the home's in `features/home/services`, because the home
 * chunk's `@defer` is the only import of `features/home/view-3d/home` (ticket #1583).
 * The Colosseum's is its view service (`colosseum-3d-chunk.spec.ts`). The
 * video settings store reads `prefersReducedData` from it, so Auto stands at
 * Low while the browser asks to save data (owner, 2026-11-19). The item
 * icons' picture service reads it before it `import()`s its drawing studio.
 */
const MAIN_CHUNK_GATES = [
    join(APP_ROOT, 'src/app/features/home/services/home-3d-capability.ts'),
    join(APP_ROOT, 'src/app/features/colosseum/services/colosseum-3d-view.service.ts'),
    join(APP_ROOT, 'src/app/core/services/graphics/graphics-settings.service.ts'),
    join(APP_ROOT, 'src/app/shared/components/item-icon/model-picture.service.ts'),
];
/**
 * Spec-only helpers (`src/testing`): bundled into no chunk, so a fixture there
 * may build a real three.js piece (the camp view's harness hands its fake
 * scene a real `StageSetCamera`).
 */
const SPEC_HELPERS_DIR = join(APP_ROOT, 'src/testing');
/** The three.js half of the shared lib (F3D-2): lazy with the view, never main. */
const THREE_LIB_DIR = join(APP_ROOT, 'src/app/shared/lib/three');
const ENTRY = join(FEATURE_DIR, 'lakeside-view.component.ts');

/** Doc 44 §9.1 measured 145,785 B gzip for three + the spike. */
const MAX_GZIP_BYTES = 150 * 1024;
/** Doc 44 §8.5: warn at 700 KB raw. */
const MAX_RAW_BYTES = 700 * 1024;

/**
 * Bundle in a plain Node child: esbuild refuses to load under jsdom (its
 * TextEncoder invariant fails across realms), and a child is also the
 * honest environment for a build step. It prints `{ raw, gzip }` in bytes.
 */
const BUNDLE_SCRIPT = String.raw`
const { createRequire } = require('node:module');
const { join, sep } = require('node:path');
const { gzipSync } = require('node:zlib');
const { APP_ROOT, FEATURE_DIR, THREE_LIB_DIR, ENTRY } = process.env;
const fromApp = createRequire(join(APP_ROOT, 'package.json'));
const esbuild = createRequire(fromApp.resolve('@angular/build/package.json'))('esbuild');
esbuild.build({
    entryPoints: [ENTRY],
    bundle: true,
    write: false,
    minify: true,
    treeShaking: true,
    metafile: true,
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    logLevel: 'silent',
    tsconfig: join(APP_ROOT, 'tsconfig.app.json'),
    plugins: [{
        name: 'main-chunk-is-external',
        setup(build) {
            build.onResolve({ filter: /.*/ }, args => {
                if (args.kind === 'entry-point') return undefined;
                // A dynamic import is a chunk of its own: the model library's
                // GLTF, Draco and KTX2 loaders, fetched only for a shipped model
                // and measured by pmd-model-library-chunk.spec.ts.
                if (args.kind === 'dynamic-import') return { path: args.path, external: true };
                if (args.path === 'three' || args.path.startsWith('three/')) return undefined;
                if (!args.path.startsWith('.')) return { path: args.path, external: true };
                const resolved = join(args.resolveDir, args.path);
                if (resolved.startsWith(FEATURE_DIR + sep)) return undefined;
                if (resolved.startsWith(THREE_LIB_DIR + sep)) return undefined;
                return { path: args.path, external: true };
            });
        },
    }],
}).then(result => {
    const bytes = result.outputFiles[0].contents;
    const inputs = Object.keys(result.metafile.inputs);
    process.stdout.write(JSON.stringify({ raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length, inputs }));
}, error => {
    process.stderr.write(String(error));
    process.exit(1);
});
`;

/**
 * Only this folder, the three lib and three itself are the chunk's own; everything else resolves
 * to the main chunk and is marked external, so it is not counted.
 */
function measureLakesideChunk(): { raw: number; gzip: number; inputs: string[] } {
    const out = execFileSync(process.execPath, ['-e', BUNDLE_SCRIPT], {
        env: { ...process.env, APP_ROOT, FEATURE_DIR, THREE_LIB_DIR, ENTRY },
        encoding: 'utf-8',
        timeout: 60_000,
    });
    return JSON.parse(out) as { raw: number; gzip: number; inputs: string[] };
}

function sourceFiles(dir: string): readonly string[] {
    return appSourceFiles(dir, { extensions: ['.ts'] });
}

describe('Lakeside 3D lazy chunk (doc 44 §8)', () => {
    it('three.js plus the lakeside view stays under the measured 150 KB gzip', () => {
        const { raw, gzip, inputs } = measureLakesideChunk();
        // The probe's own half (`lakeside-probe.ts`: doc 79's look switches and the capture pins) is its dynamic import, a chunk no player fetches.
        expect(inputs.some(input => input.endsWith('lakeside-scene.ts'))).toBe(true);
        expect(inputs.filter(input => /look-switches\.ts|lakeside-probe\.ts/.test(input))).toEqual([]);
        // Sanity: three really is in there, so a broken plugin cannot pass
        // by measuring an empty file.
        expect(raw).toBeGreaterThan(200 * 1024);
        expect(raw).toBeLessThan(MAX_RAW_BYTES);
        expect(gzip).toBeLessThan(MAX_GZIP_BYTES);
    }, 60_000);

    it('only the lazy 3D features and shared/lib/three import three', () => {
        const appDir = join(APP_ROOT, 'src');
        const importsThree = /from\s+['"]three(?:\/[^'"]*)?['"]|import\(\s*['"]three/;
        const offenders = sourceFiles(appDir)
            .filter(path => !LAZY_3D_DIRS.some(dir => path.startsWith(dir + sep)) && !path.startsWith(THREE_LIB_DIR + sep))
            .filter(path => !path.startsWith(SPEC_HELPERS_DIR + sep))
            .filter(path => importsThree.test(appSourceText(path)))
            .map(path => relative(APP_ROOT, path));
        expect(offenders).toEqual([]);
    });

    it('shared/lib/three is reached only from lazy 3D features', () => {
        const appDir = join(APP_ROOT, 'src');
        const importsLib = /from\s+['"][^'"]*\/lib\/three\/[^'"]*['"]|import\(\s*['"][^'"]*\/lib\/three\//;
        const offenders = sourceFiles(appDir)
            .filter(path => !LAZY_3D_DIRS.some(dir => path.startsWith(dir + sep)) && !path.startsWith(THREE_LIB_DIR + sep))
            .filter(path => !path.startsWith(SPEC_HELPERS_DIR + sep))
            .filter(path => !MAIN_CHUNK_GATES.includes(path))
            // The names of the three lights: a list of words, checked below.
            .filter(path => importsLib.test(appSourceText(path).replaceAll(/^import .*\/lib\/three\/stage-time';$/gm, '')))
            .map(path => relative(APP_ROOT, path));
        expect(offenders).toEqual([]);
    });

    it('the one lib file the main chunk reads, the capability gate, imports nothing', () => {
        // The pond overlay (main) reads `lakeside-capability`, which reads
        // `three-view-capability` — so that file lands in the main chunk,
        // and anything it imported would land there with it.
        const gate = readFileSync(join(THREE_LIB_DIR, 'three-view-capability.ts'), 'utf-8');
        expect(gate).not.toMatch(/^\s*import\b/m);
        expect(readFileSync(join(THREE_LIB_DIR, 'stage-time.ts'), 'utf-8')).not.toMatch(/^\s*import\b/m);
        const lakeGate = readFileSync(join(FEATURE_DIR, 'lakeside-capability.ts'), 'utf-8');
        const libImports = [...lakeGate.matchAll(/from\s+['"]([^'"]*\/lib\/three\/[^'"]*)['"]/g)].map(m => m[1]);
        expect(libImports).toEqual(['../../../shared/lib/three/three-view-capability']);
        for (const gate of MAIN_CHUNK_GATES) {
            const source = readFileSync(gate, 'utf-8');
            // A type is erased, and an `import()` is its own chunk: what is left loads with the gate.
            const imports = [...source.matchAll(/^import (?!type )[^;]*from\s+['"][^'"]*\/lib\/three\/([^'"]*)['"]/gm)].map(m => m[1]);
            expect(imports, relative(APP_ROOT, gate)).toEqual(['three-view-capability']);
        }
    });

    it('the view is imported by the pond overlay alone, which keeps it inside @defer', () => {
        const appDir = join(APP_ROOT, 'src');
        const importers = sourceFiles(appDir)
            .filter(path => dirname(path) !== FEATURE_DIR)
            .filter(path => /view-3d\/lakeside-(view\.component|scene|shaders)['"]/.test(appSourceText(path)))
            .map(path => relative(APP_ROOT, path));
        expect(importers).toEqual([
            join('src', 'app', 'features', 'fishing', 'ui', 'pond', 'pond-overlay.component.ts'),
        ]);
        const pond = readFileSync(join(APP_ROOT, importers[0]), 'utf-8');
        // Used in the template only inside the defer block: a second use
        // outside it would make the compiler import it eagerly.
        const uses = pond.match(/<app-lakeside-view\b/g) ?? [];
        expect(uses.length).toBe(1);
        expect(pond.indexOf('@defer')).toBeGreaterThan(-1);
        expect(pond.indexOf('@defer')).toBeLessThan(pond.indexOf('<app-lakeside-view'));
    });
});
