import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GAME_HEIGHT, MAX_GAME_ASPECT, MIN_GAME_ASPECT } from '../../../../core/components/phaser-game/game-aspect';
import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import { mapCoversView, outdoorFitZoom, paintingViewRect } from '../../../../core/scenes/district-kit/district-letterbox';
import { districtFitZoom } from '../../../../core/scenes/district-kit/district-plumbing';
import { zoneDescriptor } from '../../../../core/scenes/district-kit/zone-descriptor';
import { BALANCE } from '../../../../shared/config/balance.config';
import { TERRAINS } from '../../../../shared/config/terrain-registry';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import type { RenderScale } from '../../../../shared/lib/canvas-text/device-pixel-canvas';
import { committedZoneMaps } from '../../../../../testing/home-zone-maps';
import { HUB_DESCRIPTOR } from '../hub-world/square-stations';
import { HALFTURN_PAINTING_INSET, REGION_MAPS } from '../region/region-maps';
import { NORTH_DESCRIPTOR } from './guild-grounds-stations';
import { GUILD_HALL_DESCRIPTOR } from './guild-hall-stations';
import { SOUTH_DESCRIPTOR } from './landing-stations';

/**
 * Does every painted outdoor map fill the camera, at every aspect the game
 * runs at? (Owner playtest 2026-11-29: "the riven hours map isn't cut
 * correctly, there are two white bars going vertically on both sides of
 * the map".)
 *
 * The game is 1080 tall and 16:9 to 22:9 wide (`game-aspect.ts`), so the
 * camera is 1920 to 2640 game px across. A map is drawn at the base zoom
 * `DistrictScene` picks for it, and its picture is the painting less any
 * generator border (`paintingViewRect`). Where that falls short of the
 * camera the letterbox mirror stands in the margin, which is the designed
 * answer for a map that cannot zoom further; this table says where that
 * happens, so a new map, or a change to a camera rule, that opens a margin
 * is a diff here.
 *
 * The map JSON's size is the painting's: every painting on the CDN was
 * measured against its map on 2026-11-29 and none differs. That scan also
 * found the one border, Halfturn's (`HALFTURN_PAINTING_INSET`).
 */

interface Screen {
    readonly name: string;
    readonly width: number;
    readonly renderScale: RenderScale;
}

const gameWidth = (aspect: number) => Math.round((GAME_HEIGHT * aspect) / 2) * 2;

const SCREENS: readonly Screen[] = [
    { name: '16:9', width: gameWidth(MIN_GAME_ASPECT), renderScale: { x: 1, y: 1 } },
    // A 2560×1440 monitor draws the same game at 4/3 device px a game px.
    { name: '16:9 at 1440p', width: gameWidth(MIN_GAME_ASPECT), renderScale: { x: 4 / 3, y: 4 / 3 } },
    // An iPhone 13 Pro held either way (844×390 CSS at DPR 3).
    { name: '19.5:9 phone', width: gameWidth(844 / 390), renderScale: { x: 2532 / gameWidth(844 / 390), y: 2532 / gameWidth(844 / 390) } },
    { name: '22:9', width: gameWidth(MAX_GAME_ASPECT), renderScale: { x: 1, y: 1 } },
];

interface PaintedMap {
    readonly name: string;
    readonly descriptor: DistrictDescriptor;
    readonly map: { readonly width: number; readonly height: number };
}

function mapSize(path: string): { width: number; height: number } {
    const json = JSON.parse(readFileSync(resolve('public', path), 'utf8')) as {
        width: number; height: number; tilewidth: number; tileheight: number;
    };
    return { width: json.width * json.tilewidth, height: json.height * json.tileheight };
}

const MAPS: readonly PaintedMap[] = [
    { name: 'the square', descriptor: HUB_DESCRIPTOR, map: mapSize(HUB_DESCRIPTOR.mapJson) },
    { name: 'the Guild Grounds', descriptor: NORTH_DESCRIPTOR, map: mapSize(NORTH_DESCRIPTOR.mapJson) },
    { name: 'the Landing', descriptor: SOUTH_DESCRIPTOR, map: mapSize(SOUTH_DESCRIPTOR.mapJson) },
    { name: 'the guild hall', descriptor: GUILD_HALL_DESCRIPTOR, map: mapSize(GUILD_HALL_DESCRIPTOR.mapJson) },
    ...REGION_MAPS.map(r => ({ name: `region ${r.regionId}`, descriptor: r.descriptor, map: mapSize(r.descriptor.mapJson) })),
    ...TERRAINS.map(t => ({ name: `camp ${t.id}`, descriptor: t.descriptor, map: mapSize(t.descriptor.mapJson) })),
    ...committedZoneMaps().map(slug => {
        const descriptor = zoneDescriptor(ZONE_REGISTRY.find(row => row.slug === slug)!);
        return { name: `zone ${slug}`, descriptor, map: mapSize(descriptor.mapJson) };
    }),
];

/** `DistrictScene.onCreate`'s base zoom: the width fit, else the letterbox (or device-px) fit, over the picture. */
function drawn(entry: PaintedMap, screen: Screen) {
    const view = { width: screen.width, height: GAME_HEIGHT };
    const picture = paintingViewRect(entry.map, entry.descriptor.paintingInset);
    const zoom = entry.descriptor.fitViewportWidth
        ? districtFitZoom(entry.descriptor.zoom, view.width, picture.width)
        : outdoorFitZoom(entry.descriptor, view, picture, screen.renderScale);
    return { zoom, picture, view, covers: mapCoversView(view, picture, zoom) };
}

/**
 * Every map whose picture falls short of the camera on some screen: the
 * narrowest screen it falls short on, and the picture size it would need to
 * fill the widest (22:9) one at the zoom it is drawn at there.
 */
function shortfalls(): Record<string, string> {
    const out: Record<string, string> = {};
    const widest = SCREENS[SCREENS.length - 1];
    for (const entry of MAPS) {
        const first = SCREENS.find(screen => !drawn(entry, screen).covers);
        if (!first) continue;
        const { zoom, view, picture } = drawn(entry, widest);
        const needs = { width: Math.max(picture.width, Math.ceil(view.width / zoom)), height: Math.max(picture.height, Math.ceil(view.height / zoom)) };
        out[entry.name] = `short from ${first.name}: ${picture.width}×${picture.height} of picture, needs ${needs.width}×${needs.height} at zoom ${zoom}`;
    }
    return out;
}

describe('every painted outdoor map fills the camera at every supported aspect', () => {
    it('reads every outdoor map: the town, the guild hall, six regions and Evensong, seven camps and the Friend Areas', () => {
        expect(REGION_MAPS).toHaveLength(7);
        expect(MAPS.length).toBe(4 + 7 + TERRAINS.length + committedZoneMaps().length);
        expect(SCREENS.map(s => s.width)).toEqual([1920, 1920, 2338, 2640]);
    });

    it('Halfturn (the Riven Hours) shows no border and fills every screen up to a 21:9 one', () => {
        const halfturn = MAPS.find(m => m.descriptor.key === REGION_MAPS.find(r => r.regionId === 'the-riven-hours')!.descriptor.key)!;
        expect(halfturn.descriptor.paintingInset).toBe(HALFTURN_PAINTING_INSET);
        // The picture is the painting less its white columns, 4 left and 3 right.
        expect(paintingViewRect(halfturn.map, halfturn.descriptor.paintingInset)).toEqual({ x: 4, y: 0, width: 505, height: 288 });
        // It was drawn at 3 on a 1920 camera: 1536 px of art, 192 px of margin
        // a side, the white columns doubled by the mirror at each edge.
        expect(drawn(halfturn, SCREENS[0])).toMatchObject({ zoom: 4, covers: true });
        expect(drawn(halfturn, SCREENS[2])).toMatchObject({ zoom: 5, covers: true });
        // 505 × 5 = 2525 game px: wide enough for 21:9 (2520).
        expect(drawn(halfturn, { name: '21:9', width: gameWidth(21 / 9), renderScale: { x: 1, y: 1 } }).covers).toBe(true);
    });

    it('the 688×384 regions (and Evensong) fill at 3 on 16:9 and at 4 on a phone and at 22:9', () => {
        for (const region of REGION_MAPS.filter(r => r.regionId !== 'the-riven-hours')) {
            const entry = MAPS.find(m => m.descriptor === region.descriptor)!;
            expect(entry.map, region.regionId).toEqual({ width: 688, height: 384 });
            expect(SCREENS.map(s => drawn(entry, s).zoom), region.regionId).toEqual([3, 3, 4, 4]);
            expect(SCREENS.every(s => drawn(entry, s).covers), region.regionId).toBe(true);
        }
    });

    it('where a picture still falls short, the table says so (each is the mirror\'s margin)', () => {
        // Every entry is a map whose camera rule cannot zoom further.
        // - Halfturn at 22:9: the art is too narrow. At the ceiling zoom
        //   (`BALANCE.zoneZoomCeiling`, 5) it needs 2640 / 5 = 528 px of
        //   picture across: a 528×288 painting with no border, or 535×288
        //   with today's 4 + 3 px one. A 688×384 painting like the other
        //   regions' would fill every screen at 4.
        // - The camps and the plot's grounds keep the letterbox fit, a
        //   whole zoom at most 25% over the authored 3 (so never past 3).
        // - A Friend Area stops at the ceiling zoom, 5.
        expect(BALANCE.zoneZoomCeiling).toBe(5);
        expect(shortfalls()).toEqual(KNOWN_SHORTFALLS);
    });
});

/** Measured 2026-11-29; a change here is a map that gained or lost a margin. */
// prettier-ignore
const KNOWN_SHORTFALLS: Readonly<Record<string, string>> = {
    'the guild hall': 'short from 19.5:9 phone: 696×456 of picture, needs 880×456 at zoom 3',
    'region the-riven-hours': 'short from 22:9: 505×288 of picture, needs 528×288 at zoom 5',
    'camp forest': 'short from 16:9: 504×552 of picture, needs 880×552 at zoom 3',
    'camp cliff': 'short from 22:9: 792×528 of picture, needs 880×528 at zoom 3',
    'camp cavestop': 'short from 16:9: 456×456 of picture, needs 880×456 at zoom 3',
    'camp snow': 'short from 16:9: 600×648 of picture, needs 880×648 at zoom 3',
    'camp spring': 'short from 16:9: 600×600 of picture, needs 880×600 at zoom 3',
    'camp garden': 'short from 16:9: 408×672 of picture, needs 880×672 at zoom 3',
    'zone aged-chamber-an': 'short from 22:9: 480×312 of picture, needs 528×312 at zoom 5',
    'zone aged-chamber-o': 'short from 22:9: 480×312 of picture, needs 528×312 at zoom 5',
    'zone ancient-ruins': 'short from 22:9: 480×312 of picture, needs 528×312 at zoom 5',
    'zone beau-plains': 'short from 22:9: 480×311 of picture, needs 528×311 at zoom 5',
    'zone boulder-cave': 'short from 22:9: 504×360 of picture, needs 528×360 at zoom 5',
    'zone bountiful-sea': 'short from 19.5:9 phone: 456×240 of picture, needs 528×240 at zoom 5',
    'zone crater': 'short from 19.5:9 phone: 456×312 of picture, needs 528×312 at zoom 5',
    'zone cryptic-cave': 'short from 16:9: 360×312 of picture, needs 528×312 at zoom 5',
    'zone darkness-ridge': 'short from 19.5:9 phone: 456×312 of picture, needs 528×312 at zoom 5',
    'zone decrepit-lab': 'short from 22:9: 480×312 of picture, needs 528×312 at zoom 5',
    'zone deep-sea-current': 'short from 19.5:9 phone: 456×312 of picture, needs 528×312 at zoom 5',
    'zone deep-sea-floor': 'short from 22:9: 480×335 of picture, needs 528×335 at zoom 5',
    'zone dragon-cave': 'short from 19.5:9 phone: 456×312 of picture, needs 528×312 at zoom 5',
    'zone echo-cave': 'short from 22:9: 504×360 of picture, needs 528×360 at zoom 5',
    'zone enclosed-island': 'short from 16:9: 368×312 of picture, needs 528×312 at zoom 5',
    'zone energetic-forest': 'short from 22:9: 480×336 of picture, needs 528×336 at zoom 5',
    'zone final-island': 'short from 19.5:9 phone: 450×312 of picture, needs 528×312 at zoom 5',
    'zone flyaway-forest': 'short from 19.5:9 phone: 456×312 of picture, needs 528×312 at zoom 5',
    'zone frigid-cavern': 'short from 22:9: 480×360 of picture, needs 528×360 at zoom 5',
    'zone furnace-desert': 'short from 19.5:9 phone: 457×336 of picture, needs 528×336 at zoom 5',
    'zone healing-forest': 'short from 22:9: 480×336 of picture, needs 528×336 at zoom 5',
    'zone ice-floe-beach': 'short from 19.5:9 phone: 425×288 of picture, needs 528×288 at zoom 5',
    'zone jungle': 'short from 19.5:9 phone: 456×336 of picture, needs 528×336 at zoom 5',
    'zone legendary-island': 'short from 22:9: 478×261 of picture, needs 528×261 at zoom 5',
    'zone magnetic-quarry': 'short from 22:9: 480×240 of picture, needs 528×240 at zoom 5',
    'zone mist-rise-forest': 'short from 19.5:9 phone: 456×312 of picture, needs 528×312 at zoom 5',
    'zone mt-cleft': 'short from 22:9: 480×336 of picture, needs 528×336 at zoom 5',
    'zone mt-deepgreen': 'short from 22:9: 504×336 of picture, needs 528×336 at zoom 5',
    'zone mt-discipline': 'short from 22:9: 476×334 of picture, needs 528×334 at zoom 5',
    'zone mt-moonview': 'short from 22:9: 480×336 of picture, needs 528×336 at zoom 5',
    'zone mushroom-forest': 'short from 19.5:9 phone: 456×336 of picture, needs 528×336 at zoom 5',
    'zone mystic-lake': 'short from 22:9: 481×336 of picture, needs 528×336 at zoom 5',
    'zone overgrown-forest': 'short from 22:9: 480×312 of picture, needs 528×312 at zoom 5',
    'zone poison-swamp': 'short from 19.5:9 phone: 456×336 of picture, needs 528×336 at zoom 5',
    'zone power-plant': 'short from 22:9: 480×312 of picture, needs 528×312 at zoom 5',
    'zone rainbow-peak': 'short from 19.5:9 phone: 456×312 of picture, needs 528×312 at zoom 5',
    'zone ravaged-field': 'short from 22:9: 480×312 of picture, needs 528×312 at zoom 5',
    'zone rub-a-dub-river': 'short from 22:9: 480×336 of picture, needs 528×336 at zoom 5',
    'zone sacred-field': 'short from 22:9: 480×312 of picture, needs 528×312 at zoom 5',
    'zone safari': 'short from 22:9: 480×336 of picture, needs 528×336 at zoom 5',
    'zone scorched-plains': 'short from 19.5:9 phone: 456×336 of picture, needs 528×336 at zoom 5',
    'zone seafloor-cave': 'short from 16:9: 360×336 of picture, needs 528×336 at zoom 5',
    'zone secretive-forest': 'short from 19.5:9 phone: 456×312 of picture, needs 528×312 at zoom 5',
    'zone sky-blue-plains': 'short from 19.5:9 phone: 456×336 of picture, needs 528×336 at zoom 5',
    'zone southern-island': 'short from 22:9: 480×336 of picture, needs 528×336 at zoom 5',
    'zone stratos-lookout': 'short from 16:9: 320×312 of picture, needs 528×312 at zoom 5',
    'zone tadpole-pond': 'short from 22:9: 504×336 of picture, needs 528×336 at zoom 5',
    'zone thunder-meadow': 'short from 19.5:9 phone: 455×335 of picture, needs 528×335 at zoom 5',
    'zone transform-forest': 'short from 19.5:9 phone: 460×309 of picture, needs 528×309 at zoom 5',
    'zone treasure-sea': 'short from 22:9: 480×312 of picture, needs 528×312 at zoom 5',
    'zone turtleshell-pond': 'short from 22:9: 480×336 of picture, needs 528×336 at zoom 5',
    'zone volcanic-pit': 'short from 22:9: 480×312 of picture, needs 528×312 at zoom 5',
    'zone waterfall-lake': 'short from 19.5:9 phone: 456×312 of picture, needs 528×312 at zoom 5',
    'zone wild-plains': 'short from 19.5:9 phone: 456×336 of picture, needs 528×336 at zoom 5',
};
