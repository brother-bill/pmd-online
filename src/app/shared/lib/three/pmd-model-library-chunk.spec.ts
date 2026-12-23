import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../../testing/app-sources';
import { describe, expect, it } from 'vitest';

/**
 * GLTFLoader, DRACOLoader, KTX2Loader and the meshopt decoder are lazy
 * chunks of their own (#3303 step 5; KTX2 since #3531, for the tiers'
 * compressed textures; meshopt since 2026-12-20, for their vertices),
 * fetched the first time a view asks `PmdModelLibrary` for a SHIPPED model
 * and never for a view whose models are all placeholders.
 *
 * 1. **Only ever dynamic imports.** A static import anywhere would pull
 *    them into whichever 3D chunk holds the importer.
 * 2. **The split chunks' size.** The library is bundled the way the app
 *    build does it (esbuild, minified, ES2022) with code splitting on, and
 *    with three itself and the app external: the 3D view's chunk already
 *    carries three, so what is measured is what the first shipped model
 *    downloads on top of it. Measured 16,790 B gzip on 2026-11-02 for
 *    GLTFLoader and DRACOLoader (13,764 and 3,026, three 0.185.1), and
 *    41,092 B with KTX2Loader added the same day (its zstd decoder and
 *    worker pool); 49,032 B on 2026-12-20 with the meshopt decoder, whose
 *    WebAssembly is inside its script. Neither of the other decoders is in it: Draco's and Basis's are the
 *    app's own `/draco/` and `/basis/` assets.
 */

/** The loaders' chunks together, gzip level 9: the measure rounded up to the next 5 KB. */
const MAX_LOADER_GZIP_BYTES = 50 * 1024;

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'src/app/shared/lib/three/pmd-model-library.ts')))!;
const LIBRARY = join(APP_ROOT, 'src/app/shared/lib/three/pmd-model-library.ts');
/** Where the four are imported: itself a lazy chunk of the library's. */
const PARSER = join(APP_ROOT, 'src/app/shared/lib/three/model-parser.ts');

/**
 * Bundle in a plain Node child, as the 3D chunk specs do: esbuild refuses to
 * load under jsdom. It prints each output file's role and sizes.
 */
const BUNDLE_SCRIPT = String.raw`
const { createRequire } = require('node:module');
const { join } = require('node:path');
const { gzipSync } = require('node:zlib');
const { APP_ROOT, LIBRARY } = process.env;
const fromApp = createRequire(join(APP_ROOT, 'package.json'));
const esbuild = createRequire(fromApp.resolve('@angular/build/package.json'))('esbuild');
esbuild.build({
    entryPoints: [LIBRARY], bundle: true, write: false, minify: true, treeShaking: true,
    splitting: true, outdir: join(APP_ROOT, 'dist-chunk-probe'), metafile: true,
    format: 'esm', target: 'es2022', platform: 'browser', logLevel: 'silent',
    tsconfig: join(APP_ROOT, 'tsconfig.app.json'),
    plugins: [{ name: 'only-the-loaders', setup(build) {
        build.onResolve({ filter: /.*/ }, args => {
            if (args.kind === 'entry-point') return undefined;
            if (args.path === 'three') return { path: args.path, external: true };
            if (args.path.startsWith('three/') || args.path === './model-parser') return undefined;
            if (args.importer.includes('node_modules')) return undefined;
            return { path: args.path, external: true };
        });
    }}],
}).then(result => {
    const outputs = result.metafile.outputs;
    process.stdout.write(JSON.stringify(result.outputFiles.map(file => {
        const key = Object.keys(outputs).find(name => file.path.endsWith(name));
        return {
            // Under splitting a dynamic import's target is an entry point too,
            // so the library's own chunk is the one whose entry is the library.
            entry: (outputs[key].entryPoint ?? '').endsWith('pmd-model-library.ts'),
            inputs: Object.keys(outputs[key].inputs),
            raw: file.contents.length,
            gzip: gzipSync(file.contents, { level: 9 }).length,
            text: Buffer.from(file.contents).toString('utf8'),
        };
    })));
}, error => { process.stderr.write(String(error)); process.exit(1); });
`;

interface Output {
    entry: boolean;
    inputs: string[];
    raw: number;
    gzip: number;
    text: string;
}

function sources(dir: string): readonly string[] {
    return appSourceFiles(dir, { extensions: ['.ts'] });
}

const LOADER = String.raw`three/(?:addons|examples/jsm)/(?:loaders/(?:GLTF|DRACO|KTX2)Loader|libs/meshopt_decoder\.module)(?:\.js)?`;

describe('PmdModelLibrary loader chunk', () => {
    it('GLTFLoader, DRACOLoader, KTX2Loader and the meshopt decoder are only ever dynamic imports, in the model parser alone', () => {
        const mentions = new RegExp(`['"]${LOADER}['"]`, 'g');
        const dynamic = new RegExp(`import\\(\\s*['"]${LOADER}['"]\\s*\\)`, 'g');
        const barrel = /['"]three\/(?:addons|examples\/jsm\/Addons(?:\.js)?)['"]/;
        const offenders: string[] = [];
        for (const path of sources(join(APP_ROOT, 'src'))) {
            const source = appSourceText(path);
            const all = source.match(mentions)?.length ?? 0;
            const lazy = source.match(dynamic)?.length ?? 0;
            const where = relative(APP_ROOT, path);
            if (all !== lazy) offenders.push(`${where}: a static import of a loader`);
            if (lazy && path !== PARSER) offenders.push(`${where}: loads a loader outside the model parser`);
            if (barrel.test(source)) offenders.push(`${where}: the three/addons barrel`);
        }
        expect(offenders).toEqual([]);
        expect(readFileSync(PARSER, 'utf-8').match(dynamic)).toHaveLength(4);
        // The parser itself is reached the same way.
        expect(readFileSync(LIBRARY, 'utf-8')).not.toMatch(/^import (?!type).*model-parser/m);
    });

    it('the loaders split off the library into their own chunk, under the gzip budget', () => {
        const outputs = JSON.parse(
            execFileSync(process.execPath, ['-e', BUNDLE_SCRIPT], {
                env: { ...process.env, APP_ROOT, LIBRARY },
                encoding: 'utf-8',
                timeout: 60_000,
                maxBuffer: 16 * 1024 * 1024,
            }),
        ) as Output[];
        const entry = outputs.filter(output => output.entry);
        const lazy = outputs.filter(output => !output.entry);
        expect(entry).toHaveLength(1);
        // The library's own chunk carries neither loader's code.
        expect(entry[0].inputs.some(input => /Loader\.js$|meshopt_decoder|model-parser/.test(input))).toBe(false);
        expect(entry[0].text).not.toContain('KHR_draco_mesh_compression');
        // Both loaders really are in the split chunks, so a broken plugin
        // cannot pass by measuring nothing.
        const lazyInputs = lazy.flatMap(output => output.inputs);
        expect(lazyInputs.some(input => input.endsWith('loaders/GLTFLoader.js'))).toBe(true);
        expect(lazyInputs.some(input => input.endsWith('loaders/DRACOLoader.js'))).toBe(true);
        expect(lazyInputs.some(input => input.endsWith('loaders/KTX2Loader.js'))).toBe(true);
        expect(lazyInputs.some(input => input.endsWith('libs/meshopt_decoder.module.js'))).toBe(true);
        // The color grades (#4820 part 2) are fetched with the first model file, never with the view.
        expect(entry[0].inputs.some(input => /material-grade|model-finish/.test(input))).toBe(false);
        const gzip = lazy.reduce((sum, output) => sum + output.gzip, 0);
        expect(gzip).toBeGreaterThan(8 * 1024);
        expect(gzip).toBeLessThan(MAX_LOADER_GZIP_BYTES);
    }, 60_000);
});
