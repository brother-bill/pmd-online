import { describe, expect, it } from 'vitest';
import NORTH_MAP from '../../../../../../public/maps/north.json';
import SOUTH_MAP from '../../../../../../public/maps/south.json';
import SQUARE_MAP from '../../../../../../public/maps/square.json';
import { BALANCE } from '../../../../shared/config/balance.config';
import { worldTextRaster } from '../../../../shared/lib/canvas-text/canvas-text';
import { readableWorldTextSize } from '../../../../shared/lib/canvas-text/screen-text-size';
import { HUB_DESCRIPTOR } from '../hub-world/square-stations';
import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import { outdoorFitZoom } from '../../../../core/scenes/district-kit/district-letterbox';
import { districtFitZoom } from '../../../../core/scenes/district-kit/district-plumbing';
import { NORTH_DESCRIPTOR } from './guild-grounds-stations';
import { SOUTH_DESCRIPTOR } from './landing-stations';
import { friendAreaDescriptor, ZONE_ZOOM } from '../../../../core/scenes/district-kit/zone-descriptor';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import type { RenderScale } from '../../../../shared/lib/canvas-text/device-pixel-canvas';
import { BEACH_STAGE } from '../../../story/scenes/beach-intro/beach-stage';

/**
 * The owner's report, as a table (2026-10-22, on a phone): the walk-up
 * prompt over a Pokémon you can talk to was "very hard to read" on the north
 * side of town and fine on the south.
 *
 * Every outdoor map draws that prompt at the same 12 world px
 * (`DistrictScene`'s `interactPrompt`), so what differed was the camera:
 * the Landing's width fit (`fitViewportWidth`) took its old 504 px painting to
 * zoom 5 on a phone's 2338-wide game, while the Guild Grounds' 912 px
 * painting is covered at its authored 3. (The new Landing is as wide as the
 * square, and drawn at its zoom, since 2026-12-30.) Below are the base zooms as
 * `DistrictScene` picks them, and the prompt's on-screen glyph box before
 * (the plain raster) and after (the readable rule) on each screen.
 */
interface Screen {
    name: string;
    gameWidth: number;
    cssWidth: number;
    dpr: number;
}

const SCREENS: Screen[] = [
    { name: 'iPhone 13 Pro landscape', gameWidth: 2338, cssWidth: 844, dpr: 3 },
    { name: 'iPhone 13 Pro portrait', gameWidth: 2338, cssWidth: 390, dpr: 3 },
    { name: 'tablet landscape', gameWidth: 1920, cssWidth: 1180, dpr: 2 },
    { name: 'desktop 1280x720', gameWidth: 1920, cssWidth: 1280, dpr: 1 },
    { name: 'desktop 1920x1080', gameWidth: 1920, cssWidth: 1920, dpr: 1 },
    { name: 'desktop 2560x1440', gameWidth: 1920, cssWidth: 2560, dpr: 1 },
];

interface MapCase {
    name: string;
    descriptor: DistrictDescriptor;
    map: { width: number; height: number };
}

const size = (json: { width: number; height: number; tilewidth: number; tileheight: number }) => ({
    width: json.width * json.tilewidth,
    height: json.height * json.tileheight,
});

const MAPS: MapCase[] = [
    { name: 'the square', descriptor: HUB_DESCRIPTOR, map: size(SQUARE_MAP) },
    { name: 'the Guild Grounds (north)', descriptor: NORTH_DESCRIPTOR, map: size(NORTH_MAP) },
    { name: 'the Landing (south)', descriptor: SOUTH_DESCRIPTOR, map: size(SOUTH_MAP) },
    // A Friend Area fills the view, then picks whole device px (#4613): a
    // 480×312 painting covers a 1080-tall game only at 4, and a painting
    // that covers at 3 is drawn at 3 on a 2560×1440 screen, the most
    // zoomed-out any of them is drawn.
    { name: 'a 480×312 Friend Area', descriptor: friendAreaDescriptor(ZONE_REGISTRY[0], false), map: { width: 480, height: 312 } },
    { name: 'a 720×400 Friend Area', descriptor: friendAreaDescriptor(ZONE_REGISTRY[0], false), map: { width: 720, height: 400 } },
];

/** `DistrictScene.onCreate`'s choice: the width fit, else the letterbox (or device-px) fit. */
function baseZoom(
    descriptor: DistrictDescriptor,
    view: { width: number; height: number },
    map: MapCase['map'],
    renderScale: RenderScale,
): number {
    return descriptor.fitViewportWidth
        ? districtFitZoom(descriptor.zoom, view.width, map.width)
        : outdoorFitZoom(descriptor, view, map, renderScale);
}

/** The district prompt's authored size (`DistrictScene`'s `interactPrompt`). */
const PROMPT_WORLD_PX = 12;
const MIN = BALANCE.canvasTextMinCssPx;

function promptOn(screen: Screen, entry: MapCase) {
    const cssPerGame = screen.cssWidth / screen.gameWidth;
    const renderScale = { x: cssPerGame * screen.dpr, y: cssPerGame * screen.dpr };
    const game = { scale: { displayScale: { x: 1 / cssPerGame, y: 1 / cssPerGame } } };
    const zoom = baseZoom(entry.descriptor, { width: screen.gameWidth, height: 1080 }, entry.map, renderScale);
    const plain = worldTextRaster(zoom, PROMPT_WORLD_PX, renderScale).sizeWorldPx * zoom * cssPerGame;
    const readable = readableWorldTextSize(PROMPT_WORLD_PX, zoom, renderScale, game);
    const drawn = worldTextRaster(zoom, readable, renderScale).sizeWorldPx * zoom * cssPerGame;
    return { zoom, plain, drawn };
}

describe('the walk-up prompt reads on both sides of town, on every screen', () => {
    it('reproduces the report: on a phone the north prompt was the small one', () => {
        const phone = SCREENS[0];
        const north = promptOn(phone, MAPS[1]);
        const old: DistrictDescriptor = { ...SOUTH_DESCRIPTOR, fitViewportWidth: true };
        const south = promptOn(phone, { name: 'the old Landing', descriptor: old, map: { width: 504, height: 576 } });
        expect(promptOn(phone, MAPS[2]).zoom).toBe(promptOn(phone, MAPS[0]).zoom);
        expect(north.zoom).toBe(3);
        expect(south.zoom).toBe(5);
        expect(north.plain).toBeLessThan(MIN);
        expect(south.plain).toBeGreaterThan(MIN);
    });

    it('a Friend Area that covers at 3 steps out to zoom 3 on a 2560×1440 screen, and its prompt still reads', () => {
        const desktop = SCREENS.find(s => s.name === 'desktop 2560x1440')!;
        const wide = promptOn(desktop, MAPS[4]);
        expect(wide.zoom).toBe(BALANCE.zoneZoomFloor);
        expect(wide.drawn).toBeGreaterThanOrEqual(MIN - 1e-6);
        // A 480×312 painting would leave a margin at 3, so it stays at 4 there,
        // and fills the upright phone's wider game at 5.
        expect(promptOn(desktop, MAPS[3]).zoom).toBe(4);
        expect(promptOn(SCREENS[1], MAPS[3]).zoom).toBe(5);
    });

    for (const screen of SCREENS) {
        for (const entry of MAPS) {
            it(`${screen.name}, ${entry.name}: at or above ${MIN} CSS px, and never smaller than before`, () => {
                const { plain, drawn } = promptOn(screen, entry);
                expect(drawn).toBeGreaterThanOrEqual(MIN - 1e-6);
                expect(drawn).toBeGreaterThanOrEqual(plain - 1e-6);
                // Where it already read, it is exactly what it was.
                if (plain >= MIN) expect(drawn).toBeCloseTo(plain, 9);
            });
        }
    }
});

/**
 * The owner's rule (2026-10-22): text is readable at ANY zoom — the
 * district's, the dungeon's, and any zoomed-out area added later. Every
 * camera zoom the game authors is listed here, and the most zoomed-out of
 * them is the dungeon wheel's floor. A readable label of every size the
 * game asks for holds the floor there on every screen; the live-zoom
 * follow that gets a label made at another zoom to it is
 * `readable-world-text.spec.ts`'s.
 */
describe('readable at the most zoomed-out camera in the game', () => {
    /** Every authored base zoom, by where it is used. Story and boss cameras move between these. */
    const CAMERA_ZOOMS: Record<string, number> = {
        'title, loading screen, stadium (game px)': 1,
        'dungeon wheel / pinch floor': BALANCE.dungeonZoom.min,
        'dungeon base': BALANCE.dungeonZoom.base,
        'dungeon wheel / pinch ceiling': BALANCE.dungeonZoom.max,
        'town maps (authored)': Math.min(HUB_DESCRIPTOR.zoom, NORTH_DESCRIPTOR.zoom, SOUTH_DESCRIPTOR.zoom),
        'native zones': ZONE_ZOOM,
        'Friend Areas, stepped out for whole device px': BALANCE.zoneZoomFloor,
        'home room': BALANCE.homeRoomZoom,
        'beach cold open': BEACH_STAGE.zoom,
    };
    const MOST_ZOOMED_OUT = Math.min(...Object.values(CAMERA_ZOOMS));

    it('is the dungeon wheel floor, and a whole zoom of 1 or less', () => {
        expect(MOST_ZOOMED_OUT).toBe(BALANCE.dungeonZoom.min);
        expect(MOST_ZOOMED_OUT).toBeLessThanOrEqual(1);
    });

    /** Every size a readable label is asked for today, world px. */
    const SIZES = [6, 7, 8, 10, 12, 16, 18, 20, 22, 24, 26, 30, 32, 48, 56];

    for (const screen of SCREENS) {
        it(`${screen.name}: every readable size at zoom ${MOST_ZOOMED_OUT} reaches ${MIN} CSS px`, () => {
            const cssPerGame = screen.cssWidth / screen.gameWidth;
            const renderScale = { x: cssPerGame * screen.dpr, y: cssPerGame * screen.dpr };
            const game = { scale: { displayScale: { x: 1 / cssPerGame, y: 1 / cssPerGame } } };
            for (const requested of SIZES) {
                const size = readableWorldTextSize(requested, MOST_ZOOMED_OUT, renderScale, game);
                const drawn = worldTextRaster(MOST_ZOOMED_OUT, size, renderScale).sizeWorldPx;
                expect(drawn * MOST_ZOOMED_OUT * cssPerGame, `${requested} world px`).toBeGreaterThanOrEqual(MIN - 1e-6);
            }
        });
    }
});
