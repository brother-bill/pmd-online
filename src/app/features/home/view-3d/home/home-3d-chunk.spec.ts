import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../../../testing/app-sources';
import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';

/**
 * The home's 3D view is a lazy chunk (ticket #1583, step 2), held by a spec
 * rather than by care — the lake's (`lakeside-chunk.spec.ts`) boundary, for
 * a second door:
 *
 * 1. **Its size.** Bundled as the app build does it, with everything the
 *    main chunk already carries marked external, so what is measured is
 *    what the first switch to 3D downloads: three.js, `shared/lib/three`,
 *    this folder and what it takes from the camp's (the flower dressing
 *    and the garden's marks, which the room's beds share with the camp's).
 *    Budget: `HOME_3D.maxGzipBytes`, 175 KB gzip. The look switches
 *    (`look-switches.ts`, doc 79) and the probe's half that reaches them
 *    (`home-3d-probe.ts`) are the e2e probe's dynamic import, a chunk of
 *    their own that no player fetches, so they are left out and held out.
 *    So is the hover outline (`object-outline-rings.ts`, 2026-11-25), the
 *    view's `loadOutline`, asked for at the room's first draw. So is the
 *    post chain (`stage-post.ts` and three's postprocessing addons, #4819),
 *    the view's `loadPost`, asked for only where a setting wants AO
 *    (`home3dPostWanted`): Low, Medium and the software row never fetch it.
 *    So are the emotes' particles and the sheets' player under them
 *    (`home-3d-emote-particles.ts`, `particle-sheet-player.ts`, 2026-11-29,
 *    to pay for the actors' eased size), the scene's `loadEmotes`, asked for
 *    by the first frame with an effect or the first wet bed's sparkle. So
 *    are the sprites' own shadows (`pmd-actor-sun-shadows.ts`), which only
 *    a dressed set (`Home3dScene.dress`, the Dev tools) asks for.
 * 2. **Its two doors.** Only the editor and walk hosts import the view,
 *    each inside @defer so three.js stays out of the main chunk. The
 *    camp's 3D view (`features/home/view-3d/camp`, ticket #3303) is three.js too and
 *    builds on this folder's pieces, so it may import them; its own door,
 *    the camp walk host, is held the same way (`camp-3d-chunk.spec.ts`).
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'src/app/features/home/view-3d/home')))!;
const FEATURE_DIR = join(APP_ROOT, 'src/app/features/home/view-3d/home');
const CAMP_DIR = join(APP_ROOT, 'src/app/features/home/view-3d/camp');
const THREE_LIB_DIR = join(APP_ROOT, 'src/app/shared/lib/three');
const ENTRY = join(FEATURE_DIR, 'home-3d-view.component.ts');
const OVERLAY = join('src', 'app', 'features', 'home', 'ui', 'home-3d', 'home-3d-overlay.component.ts');

const WALK_HOST = join('src', 'app', 'features', 'home', 'ui', 'home-3d', 'home-3d-walk-host.component.ts');
/**
 * The Dev tools model viewer's stage fits a model as the room does
 * (`home3dStandModel`). It is a lazy chunk of its own, only ever the viewer
 * dialog's dynamic import (`model-viewer-chunk.spec.ts`), and mounts no view.
 */
const MODEL_VIEWER_STAGE = join('src', 'app', 'features', 'dev-tools', 'lib', 'model-viewer', 'model-viewer-stage.ts');
/** The Dev tools furnished rooms draw in the room's own scene, in a lazy chunk of their own (`pack-room-chunk.spec.ts`). */
const PACK_ROOM_STAGE = join('src', 'app', 'features', 'dev-tools', 'lib', 'pack-room', 'pack-room-stage.ts');
/** The furnished rooms' set, loaded by that stage: a type of the room's scene only. */
const PACK_ROOM_SET = join('src', 'app', 'features', 'dev-tools', 'lib', 'pack-room', 'pack-room-set.ts');
/** And how that set is lit: a type of the room's scene only, too. */
const PACK_ROOM_LOOK = join('src', 'app', 'features', 'dev-tools', 'lib', 'pack-room', 'pack-room-look.ts');
/**
 * Whiscash Pond's lake reads one pure helper of the room's input
 * (`home3dTriggersFree`, no three.js). The lake is a lazy chunk of its own,
 * the pond overlay's @defer (`lakeside-chunk.spec.ts`), so it is no door
 * into the main chunk.
 */
const LAKE_VIEW = join('src', 'app', 'features', 'fishing', 'view-3d', 'lakeside-view.component.ts');

const BUNDLE_SCRIPT = String.raw`
const { createRequire } = require('node:module');
const { join, sep } = require('node:path');
const { gzipSync } = require('node:zlib');
const { APP_ROOT, FEATURE_DIR, CAMP_DIR, THREE_LIB_DIR, ENTRY } = process.env;
const fromApp = createRequire(join(APP_ROOT, 'package.json'));
const esbuild = createRequire(fromApp.resolve('@angular/build/package.json'))('esbuild');
esbuild.build({
    entryPoints: [ENTRY], bundle: true, write: false, minify: true, treeShaking: true, metafile: true,
    format: 'esm', target: 'es2022', platform: 'browser', logLevel: 'silent',
    tsconfig: join(APP_ROOT, 'tsconfig.app.json'),
    plugins: [{ name: 'main-chunk-is-external', setup(build) {
        build.onResolve({ filter: /.*/ }, args => {
            if (args.kind === 'entry-point') return undefined;
            // The probe's own half (doc 79's look switches, home-3d-probe.ts) and the models' color grades
            // (model-finish.ts and the parser, model-parser.ts, fetched with the first model file), the hover outline (object-outline-rings.ts, asked for at
            // the room's first draw) and the post chain (stage-post.ts, asked for where a setting wants AO) are dynamic
            // imports: chunks of their own, as the app build splits them. So are the emotes and the sheets' player
            // (home-3d-emote-particles.ts, asked for by the first frame with an effect or the first wet bed), and a dressed
            // set's sprite shadows (pmd-actor-sun-shadows.ts, asked for by the Dev tools' furnished rooms alone).
            if (args.kind === 'dynamic-import' && /look-switches$|\/home-3d-probe$|\/model-finish$|\/model-parser$|\/object-outline-rings$|\/stage-post$|\/home-3d-emote-particles$|\/pmd-actor-sun-shadows$/.test(args.path)) return { path: args.path, external: true };
            if (args.path === 'three' || args.path.startsWith('three/')) return undefined;
            if (!args.path.startsWith('.')) return { path: args.path, external: true };
            const resolved = join(args.resolveDir, args.path);
            if ([FEATURE_DIR, CAMP_DIR, THREE_LIB_DIR].some(dir => resolved.startsWith(dir + sep))) return undefined;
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
    it('keeps three.js and the home view under 175 KB gzip', () => {
        const measured = JSON.parse(
            execFileSync(process.execPath, ['-e', BUNDLE_SCRIPT], {
                env: { ...process.env, APP_ROOT, FEATURE_DIR, CAMP_DIR, THREE_LIB_DIR, ENTRY },
                encoding: 'utf-8',
                timeout: 60_000,
            }),
        ) as { raw: number; gzip: number; inputs: string[] };
        // Sanity: three really is in there, so a broken plugin cannot pass
        // by measuring an empty file.
        expect(measured.raw).toBeGreaterThan(200 * 1024);
        expect(HOME_3D.maxGzipBytes).toBe(175 * 1024);
        expect(measured.gzip).toBeLessThan(HOME_3D.maxGzipBytes);
        // The probe's own half (`home-3d-probe.ts`, doc 79's look switches) is its dynamic import, never in here.
        expect(measured.inputs.filter(input => /look-switches\.ts|home-3d-probe\.ts/.test(input))).toEqual([]);
        // The hover outline's hull and ring (`object-outline-rings.ts`) is its own chunk, asked for at the room's first draw
        // (`Home3dSceneOptions.loadOutline`); the room's marks read `object-outline.ts`, which holds no ring.
        expect(measured.inputs.filter(input => /object-outline-rings\.ts/.test(input))).toEqual([]);
        // The post chain (`stage-post.ts`, GTAO, bloom and the composer) is its own chunk, asked for only where a setting wants
        // AO (`home3dPostWanted`): the room's chunk carries neither the chain nor an addon of it.
        expect(measured.inputs.filter(input => /stage-post\.ts|postprocessing\//.test(input))).toEqual([]);
        // The emotes and the particle sheets' player (`Home3dScene.loadEmotes`) are their own chunk too.
        expect(measured.inputs.filter(input => /home-3d-emote-particles\.ts|particle-sheet-player\.ts/.test(input))).toEqual([]);
        // A dressed set's sprite shadows are the Dev tools' alone: no player's room fetches them.
        expect(measured.inputs.filter(input => /pmd-actor-sun-shadows\.ts/.test(input))).toEqual([]);
        expect(measured.inputs.some(input => input.endsWith('home-3d-scene.ts'))).toBe(true);
    }, 60_000);

    it('is imported only by the editor and walk hosts, inside @defer', () => {
        // `src/testing/` is spec support (the furniture fit audit stands the room's pieces), never in a bundle, as a spec is not.
        const importers = sources(join(APP_ROOT, 'src'))
            .filter(path => !path.startsWith(FEATURE_DIR + sep) && !path.startsWith(CAMP_DIR + sep))
            .filter(path => !path.startsWith(join(APP_ROOT, 'src', 'testing') + sep))
            .filter(path => /view-3d\/home\//.test(appSourceText(path)))
            .map(path => relative(APP_ROOT, path));
        expect(importers.sort()).toEqual([OVERLAY, WALK_HOST, MODEL_VIEWER_STAGE, PACK_ROOM_STAGE, PACK_ROOM_LOOK, PACK_ROOM_SET, LAKE_VIEW].sort());
        // The lake takes the room's input helpers and nothing else of the room.
        const lake = readFileSync(join(APP_ROOT, LAKE_VIEW), 'utf-8');
        expect(lake.match(/view-3d\/home\/[\w-]+/g)).toEqual(['view-3d/home/home-3d-input']);
        for (const site of [OVERLAY, WALK_HOST]) {
            const overlay = readFileSync(join(APP_ROOT, site), 'utf-8');
            // Used in the template only inside the defer block: a second use
            // outside it would make the compiler import it eagerly.
            expect(overlay.match(/<app-home-3d-view\b/g) ?? []).toHaveLength(1);
            expect(overlay.indexOf('@defer')).toBeGreaterThan(-1);
            expect(overlay.indexOf('@defer')).toBeLessThan(overlay.indexOf('<app-home-3d-view'));
        }
    });
});
