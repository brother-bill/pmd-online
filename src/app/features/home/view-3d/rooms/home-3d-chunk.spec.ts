import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../../../testing/app-sources';
import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';

/**
 * The furnished rooms' renderer (`Home3dScene`) and the 3D files the rooms
 * and the camp share (`view-3d/shared`) stay out of the main chunk, held by a
 * spec rather than by care:
 *
 * 1. **Its size.** Bundled as the app build does it, with everything the
 *    main chunk already carries marked external: three.js,
 *    `shared/lib/three`, the scene and what it takes of the shared folder.
 *    Budget: `HOME_3D.maxGzipBytes`. What the scene asks for on demand is a
 *    chunk of its own, left out and held out: the hover outline
 *    (`object-outline-rings.ts`), the post chain (`stage-post.ts` and three's
 *    postprocessing addons, #4819) and the sprites' own shadows
 *    (`pmd-actor-sun-shadows.ts`).
 * 2. **Its doors.** Each file outside `view-3d` that imports from the shared
 *    folder is a lazy chunk's own, named below with why. The camp's 3D view
 *    (`view-3d/camp`) builds on it too, and its own door is held the same way
 *    (`camp-3d-chunk.spec.ts`); the rooms' is `pack-room-chunk.spec.ts`'s.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'src/app/features/home/view-3d/rooms')))!;
const VIEW_3D_DIR = join(APP_ROOT, 'src/app/features/home/view-3d');
const SHARED_DIR = join(VIEW_3D_DIR, 'shared');
const THREE_LIB_DIR = join(APP_ROOT, 'src/app/shared/lib/three');
const ENTRY = join(VIEW_3D_DIR, 'rooms/home-3d-scene.ts');

/**
 * The Dev tools model viewer's stage fits a model as the camp does
 * (`home3dStandModel`). It is a lazy chunk of its own, only ever the viewer
 * dialog's dynamic import (`model-viewer-chunk.spec.ts`), and mounts no view.
 */
const MODEL_VIEWER_STAGE = join('src', 'app', 'features', 'dev-tools', 'lib', 'model-viewer', 'model-viewer-stage.ts');
/**
 * Whiscash Pond's lake reads one pure helper of the pointer input
 * (`home3dTriggersFree`, no three.js). The lake is a lazy chunk of its own,
 * the pond overlay's @defer (`lakeside-chunk.spec.ts`), so it is no door
 * into the main chunk.
 */
const LAKE_VIEW = join('src', 'app', 'features', 'fishing', 'view-3d', 'lakeside-view.component.ts');

const BUNDLE_SCRIPT = String.raw`
const { createRequire } = require('node:module');
const { join, sep } = require('node:path');
const { gzipSync } = require('node:zlib');
const { APP_ROOT, SHARED_DIR, THREE_LIB_DIR, ENTRY } = process.env;
const fromApp = createRequire(join(APP_ROOT, 'package.json'));
const esbuild = createRequire(fromApp.resolve('@angular/build/package.json'))('esbuild');
esbuild.build({
    entryPoints: [ENTRY], bundle: true, write: false, minify: true, treeShaking: true, metafile: true,
    format: 'esm', target: 'es2022', platform: 'browser', logLevel: 'silent',
    tsconfig: join(APP_ROOT, 'tsconfig.app.json'),
    plugins: [{ name: 'main-chunk-is-external', setup(build) {
        build.onResolve({ filter: /.*/ }, args => {
            if (args.kind === 'entry-point') return undefined;
            // A dynamic import is a chunk of its own, as the app build splits it.
            if (args.kind === 'dynamic-import') return { path: args.path, external: true };
            if (args.path === 'three' || args.path.startsWith('three/')) return undefined;
            if (!args.path.startsWith('.')) return { path: args.path, external: true };
            const resolved = join(args.resolveDir, args.path);
            if ([SHARED_DIR, THREE_LIB_DIR].some(dir => resolved.startsWith(dir + sep))) return undefined;
            return { path: args.path, external: true };
        });
    }}],
}).then(result => {
    const bytes = result.outputFiles[0].contents;
    const inputs = Object.keys(result.metafile.inputs);
    process.stdout.write(JSON.stringify({ raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length, inputs }));
}, error => { process.stderr.write(String(error)); process.exit(1); });
`;

function sources(dir: string): readonly string[] {
    return appSourceFiles(dir, { extensions: ['.ts'] });
}

describe('Home 3D lazy chunk (ticket #1583)', () => {
    it('keeps three.js and the rooms\' renderer within its budget', () => {
        const measured = JSON.parse(
            execFileSync(process.execPath, ['-e', BUNDLE_SCRIPT], {
                env: { ...process.env, APP_ROOT, SHARED_DIR, THREE_LIB_DIR, ENTRY },
                encoding: 'utf-8',
                timeout: 60_000,
            }),
        ) as { raw: number; gzip: number; inputs: string[] };
        // Sanity: three really is in there, so a broken plugin cannot pass
        // by measuring an empty file.
        expect(measured.raw).toBeGreaterThan(200 * 1024);
        expect(measured.inputs.some(input => input.endsWith('home-3d-scene.ts'))).toBe(true);
        expect(measured.gzip).toBeLessThanOrEqual(HOME_3D.maxGzipBytes);
        // The budget is the measure rounded up to the next 5 KB, not a ceiling left behind: record the new one.
        expect(HOME_3D.maxGzipBytes % (5 * 1024)).toBe(0);
        expect(measured.gzip, `measured ${measured.gzip} B: HOME_3D.maxGzipBytes is a stale 5 KB step`).toBeGreaterThan(HOME_3D.maxGzipBytes - 5 * 1024);
        // On demand alone: the look switches (doc 79, the probes'), the hover outline's hull and ring, the post chain and its
        // addons, and the sprites' own shadows.
        expect(measured.inputs.filter(input => /look-switches\.ts|object-outline-rings\.ts|stage-post\.ts|postprocessing\/|pmd-actor-sun-shadows\.ts/.test(input))).toEqual([]);
        // A set brings its own walls, furniture and lamps: the scene carries no placed piece, model or lamp of the camp's.
        expect(measured.inputs.filter(input => /home-3d-(piece-mesh|models|lamps|house|strip|decal|box)\.ts|pmd-model-library\.ts/.test(input))).toEqual([]);
    }, 60_000);

    it('is imported only by chunks that are lazy themselves', () => {
        // `src/testing/` is spec support (the furniture fit audit stands the shared pieces), never in a bundle, as a spec is not.
        const importersOf = (pattern: RegExp) => sources(join(APP_ROOT, 'src'))
            .filter(path => !path.startsWith(join(APP_ROOT, 'src', 'testing') + sep))
            .filter(path => pattern.test(appSourceText(path)))
            .map(path => relative(APP_ROOT, path))
            .sort();
        expect(importersOf(/view-3d\/shared\//)).toEqual([MODEL_VIEWER_STAGE, LAKE_VIEW].sort());
        // The lake takes the input helpers and nothing else.
        const lake = readFileSync(join(APP_ROOT, LAKE_VIEW), 'utf-8');
        expect(lake.match(/view-3d\/shared\/[\w-]+/g)).toEqual(['view-3d/shared/home-3d-input']);
        // The renderer itself is the rooms' alone.
        const rooms = (name: string) => relative(APP_ROOT, join(VIEW_3D_DIR, 'rooms', name));
        expect(importersOf(/from '[^']*\/home-3d-scene'/)).toEqual([rooms('pack-room-look.ts'), rooms('pack-room-set.ts'), rooms('pack-room-stage.ts')]);
    });
});
