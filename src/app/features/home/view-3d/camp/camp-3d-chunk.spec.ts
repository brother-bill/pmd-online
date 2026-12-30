import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../../../testing/app-sources';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';

/**
 * The camp's 3D view is a lazy chunk (ticket #3303, B3D-10), held by a spec
 * rather than by care — the home's and the lake's boundary
 * (`home-3d-chunk.spec.ts`, `lakeside-chunk.spec.ts`), for a third door:
 *
 * 1. **Its size.** Bundled as the app build does it, with everything the
 *    main chunk already carries marked external, so what is measured is
 *    what the first switch to 3D on a camp downloads: three.js,
 *    `shared/lib/three`, the home pieces the camp builds on and this
 *    folder. The post chain (`camp-3d-post.ts` over the shared
 *    `stage-post.ts` and three's postprocessing addons, loaded the first
 *    time a setting asks for AO or bloom) is its own chunk, a dynamic
 *    import, so it is left out, and so is the yard editor's layer (`camp-3d-editor.ts`
 *    with the room's cursor and see-through, loaded after the camp's first
 *    drawn frame or at the editor's first call): the walk's first paint
 *    needs neither. The blade lawn (`camp-3d-blade-grass.ts`, a camp
 *    whose biome grows blades asks for it at build) is a chunk of its own
 *    too: every camp with grass grows blades since 2026-11-23, and the
 *    tufts stay behind in this chunk for a biome row without them. So is
 *    its ground cover (`camp-3d-ground-cover.ts`, #4818: clover, ferns,
 *    specks and litter on the lawn's own ground reading), asked for with
 *    the lawn where the camp's row is on. So are
 *    the wild flowers (`camp-3d-wild-flowers.ts`, asked for the first time
 *    a setting shows them: never on Low or the software row), and the
 *    fires' particles (`camp-3d-vfx.ts`, the flames, embers and smoke column,
 *    asked for the first time a setting lights a standing fire; the
 *    fire's light and glow stay here in `camp-3d-fire-host.ts`, so the
 *    scene's light count never waits on a chunk). So are the Spring's moving
 *    falls (`camp-3d-falls.ts`: their sheets, mist and foam), asked for only
 *    where a ledge with painted falls stands and a setting draws them; the
 *    camp chunk carries their loader, never their geometry or shaders.
 *    So is the Snow's falling snow (`camp-3d-snowfall.ts`), asked for only
 *    by the Snow's biome (2026-11-25, to pay for the camp's haze and height
 *    mist, `camp-3d-atmosphere.config.ts`), and the Cliff's cloud sea
 *    (`camp-3d-clouds.ts`), asked for only under a drop, its first frame
 *    worth showing waiting for it (2026-11-29, to pay for the actors' eased
 *    size, `TexelScaleEase`). So is the watered beds' sparkle player
 *    (`particle-sheet-player.ts` and the flipbook under it), asked for the
 *    first time a bed is wet (`Camp3dGardenMarks`): the camp names a
 *    sheet's picture through `particle-sheet-path.ts` alone. The editor's chunk also
 *    carries the hover outline (`object-outline-rings.ts`) and the dig
 *    target, the watering and the emote particles (`camp-3d-effects.ts`,
 *    `home-3d-emote-particles.ts`): the camp builds them from it once it
 *    lands, after the first drawn frame (2026-11-25, the headroom ticket).
 *    So are a click's picks, which no frame draws: the ground march
 *    (`camp-3d-walk-pick.ts`), a way off the camp's wider hit
 *    (`camp-3d-exit-hit.ts`) and the pointing hand (`camp-3d-walk-hover.ts`),
 *    2026-12-06; the chunk is asked for on the first drawn frame, while
 *    the camp's curtain is still down.
 *    So is the cover's clump layout
 *    (`camp-3d-clumps.ts`, #4818): they ride the
 *    bushes' and shrubs' builds' chunk (`camp-3d-crowns.ts`, loaded beside
 *    the heightmap and handed to `CampFoliage` as `crowns`), and the wild
 *    flowers' keep-out (`campFlowerKeepOut`)
 *    lives in the flowers' own chunk; the camp chunk carries neither.
 *    Budget: `CAMP_3D.maxGzipBytes`, the measure rounded up to the next 5 KB (held both ways, so it stays a measure), never above
 *    175 KB.
 * 2. **No model loader.** The props ask `PmdModelLibrary` for their model
 *    slots (#3303 steps 5 and 6), so the library itself is in the chunk,
 *    but GLTFLoader and DRACOLoader are its dynamic imports, a chunk of
 *    their own fetched only for a shipped slot
 *    (`pmd-model-library-chunk.spec.ts`); neither may be in this one.
 * 3. **Two doors.** Only the camp's walk host and the docked editor's
 *    full view (`Home3dOverlayComponent`, the yard over the camp, doc 77
 *    A5) import the view, each inside @defer, so three.js stays out of the
 *    main chunk. The lake reads the camp's camera input alone, from its
 *    own lazy chunk.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'src/app/features/home/view-3d/camp')))!;
const FEATURE_DIR = join(APP_ROOT, 'src/app/features/home/view-3d/camp');
const HOME_DIR = join(APP_ROOT, 'src/app/features/home/view-3d/home');
const THREE_LIB_DIR = join(APP_ROOT, 'src/app/shared/lib/three');
const ENTRY = join(FEATURE_DIR, 'camp-3d-view.component.ts');
const HOST = join('src', 'app', 'features', 'home', 'ui', 'camp-3d', 'camp-3d-walk-host.component.ts');
/** The docked editor's full view: the yard edited over the camp (doc 77 §2.1, A5). */
const OVERLAY = join('src', 'app', 'features', 'home', 'ui', 'home-3d', 'home-3d-overlay.component.ts');
/**
 * The Dev tools model viewer's stage reads the camp's lights and look. It is
 * a lazy chunk of its own, only ever the viewer dialog's dynamic import
 * (`model-viewer-chunk.spec.ts`), so it is no door into the main chunk.
 */
const MODEL_VIEWER_STAGE = join('src', 'app', 'features', 'dev-tools', 'lib', 'model-viewer', 'model-viewer-stage.ts');
/**
 * Whiscash Pond's lake drives its camera with the camp's input
 * (`camp-3d-input.ts`: no three.js, and none of the camp's scene). The lake
 * is a lazy chunk of its own, the pond overlay's @defer
 * (`lakeside-chunk.spec.ts`), so it is no door into the main chunk either.
 */
const LAKE_VIEW = join('src', 'app', 'features', 'fishing', 'view-3d', 'lakeside-view.component.ts');
/**
 * The lake's near bank grass (`lakeside-grass.ts`, 2026-11-23) grows the
 * camp's tufts: it takes the tuft builder and the grass material, both
 * plain three.js with none of the camp's scene, inside the lake's own lazy
 * chunk.
 */
const LAKE_GRASS = join('src', 'app', 'features', 'fishing', 'view-3d', 'lakeside-grass.ts');

/** The camp's season (`camp-3d-season.ts`), a chunk of its own: its loader is a dynamic import and a type. */
const SEASON_LOADER = join('src', 'app', 'features', 'home', 'lib', 'camp-season-load.ts');
/** A camp's layout reads its noise function alone: plain numbers, no three.js. */
const LAYOUT = 'src/app/features/home/config/camp-layout.ts';
const YARD_PIECES = 'src/app/features/home/services/yard-pieces.service.ts';
/** The Guild's banner at the gate (`camp-gate-banner.ts`), a chunk of its own: a dynamic import and a type. */
const GATE_BANNER = 'src/app/features/home/services/gate-banner.service.ts';

const BUNDLE_SCRIPT = String.raw`
const { createRequire } = require('node:module');
const { join, sep } = require('node:path');
const { gzipSync } = require('node:zlib');
const { APP_ROOT, FEATURE_DIR, HOME_DIR, THREE_LIB_DIR, ENTRY } = process.env;
const fromApp = createRequire(join(APP_ROOT, 'package.json'));
const esbuild = createRequire(fromApp.resolve('@angular/build/package.json'))('esbuild');
const own = [FEATURE_DIR, HOME_DIR, THREE_LIB_DIR];
esbuild.build({
    entryPoints: [ENTRY], bundle: true, write: false, minify: true, treeShaking: true, metafile: true,
    format: 'esm', target: 'es2022', platform: 'browser', logLevel: 'silent',
    // The production build extracts licenses (Angular's extractLicenses, on by default) into
    // 3rdpartylicenses.txt, so three's banner is not in the chunk it ships.
    legalComments: 'none',
    tsconfig: join(APP_ROOT, 'tsconfig.app.json'),
    plugins: [{ name: 'main-chunk-is-external', setup(build) {
        build.onResolve({ filter: /.*/ }, args => {
            if (args.kind === 'entry-point') return undefined;
            // A dynamic import is a chunk of its own (the post chain).
            if (args.kind === 'dynamic-import') return { path: args.path, external: true };
            if (args.path === 'three' || args.path.startsWith('three/')) return undefined;
            if (!args.path.startsWith('.')) return { path: args.path, external: true };
            const resolved = join(args.resolveDir, args.path);
            if (own.some(dir => resolved.startsWith(dir + sep))) return undefined;
            return { path: args.path, external: true };
        });
    }}],
}).then(result => {
    const bytes = result.outputFiles[0].contents;
    const inputs = Object.keys(result.metafile.inputs);
    // The fire's shader words: in the effects chunk's source only (camp-3d-vfx.ts, camp-3d-flame.ts, camp-3d-smoke.ts).
    const text = Buffer.from(bytes).toString('utf-8');
    const shaders = ['uAxisU', 'alphaAt', 'uSpread', 'uRise', 'vLife', 'flameFbm', 'uErosion', 'smokeFbm', 'uMeander', 'fallsNoise', 'fallFlow', 'vPuff'].filter(word => text.includes(word));
    process.stdout.write(JSON.stringify({ raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length, inputs, shaders }));
}, error => { process.stderr.write(String(error)); process.exit(1); });
`;

function sources(dir: string): readonly string[] {
    return appSourceFiles(dir, { extensions: ['.ts'] });
}

describe('Camp 3D lazy chunk (ticket #3303, B3D-10)', () => {
    const measured = (): { raw: number; gzip: number; inputs: string[]; shaders: string[] } =>
        JSON.parse(
            execFileSync(process.execPath, ['-e', BUNDLE_SCRIPT], {
                env: { ...process.env, APP_ROOT, FEATURE_DIR, HOME_DIR, THREE_LIB_DIR, ENTRY },
                encoding: 'utf-8',
                timeout: 60_000,
            }),
        ) as { raw: number; gzip: number; inputs: string[]; shaders: string[] };

    it('keeps three.js and the camp view within its measured budget, and carries no model loader', () => {
        const { raw, gzip, inputs, shaders } = measured();
        // Sanity: three and the scene really are in there, so a broken
        // plugin cannot pass by measuring an empty file.
        expect(raw).toBeGreaterThan(200 * 1024);
        expect(inputs.some(input => input.endsWith('camp-3d-scene.ts'))).toBe(true);
        expect(CAMP_3D.maxGzipBytes % (5 * 1024)).toBe(0);
        expect(CAMP_3D.maxGzipBytes).toBeLessThanOrEqual(175 * 1024);
        expect(gzip).toBeLessThanOrEqual(CAMP_3D.maxGzipBytes);
        // The budget is the measure rounded up, not a ceiling left behind: record the new one.
        expect(gzip, `measured ${gzip} B: CAMP_3D.maxGzipBytes is a stale 5 KB step`).toBeGreaterThan(CAMP_3D.maxGzipBytes - 5 * 1024);
        expect(inputs.some(input => input.endsWith('pmd-model-library.ts'))).toBe(true);
        const loaders = inputs.filter(input => /GLTFLoader|DRACOLoader|camp-3d-post\.ts/.test(input));
        expect(loaders).toEqual([]);
        // The post chain the camp shares with the room (`stage-post.ts`) and its addons ride the post's chunk, never this one.
        expect(inputs.filter(input => /stage-post\.ts|postprocessing\//.test(input))).toEqual([]);
        // The yard editor's layer is its own chunk too (`Camp3dScene.loadEditor`), and the room's cursor with it.
        const editor = inputs.filter(input => /camp-3d-editor\.ts|home-3d-cursor\.ts|home-3d-see-through\.ts/.test(input));
        expect(editor).toEqual([]);
        // …and a click's picks with it (`Camp3dScene.walkPick`): the ground march, the exit's wider hit and the pointing hand.
        expect(inputs.filter(input => /camp-3d-walk-pick\.ts|camp-3d-exit-hit\.ts|camp-3d-walk-hover\.ts/.test(input))).toEqual([]);
        // So is the Forest's blade lawn (`Camp3dScene.loadBladeGrass`, its builder and shader), asked for at build.
        expect(inputs.filter(input => /camp-3d-blade-grass\.ts/.test(input))).toEqual([]);
        // …and its ground cover (`Camp3dScene.loadGroundCover`: clover, ferns, specks and litter), asked for with the lawn.
        expect(inputs.filter(input => /camp-3d-ground-cover\.ts/.test(input))).toEqual([]);
        // And the wild flowers' scatter and draws (`Camp3dScene.loadWildFlowers`), asked for when a setting first shows them:
        // only their small host (`camp-3d-wild-flower-host.ts`) is in here.
        expect(inputs.filter(input => /camp-3d-wild-flowers\.ts/.test(input))).toEqual([]);
        expect(inputs.some(input => input.endsWith('camp-3d-wild-flower-host.ts'))).toBe(true);
        // And the fires' flame and particles (`Camp3dScene.loadVfx`: the flame, embers and smoke, and their shaders), asked
        // for when a setting first lights a standing fire: only the fire's light, glow and flicker (`camp-3d-fire-host.ts`) are in here.
        expect(inputs.filter(input => /camp-3d-vfx\.ts|camp-3d-flame\.ts|camp-3d-smoke\.ts/.test(input))).toEqual([]);
        expect(shaders).toEqual([]);
        // …words that are the particles' and the flame's own: a renamed uniform cannot pass this by missing.
        const vfx = readFileSync(join(FEATURE_DIR, 'camp-3d-vfx.ts'), 'utf-8');
        for (const word of ['uSpread', 'uRise', 'vLife']) expect(vfx, word).toContain(word);
        const flame = readFileSync(join(FEATURE_DIR, 'camp-3d-flame.ts'), 'utf-8');
        for (const word of ['flameFbm', 'uErosion']) expect(flame, word).toContain(word);
        const smoke = readFileSync(join(FEATURE_DIR, 'camp-3d-smoke.ts'), 'utf-8');
        for (const word of ['smokeFbm', 'uMeander']) expect(smoke, word).toContain(word);
        expect(inputs.some(input => input.endsWith('camp-3d-fire-host.ts'))).toBe(true);
        // And the Spring's falls (`Camp3dScene.loadFalls`: the sheets, the mist and foam and their shaders), asked for where a
        // ledge with painted falls stands and a setting draws them: only their loader is in here.
        expect(inputs.filter(input => /camp-3d-falls\.ts/.test(input))).toEqual([]);
        const falls = readFileSync(join(FEATURE_DIR, 'camp-3d-falls.ts'), 'utf-8');
        for (const word of ['fallsNoise', 'fallFlow', 'vPuff']) expect(falls, word).toContain(word);
        // And the Snow's snowfall (`Camp3dScene.loadSnowfall`), asked for by the Snow's biome alone.
        expect(inputs.filter(input => /camp-3d-snowfall\.ts/.test(input))).toEqual([]);
        // And the Cliff's cloud sea (`Camp3dScene.loadClouds`), asked for under a drop alone.
        expect(inputs.filter(input => /camp-3d-clouds\.ts/.test(input))).toEqual([]);
        // And every particle flipbook: the sparkle's player is the garden marks' dynamic import, the rest ride the editor's chunk.
        expect(inputs.filter(input => /particle-flipbook\.ts|particle-sheet-player\.ts/.test(input))).toEqual([]);
        // The hover outline's hull and ring (`ObjectOutline`, `object-outline-rings.ts`) and the dig target, the watering and
        // the emote particles ride in the editor's chunk (`Camp3dScene.outlineLayer`, `walkEffectsLayer`). A whole FILE goes
        // to one chunk, so the props' `isOutlineMesh` is read from `object-outline.ts`, which holds no ring.
        expect(inputs.filter(input => /object-outline-rings\.ts|camp-3d-effects\.ts|home-3d-emote-particles\.ts/.test(input))).toEqual([]);
        const rings = readFileSync(join(THREE_LIB_DIR, 'object-outline-rings.ts'), 'utf-8');
        for (const word of ['uAxisU', 'alphaAt']) expect(rings, word).toContain(word);
        expect(readFileSync(join(THREE_LIB_DIR, 'object-outline.ts'), 'utf-8')).not.toMatch(/ShaderMaterial|glsl/);
        // And the cover's clumps (`CampCrowns.clumps`, #4818), in the crowns' chunk,
        // with the flowers' keep-out round them in the flowers' chunk (`campFlowerKeepOut`, `camp-3d-wild-flowers.ts`).
        expect(inputs.filter(input => /camp-3d-clumps\.ts|camp-3d-crowns\.ts/.test(input))).toEqual([]);
        // The probe's own half (`camp-3d-probe.ts`: doc 79's look switches, the walker clearance) is its dynamic import, a chunk no player fetches.
        expect(inputs.filter(input => /look-switches\.ts|camp-3d-probe\.ts/.test(input))).toEqual([]);
    }, 60_000);

    it('is imported only by the camp walk host and the docked editor, each inside @defer', () => {
        // The app's own code: `src/testing` builds specs' fixtures from the
        // pure heightfield, and a spec is never in a chunk.
        const imports = /from\s+['"][^'"]*view-3d\/camp\/|import\(\s*['"][^'"]*view-3d\/camp\//;
        const importers = sources(join(APP_ROOT, 'src/app'))
            .filter(path => !path.startsWith(FEATURE_DIR + sep))
            .filter(path => imports.test(appSourceText(path)))
            .map(path => relative(APP_ROOT, path));
        expect(importers.sort()).toEqual([HOST, OVERLAY, MODEL_VIEWER_STAGE, LAKE_VIEW, LAKE_GRASS, SEASON_LOADER, LAYOUT, YARD_PIECES, GATE_BANNER].sort());
        expect(readFileSync(join(APP_ROOT, LAYOUT), 'utf-8').match(/view-3d\/camp\/[\w-]+/g)).toEqual(['view-3d/camp/camp-noise']);
        // The yard of the packs' pieces: its own chunk (`camp-yard.ts`), asked for when something stands there.
        const yard = readFileSync(join(APP_ROOT, YARD_PIECES), 'utf-8');
        expect(yard.match(/^.*view-3d\/camp\/.*$/gm)).toEqual(["import type * as YardDrawing from '../view-3d/camp/camp-yard';", "    factory: () => () => import('../view-3d/camp/camp-yard'),"]);
        const lakeGrass = readFileSync(join(APP_ROOT, LAKE_GRASS), 'utf-8');
        expect(lakeGrass.match(/view-3d\/camp\/[\w-]+/g)).toEqual(['view-3d/camp/camp-3d-foliage-geometry', 'view-3d/camp/camp-3d-materials']);
        // The lake takes the camp's camera input and nothing else of the camp.
        const lake = readFileSync(join(APP_ROOT, LAKE_VIEW), 'utf-8');
        expect(lake.match(/view-3d\/camp\/[\w-]+/g)).toEqual(['view-3d/camp/camp-3d-input']);
        for (const site of [HOST, OVERLAY]) {
            const host = readFileSync(join(APP_ROOT, site), 'utf-8');
            // Used in the template only inside a defer block: a second use
            // outside it would make the compiler import it eagerly.
            const use = host.indexOf('<app-camp-3d-view');
            expect(host.match(/<app-camp-3d-view\b/g) ?? [], site).toHaveLength(1);
            const defer = host.lastIndexOf('@defer', use);
            expect(defer, site).toBeGreaterThan(-1);
            // That defer block's own, not one closed before it: nothing but
            // its opening brace's content between the two.
            expect(host.slice(defer, use), site).not.toMatch(/\}\s*@(loading|error|placeholder)\b/);
            // …and by nothing else in the host: one import, the view's.
            expect(host.match(/view-3d\/camp\/[\w-]+/g), site).toEqual(['view-3d/camp/camp-3d-view']);
        }
    });
});
