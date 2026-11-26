import { GROUND_TIMBER_TEXTURE, groundTimberReady } from '../../../core/scenes/district-kit/district-ground-surfaces-renderer';
import { describe, beforeEach, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
// Real Phaser cannot be imported under jsdom (`phaser.mock.ts`), and
// `SheetLoaderService` reaches for `Phaser.Loader.Events`.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { AssetService } from '../../../core/services/asset.service';
import { SheetLoaderService } from '../../../core/services/sheet-loader/sheet-loader.service';
import {
    ensureSheetStrip,
    sheetStripHandle,
} from '../../dungeon/lib/sheets/animated-prop';
import type { AnimatedPropHandle } from '../../dungeon/lib/sheets/animated-prop';
import { solidMiddleTileIndex } from '../../dungeon/lib/dungeon-renderer/dungeon-tile-selector';
import {
    fakePhaserScene,
    makeSpriteManifest,
    type FakePhaserScene,
} from '../../../../testing/phaser-scene.fake';
import OBJECTS_MANIFEST from '../../../../testing/fixtures/objects-manifest.json';
import { decorOnHost } from '../../../../testing/decor-on-host';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { CELL_PX, WALL_FACE_PX, propDepth } from '../../../shared/lib/home-draw/furniture-draw';
import { roomDoor } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import type { SheetSwatchRef, SwatchRef } from '../../../shared/config/swatch-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import { HOME_STYLES, homeStyleTrim } from '../../../shared/config/home/home-style.config';
import type { HomeStyleDef } from '../../../shared/config/home/home-style.config';
import { houseForTier } from '../../../shared/config/home/house-registry';
import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import { yardGroundCut } from '../../../shared/lib/home-draw/yard-ground';
import { buildInteriorSet, INTERIOR_DEPTHS, yardPaneHouseDepth, type YardGroundArt } from './interior-set';

/**
 * Rooms that move — the surface half (design doc 31 §2.2, ticket D3).
 *
 * Before D3 a wallpaper was one static atlas tile stamped into every cell,
 * and `skinFrame()` returned `{key, frame}` or null. A swatch can now name an
 * animated `objects/` strip instead, which means the draw path has to pick
 * between three answers per section — the strip, the swatch's still twin, and
 * flat colour — and get the A6 phase rule right for every one of a room's 96
 * cells.
 *
 * None of that is visible from a screenshot and all of it is visible from the
 * display list, so this drives the REAL builder against a fake scene (the
 * `yard-set.spec.ts` idiom: no Phaser is loaded as a value anywhere on this
 * path) and reads what it asked Phaser to add.
 *
 * The second half drives the real `SheetLoaderService` over the frozen
 * `objects/manifest.json` fixture, because the handle the scene hands to
 * `swatchSkin` is where the frame COUNT and the frame NAMES come from — the
 * two numbers the manifest exists to stop anyone typing.
 */

// ─── the fake scene ───

interface Added {
    kind: 'image' | 'sprite' | 'rectangle' | 'text';
    args: unknown[];
    x: number;
    y: number;
    depth?: number;
    w?: number;
    h?: number;
    /** `play({key, delay})` — the phase, as `playAnimatedProp` states it. */
    played?: { key?: string; delay?: number };
    frame?: string;
    destroyed: boolean;
}

/** `existingFrames`: `<atlasKey>|<frame>` pairs the texture registry has. */
function fakeScene(existingTextures: string[] = [], existingFrames: string[] = []) {
    const added: Added[] = [];
    const make = (kind: Added['kind'], x: number, y: number, args: unknown[]) => {
        const record: Added = { kind, args, x, y, destroyed: false };
        added.push(record);
        const self = {
            setOrigin: () => self,
            setDisplaySize(w: number, h: number) {
                record.w = w;
                record.h = h;
                return self;
            },
            setDepth(depth: number) {
                record.depth = depth;
                return self;
            },
            setAlpha: () => self,
            setFlipX: () => self,
            setStrokeStyle: () => self,
            setFrame(frame: string) {
                record.frame = frame;
                return self;
            },
            // What `plotStructureTarget` measures a structure's painting by.
            texture: { source: [{ width: 0, height: 0 }] },
            play(config: { key?: string; delay?: number }) {
                record.played = config;
                return self;
            },
            destroy() {
                record.destroyed = true;
            },
        };
        return self;
    };
    const scene = {
        make,
        add: {
            image: (x: number, y: number, ...args: unknown[]) => make('image', x, y, args),
            sprite: (x: number, y: number, ...args: unknown[]) => make('sprite', x, y, args),
            rectangle: (x: number, y: number, ...args: unknown[]) =>
                make('rectangle', x, y, args),
            ellipse: (x: number, y: number, ...args: unknown[]) => make('image', x, y, args),
        },
        textures: {
            exists: (key: string) => existingTextures.includes(key),
            get: (key: string) => ({
                has: (frame: string) => existingFrames.includes(`${key}|${frame}`),
                add: (frame: string) => {
                    existingFrames.push(`${key}|${frame}`);
                    return {};
                },
            }),
        },
    };
    return { scene: scene as unknown as Phaser.Scene, added, make };
}

const ORIGIN = { x: 100, y: 200 };

/** A 4×3 room: one wall row (y = 0) and two floor rows. */
function room(overrides: Partial<RoomLayout> = {}): RoomLayout {
    return { id: 'main', w: 4, h: 3, placed: [], ...overrides };
}

let counter = 0;
function at(furnitureId: string, x: number, y: number): PlacedItem {
    const def = getFurnitureDef(furnitureId)!;
    return { instanceId: `${furnitureId}-${++counter}`, furnitureId, x, y, rot: 0, layer: def.layer };
}

function build(
    layout: RoomLayout,
    options: {
        textures?: string[];
        frames?: string[];
        swatchSkin?: (ref: SheetSwatchRef) => AnimatedPropHandle | null;
        reducedMotion?: boolean;
        style?: HomeStyleDef;
        yardGround?: () => YardGroundArt;
    } = {},
) {
    const { scene, added, make } = fakeScene(options.textures ?? [], options.frames ?? []);
    const set = buildInteriorSet({
        scene,
        room: layout,
        style: options.style ?? HOME_STYLES.house,
        originX: ORIGIN.x,
        originY: ORIGIN.y,
        debug: false,
        text: (x: number, y: number, label: string) => make('text', x, y, [label]) as never,
        nameOf: (def: FurnitureDef) => def.label,
        swatchSkin: options.swatchSkin,
        // The REAL format, straight off `DungeonLoaderService.atlasKey()`.
        // Nothing in the app registers `<tileset>-atlas`, which is what this
        // file asked for until 2026-09-20 — see `atlasKeyCalls` below.
        atlasKey: (tileset: string) => {
            atlasKeyCalls.push(tileset);
            return `dungeon:atlas:${tileset}`;
        },
        reducedMotion: options.reducedMotion,
        yardGround: options.yardGround,
    });
    return { set, added };
}

/** Tilesets `skinFor` asked the scene to name a key for, this build. */
let atlasKeyCalls: string[] = [];
beforeEach(() => {
    atlasKeyCalls = [];
});

describe('interior placement redraw', () => {
    it.each([1, 2])('draws an implicit box surface item on row %s at the host bottom-row depth', y => {
        // Turning this 2×1 box makes a two-row host; row 1 is its back cell.
        const host = { ...at('bookcase_wide', 1, 1), rot: 1 as const };
        const vase = at('vase', 1, y);
        expect(getFurnitureDef(host.furnitureId)!.surfaceSlots).toBeUndefined();
        const { added } = build(room({ placed: [host, vase] }), { textures: ['furniture-vase'] });
        const piece = added.find(object => object.kind === 'image' && object.args[0] === 'furniture-vase')!;
        expect(piece).toBeDefined();
        expect(piece.depth).toBe(propDepth(INTERIOR_DEPTHS.surface, 2));
        if (y === 1) expect(piece.depth).not.toBe(propDepth(INTERIOR_DEPTHS.surface, y));
    });

    it("sorts by the placement, not the row (#4859): an object-layer row on a table's top takes the host's row in the surface band", () => {
        const { room: layout, host, decor, floor } = decorOnHost();
        expect(getFurnitureDef(decor.furnitureId)!.layer).toBe('object');
        const { added } = build(layout, { textures: [`furniture-${decor.furnitureId}`, `furniture-${host.furnitureId}`] });
        const drawn = (item: PlacedItem) => added.find(object => object.kind === 'image'
            && object.args[0] === `furniture-${item.furnitureId}` && object.x === ORIGIN.x + (item.x + 0.5) * CELL_PX)!;
        // The host's bottom row: a 2×2 table from row 2.
        const hostRow = host.y + 1;
        expect(drawn(decor).depth).toBe(propDepth(INTERIOR_DEPTHS.surface, hostRow));
        // The same row on the floor sorts in the object band, by its own row.
        expect(drawn(floor).depth).toBe(propDepth(INTERIOR_DEPTHS.object, floor.y));
    });

    it.each([true, false])('draws the committed piece at its cell, with art loaded: %s', loaded => {
        const item = at('chest', 2, 1);
        const { set, added } = build(room(), { textures: loaded ? ['furniture-chest'] : [] });
        const previous = [...added];
        set.refresh(room({ placed: [item] }));
        expect(previous.every(object => object.destroyed)).toBe(true);
        const live = added.filter(object => !object.destroyed);
        const piece = loaded
            ? live.find(object => object.kind === 'image' && object.args[0] === 'furniture-chest')
            : live.find(object => object.kind === 'text' && object.args[0] === getFurnitureDef('chest')!.label);
        expect(piece).toBeDefined();
        expect(piece!.x).toBe(ORIGIN.x + (item.x + 0.5) * CELL_PX);
        expect(piece!.depth).toBeGreaterThan(INTERIOR_DEPTHS.floorSkin);
        // Another refresh (for late-arriving art) retains this exact placement.
        set.refresh(room({ placed: [item] }));
        expect(added.filter(object => !object.destroyed && object.kind === piece!.kind
            && object.args[0] === piece!.args[0])).toHaveLength(1);
    });
});

/** A loaded strip, as `sheetStripHandle` would hand it over. */
function handle(overrides: Partial<AnimatedPropHandle> = {}): AnimatedPropHandle {
    return {
        texture: 'sheet:objects:Sea_Cradle.None',
        stillFrame: 'Sea_Cradle.None_000_000.png',
        rowFrames: ['Sea_Cradle.None_000_000.png'],
        anim: 'sheet:objects:Sea_Cradle.None:down@6r-1',
        frames: 6,
        spec: { fps: 6, loop: true },
        ...overrides,
    };
}

/**
 * A scene whose sheet loader has ONLY the Sea Cradle strip — so the room's
 * other surface, the one it has no swatch for, falls to its style's still
 * tile (not in this fake's registry either) and then to flat colour.
 */
const seaOnly = (ref: SheetSwatchRef): AnimatedPropHandle | null =>
    ref.sheet === 'Sea_Cradle.None' ? handle() : null;

/** What the room drew at one depth band, still alive. */
const atDepth = (added: Added[], depth: number) =>
    added.filter(a => !a.destroyed && a.depth === depth);

const ATLAS_TEXTURE = 'dungeon:atlas:StormySea1';
/**
 * The solid middle of each section: index 7, the 47-rule table's answer for
 * all eight neighbors (`solidMiddleTileIndex`). Index 0 is a corner.
 */
const ATLAS_FRAMES = [
    `${ATLAS_TEXTURE}|tileset_0_floor_7`,
    `${ATLAS_TEXTURE}|tileset_0_wall_7`,
];

const SHEET_REF: SheetSwatchRef = {
    sheet: 'Sea_Cradle.None',
    fps: 6,
    tileset: 'StormySea1',
    variant: '0',
};
const ATLAS_REF: SwatchRef = { tileset: 'StormySea1', variant: '0' };

describe('skinFor — an animated floor (doc 31 §2.2)', () => {
    it('draws one sprite per FLOOR cell from the strips atlas', () => {
        const { added } = build(room({ floor: SHEET_REF }), { swatchSkin: seaOnly });
        const sprites = added.filter(a => a.kind === 'sprite');
        // 4 wide × 2 floor rows (row 0 is the back wall).
        expect(sprites).toHaveLength(8);
        for (const sprite of sprites) {
            expect(sprite.args[0]).toBe('sheet:objects:Sea_Cradle.None');
            expect(sprite.depth).toBe(INTERIOR_DEPTHS.floorSkin);
            expect({ w: sprite.w, h: sprite.h }).toEqual({ w: CELL_PX, h: CELL_PX });
        }
        // The wall is untouched by a FLOOR swatch.
        expect(atDepth(added, INTERIOR_DEPTHS.wallSkin).some(a => a.kind === 'sprite')).toBe(false);
    });

    it('phases each cell from the cell, so a wall does not pulse in lockstep', () => {
        const { added } = build(room({ floor: SHEET_REF }), { swatchSkin: seaOnly });
        const delays = added
            .filter(a => a.kind === 'sprite')
            .map(a => a.played?.delay ?? -1);
        expect(delays.every(d => d >= 0)).toBe(true);
        // `cellPhase` is x*3 + y*5 over a 6-frame strip at 6 fps: a whole
        // spread of start delays, not one.
        expect(new Set(delays).size).toBeGreaterThan(1);
    });

    it('redraws identically — the phase is the cell, never a fresh roll', () => {
        // The room is rebuilt from scratch after every editor commit. A
        // random phase would make the floor ripple each time a chair moved.
        const first = build(room({ floor: SHEET_REF }), { swatchSkin: seaOnly });
        const second = build(room({ floor: SHEET_REF }), { swatchSkin: seaOnly });
        const delays = (r: typeof first) =>
            r.added.filter(a => a.kind === 'sprite').map(a => a.played?.delay);
        expect(delays(first)).toEqual(delays(second));
    });

    it('holds frame 0 under reduced motion, and still draws the room', () => {
        const { added } = build(room({ floor: SHEET_REF }), {
            swatchSkin: seaOnly,
            reducedMotion: true,
        });
        const sprites = added.filter(a => a.kind === 'sprite');
        expect(sprites).toHaveLength(8);
        for (const sprite of sprites) {
            expect(sprite.played, 'an animation played under reduced motion').toBeUndefined();
            expect(sprite.frame).toBe('Sea_Cradle.None_000_000.png');
        }
    });

    it('skins the WALL face from an animated wallpaper, its 16px fill stacked twice', () => {
        const { added } = build(room({ wallpaper: SHEET_REF }), { swatchSkin: seaOnly });
        const sprites = added.filter(a => a.kind === 'sprite');
        // A player's wallpaper is a CELL fill, not a 16×32 column: two per
        // column cover the face (row 0 and the row above it).
        expect(sprites).toHaveLength(4 * 2);
        for (const sprite of sprites) {
            expect([ORIGIN.y - CELL_PX, ORIGIN.y]).toContain(sprite.y);
            expect({ w: sprite.w, h: sprite.h }).toEqual({ w: CELL_PX, h: CELL_PX });
            expect(sprite.depth).toBe(INTERIOR_DEPTHS.wallSkin);
        }
        // …and the two halves of a column do not pulse in lockstep.
        const column = sprites.filter(a => a.x === ORIGIN.x);
        expect(column).toHaveLength(2);
        expect(column[0].played?.delay).not.toBe(column[1].played?.delay);
    });

    it('falls back to the swatchs still twin until the strip lands', () => {
        // The whole reason a sheet row carries an atlas pair: the D5 export
        // is an upload, not a deploy, and the room is a real theme until it
        // happens (swatch-registry.ts's header).
        const { added } = build(room({ floor: SHEET_REF }), {
            textures: [ATLAS_TEXTURE],
            frames: ATLAS_FRAMES,
            swatchSkin: () => null,
        });
        expect(added.filter(a => a.kind === 'sprite')).toEqual([]);
        const images = added.filter(a => a.kind === 'image');
        expect(images).toHaveLength(8);
        expect(images[0].args).toEqual([ATLAS_TEXTURE, 'tileset_0_floor_7']);
    });

    it('falls back to flat colour when neither the strip nor the atlas is in', () => {
        const { added } = build(room({ floor: SHEET_REF }), { swatchSkin: () => null });
        expect(added.filter(a => a.kind === 'sprite')).toEqual([]);
        expect(added.filter(a => a.kind === 'image')).toEqual([]);
        // Every floor cell, and one 16×32 rectangle per wall column.
        expect(atDepth(added, INTERIOR_DEPTHS.floorSkin)).toHaveLength(4 * 2);
        const wall = atDepth(added, INTERIOR_DEPTHS.wallSkin);
        expect(wall).toHaveLength(4);
        for (const column of wall) expect(column.args.slice(0, 2)).toEqual([CELL_PX, WALL_FACE_PX]);
    });

    it('still draws a plain atlas swatch exactly as it did before D3', () => {
        const { added } = build(room({ floor: ATLAS_REF, wallpaper: ATLAS_REF }), {
            textures: [ATLAS_TEXTURE],
            frames: ATLAS_FRAMES,
        });
        const images = added.filter(a => a.kind === 'image');
        // The wall's solid tile twice per column, now that the face is 32px.
        expect(images).toHaveLength(16);
        expect(images.filter(i => i.args[1] === 'tileset_0_wall_7')).toHaveLength(4 * 2);
        expect(images.filter(i => i.args[1] === 'tileset_0_floor_7')).toHaveLength(8);
    });

    it('skins a cell with the solid middle, never the corner at index 0', () => {
        // #4727 T1's survey: `_0` carries the wall's rim along its top and
        // left, so a grid of it drew a corner tile in every cell.
        expect(solidMiddleTileIndex()).toBe(7);
        const cornerOnly = [`${ATLAS_TEXTURE}|tileset_0_floor_0`, `${ATLAS_TEXTURE}|tileset_0_wall_0`];
        const { added } = build(room({ floor: ATLAS_REF, wallpaper: ATLAS_REF }), {
            textures: [ATLAS_TEXTURE],
            frames: [...cornerOnly, ...ATLAS_FRAMES],
        });
        const drawn = new Set(added.filter(a => a.kind === 'image').map(a => a.args[1]));
        expect([...drawn].sort()).toEqual(['tileset_0_floor_7', 'tileset_0_wall_7']);
        // An atlas with only the corner draws flat colour rather than it.
        const bare = build(room({ floor: ATLAS_REF, wallpaper: ATLAS_REF }), {
            textures: [ATLAS_TEXTURE],
            frames: cornerOnly,
        });
        expect(bare.added.filter(a => a.kind === 'image')).toEqual([]);
    });

    it('names the atlas through the SCENE, never a format of its own', () => {
        // The bug this test exists for: `skinFor` used to build the key as
        // `${tileset}-atlas`, a string `DungeonLoaderService` has never
        // registered (it keys `dungeon:atlas:<tileset>`). Every atlas swatch —
        // two per dungeon across 104 dungeons — therefore drew the flat tan
        // rectangle, for every player, every time. One owner of the format.
        const { added } = build(room({ floor: ATLAS_REF, wallpaper: ATLAS_REF }), {
            textures: [ATLAS_TEXTURE],
            frames: ATLAS_FRAMES,
        });
        // Once for the floor, once for the wall — `draw`'s order.
        expect(atlasKeyCalls).toEqual(['StormySea1', 'StormySea1']);
        expect(added.filter(a => a.kind === 'image').map(a => a.args[0])).not.toContain(
            'StormySea1-atlas',
        );
        // …once per SECTION, never once per cell: a 4×3 room is 12 cells
        // and the answer is the same for all of them (`draw`'s comment).
    });

    it('draws flat colour when the atlas is not in the registry', () => {
        // `loadSwatchAtlases` fetches at most two per room and a 404 is
        // remembered, so this is the steady state for a swatch whose atlas
        // the CDN does not have — never a throw, never an empty room.
        const { added } = build(room({ floor: ATLAS_REF, wallpaper: ATLAS_REF }));
        expect(added.filter(a => a.kind === 'image')).toEqual([]);
        expect(atDepth(added, INTERIOR_DEPTHS.floorSkin)).toHaveLength(4 * 2);
        expect(atDepth(added, INTERIOR_DEPTHS.wallSkin)).toHaveLength(4);
    });

    it('destroys every cell sprite on refresh — no strip outlives its room', () => {
        const { set, added } = build(room({ floor: SHEET_REF }), { swatchSkin: seaOnly });
        const first = added.length;
        set.refresh(room({ floor: SHEET_REF }));
        expect(added.slice(0, first).every(a => a.destroyed)).toBe(true);
        set.destroy();
        expect(added.every(a => a.destroyed)).toBe(true);
    });
});

// ─── the structure's own skin, the face and the light (ticket #1583) ───

/** The house style's two still fallbacks, as the dungeon loader keys them. */
const HOUSE_WALL_ATLAS = `dungeon:atlas:${HOME_STYLES.house.wall.tileset}`;
const HOUSE_FLOOR_ATLAS = `dungeon:atlas:${HOME_STYLES.house.floor.tileset}`;
const HOUSE_ATLASES = {
    textures: [HOUSE_WALL_ATLAS, HOUSE_FLOOR_ATLAS],
    frames: [`${HOUSE_WALL_ATLAS}|tileset_0_wall_7`, `${HOUSE_FLOOR_ATLAS}|tileset_0_floor_7`],
};

/**
 * A loaded style wall sheet, as the CDN ships it (2026-10-06): one 24×48
 * column, which the sheet pipeline cuts into two 24×24 ROW frames
 * ("vertical strip inferred") — `_000_000` is the crown and upper plaster,
 * `_001_000` the wainscot and baseboard.
 */
const houseWallSheet = (ref: SheetSwatchRef): AnimatedPropHandle | null =>
    ref.sheet === HOME_STYLES.house.wall.sheet
        ? handle({
              texture: 'sheet:objects:Wall_Home_House.None',
              stillFrame: 'Wall_Home_House.None_000_000.png',
              rowFrames: ['Wall_Home_House.None_000_000.png', 'Wall_Home_House.None_001_000.png'],
              anim: 'sheet:objects:Wall_Home_House.None:down@6r-1',
              frames: 1,
          })
        : null;

/** The same column, had the atlas kept it as one 24×48 frame. */
const houseWallOneFrame = (ref: SheetSwatchRef): AnimatedPropHandle | null => {
    const sheet = houseWallSheet(ref);
    return sheet && { ...sheet, rowFrames: [sheet.stillFrame] };
};

describe('an undecorated room draws its STRUCTURE, not a brown box (#1583)', () => {
    it('skins an unswatched room from the style’s still tiles, with no flat rectangle', () => {
        // The playtest's room: no wallpaper, no floor. It used to paint
        // 0x6b5a48 and 0xd9b06a; with the style's atlases in, it is planks.
        const { added } = build(room(), HOUSE_ATLASES);
        const floor = atDepth(added, INTERIOR_DEPTHS.floorSkin);
        const wall = atDepth(added, INTERIOR_DEPTHS.wallSkin);
        expect(floor).toHaveLength(4 * 2);
        expect(floor.every(a => a.kind === 'image' && a.args[0] === HOUSE_FLOOR_ATLAS)).toBe(true);
        // An atlas tile is a 16px cell, so the still fallback stacks twice.
        expect(wall).toHaveLength(4 * 2);
        expect(wall.every(a => a.kind === 'image' && a.args[0] === HOUSE_WALL_ATLAS)).toBe(true);
        expect([...floor, ...wall].some(a => a.kind === 'rectangle')).toBe(false);
    });

    it('draws a 32 px wall face: both row frames of a style wall sheet, top to bottom', () => {
        // Frame 0 alone, stretched over 32 px, was the crown and plaster at
        // double height with no wainscot — the column is two frames.
        const { added } = build(room(), { ...HOUSE_ATLASES, swatchSkin: houseWallSheet });
        const wall = atDepth(added, INTERIOR_DEPTHS.wallSkin);
        expect(wall).toHaveLength(4 * 2);
        for (const [i, half] of wall.entries()) {
            const x = Math.floor(i / 2);
            const row = i % 2;
            expect(half.kind).toBe('sprite');
            expect(half.args).toEqual([
                'sheet:objects:Wall_Home_House.None',
                `Wall_Home_House.None_00${row}_000.png`,
            ]);
            expect({ w: half.w, h: half.h }).toEqual({ w: CELL_PX, h: WALL_FACE_PX / 2 });
            expect(half.x).toBe(ORIGIN.x + x * CELL_PX);
            expect(half.y).toBe(ORIGIN.y + CELL_PX - WALL_FACE_PX + row * (WALL_FACE_PX / 2));
            // A face is a still picture; a row's animation is a direction.
            expect(half.played).toBeUndefined();
        }
    });

    it('draws a 32 px wall face: one 16×32 column per cell of a one-frame wall sheet', () => {
        const { added } = build(room(), { ...HOUSE_ATLASES, swatchSkin: houseWallOneFrame });
        const wall = atDepth(added, INTERIOR_DEPTHS.wallSkin);
        expect(wall).toHaveLength(4);
        for (const [x, column] of wall.entries()) {
            expect(column.kind).toBe('sprite');
            expect(column.args[0]).toBe('sheet:objects:Wall_Home_House.None');
            expect({ w: column.w, h: column.h }).toEqual({ w: CELL_PX, h: WALL_FACE_PX });
            expect(WALL_FACE_PX).toBe(32);
            // The face ends on row 0's bottom edge — the wall line — and
            // reaches one row ABOVE the room's origin.
            expect(column.x).toBe(ORIGIN.x + x * CELL_PX);
            expect(column.y).toBe(ORIGIN.y + CELL_PX - WALL_FACE_PX);
        }
    });

    it('asks for the STYLE’s atlases, so a tent is canvas and a house is planks', () => {
        build(room(), { style: HOME_STYLES.tent });
        expect(atlasKeyCalls).toEqual([
            HOME_STYLES.tent.floor.tileset,
            HOME_STYLES.tent.wall.tileset,
        ]);
        atlasKeyCalls = [];
        build(room(), { style: HOME_STYLES.house });
        expect(atlasKeyCalls).toEqual([
            HOME_STYLES.house.floor.tileset,
            HOME_STYLES.house.wall.tileset,
        ]);
        expect(HOME_STYLES.tent.wall.tileset).not.toBe(HOME_STYLES.house.wall.tileset);
    });

    it('lets a swatch the room DOES own win over the style', () => {
        const { added } = build(room({ floor: ATLAS_REF, wallpaper: ATLAS_REF }), {
            textures: [ATLAS_TEXTURE, ...HOUSE_ATLASES.textures],
            frames: [...ATLAS_FRAMES, ...HOUSE_ATLASES.frames],
            swatchSkin: houseWallSheet,
        });
        const skins = [
            ...atDepth(added, INTERIOR_DEPTHS.floorSkin),
            ...atDepth(added, INTERIOR_DEPTHS.wallSkin),
        ];
        expect(skins.every(a => a.args[0] === ATLAS_TEXTURE)).toBe(true);
    });

    it('still draws flat colour while the style’s art is on the wire', () => {
        const { added } = build(room());
        expect(atDepth(added, INTERIOR_DEPTHS.floorSkin).every(a => a.kind === 'rectangle')).toBe(
            true,
        );
        expect(atDepth(added, INTERIOR_DEPTHS.wallSkin)).toHaveLength(4);
    });

    it('covers the face with the void, so nothing outside shows above the wall', () => {
        const { added } = build(room());
        const voidRect = added[0];
        expect(voidRect.kind).toBe('rectangle');
        const [w, h] = voidRect.args as number[];
        // Centre-origin: its top edge is above the face's top edge.
        expect(voidRect.y - h / 2).toBeLessThan(ORIGIN.y + CELL_PX - WALL_FACE_PX);
        expect(w).toBeGreaterThan(4 * CELL_PX);
    });
});

describe('the lighting pass (#1583)', () => {
    const tuning = BALANCE.homeInterior;
    const layout = room({ w: 6, h: 4 });
    const door = roomDoor(layout);
    const rects = (depth: number) =>
        atDepth(build(layout).added, depth).filter(a => a.kind === 'rectangle');

    it('casts the wall’s contact shadow on floor row 1, darkest at the wall', () => {
        const bands = rects(INTERIOR_DEPTHS.shadow);
        expect(bands).toHaveLength(2);
        for (const band of bands) {
            expect(band.y).toBe(ORIGIN.y + CELL_PX);
            expect(band.args[0]).toBe(6 * CELL_PX);
            expect(band.args[2]).toBe(0x000000);
        }
        expect(bands.map(b => b.args[1])).toEqual([
            tuning.wallShadow.px,
            Math.ceil(tuning.wallShadow.px / 2),
        ]);
        // Over the floor and the rugs, under everything that stands.
        expect(INTERIOR_DEPTHS.shadow).toBeGreaterThan(INTERIOR_DEPTHS.rug);
        expect(INTERIOR_DEPTHS.shadow).toBeLessThan(INTERIOR_DEPTHS.wall);
    });

    it('lights the threshold instead of painting a dark square on it', () => {
        const lit = rects(INTERIOR_DEPTHS.threshold);
        expect(lit).toHaveLength(2);
        for (const glow of lit) {
            expect(glow.x).toBe(ORIGIN.x + door.x * CELL_PX);
            expect(glow.args[2]).toBe(tuning.door.colour);
        }
        expect(lit.map(glow => glow.args[3])).toEqual([tuning.door.alpha, tuning.door.sillAlpha]);
        const everything = build(layout).added;
        expect(everything.some(a => a.kind === 'rectangle' && a.args[2] === 0x3a2c20)).toBe(false);
    });

    it('trims both sides and the front, with a gap at the door', () => {
        const trim = rects(INTERIOR_DEPTHS.trim);
        const colour = homeStyleTrim('house');
        expect(trim.every(t => t.args[2] === colour)).toBe(true);
        const sides = trim.filter(t => t.args[0] === tuning.sidePx);
        expect(sides.map(side => side.x)).toEqual([
            ORIGIN.x,
            ORIGIN.x + 6 * CELL_PX - tuning.sidePx,
        ]);
        for (const side of sides) expect(side.y).toBe(ORIGIN.y + CELL_PX);

        const lip = trim.filter(t => t.args[1] === tuning.lipPx && t.args[0] !== tuning.sidePx);
        expect(lip).toHaveLength(2);
        for (const segment of lip) expect(segment.y).toBe(ORIGIN.y + 4 * CELL_PX - tuning.lipPx);
        const doorLeft = ORIGIN.x + door.x * CELL_PX;
        // Left segment ends at the door; right one starts a cell after it.
        expect(lip[0].x + (lip[0].args[0] as number)).toBe(doorLeft);
        expect(lip[1].x).toBe(doorLeft + CELL_PX);
        // The trim is the room's edge: residents and furniture stand over it.
        expect(INTERIOR_DEPTHS.trim).toBeLessThan(INTERIOR_DEPTHS.object);
    });

    it('takes its trim colour from the structure on screen', () => {
        const tent = atDepth(
            build(layout, { style: HOME_STYLES.tent }).added,
            INTERIOR_DEPTHS.trim,
        );
        expect(tent.every(t => t.args[2] === homeStyleTrim('tent'))).toBe(true);
        expect(homeStyleTrim('tent')).not.toBe(homeStyleTrim('house'));
    });
});

describe('the interior reports what the room DOES (doc 31 §2.2)', () => {
    it('resolves the rooms effects, and re-resolves them on refresh', () => {
        const { set } = build(room({ floor: SHEET_REF }), { swatchSkin: seaOnly });
        // `Sea_Cradle.None` as a FLOOR is the Stormy Sea Tidepool row.
        expect(set.effects()).toEqual({
            mood: 'restful',
            light: 'moonlit',
            bgm: 'explorers_of_sky/1-24-waterfall-cave',
        });

        // A carpet laid over it wins the fields it declares, and only those.
        set.refresh(room({ floor: SHEET_REF, placed: [at('carpet_gust', 0, 1)] }));
        expect(set.effects()).toEqual({
            mood: 'lively',
            light: 'dawn',
            bgm: 'explorers_of_sky/1-24-waterfall-cave',
        });
    });

    it('is empty for a room that declares nothing — every pre-D3 save', () => {
        const { set } = build(room({ floor: ATLAS_REF }));
        expect(set.effects()).toEqual({});
    });
});

// ─── the handle, over the real manifest ───

function loaderSetup(): { fake: FakePhaserScene; loader: SheetLoaderService } {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: AssetService,
                useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
            },
        ],
    });
    const fake = fakePhaserScene(makeSpriteManifest(['Idle']));
    const loader = TestBed.inject(SheetLoaderService);
    fake.seedJson('sheet_objects_manifest', OBJECTS_MANIFEST);
    loader.initFromCache(fake.scene);
    return { fake, loader };
}

describe('the handle behind an animated swatch (doc 31 §2.2)', () => {
    let fake: FakePhaserScene;
    let loader: SheetLoaderService;

    beforeEach(() => {
        ({ fake, loader } = loaderSetup());
    });

    it('reads the frame count and the frame names out of the manifest', async () => {
        const spec = { fps: SHEET_REF.fps, loop: true };
        await expect(ensureSheetStrip(fake.scene, loader, SHEET_REF.sheet, spec)).resolves.toBe(
            true,
        );
        const built = sheetStripHandle(fake.scene, loader, SHEET_REF.sheet, spec)!;
        expect(built.texture).toBe('sheet:objects:Sea_Cradle.None');
        expect(built.stillFrame).toBe('Sea_Cradle.None_000_000.png');
        // 6 frames is the fixture's number, not one typed here — the strip
        // is 384×64 at 64², and the phase maths divides by it.
        expect(built.frames).toBe(
            OBJECTS_MANIFEST.sheets.find(s => s.key === 'Sea_Cradle.None')!.frames_per_row,
        );
        // Looping, at the rate the SWATCH stated: a wall fill has no
        // furniture row, so `ANIMATED_OBJECTS` is not where its rate lives.
        expect(built.anim).toBe('sheet:objects:Sea_Cradle.None:down@6r-1');
    });

    it('is null until the atlas has landed, so the room draws its twin', () => {
        expect(sheetStripHandle(fake.scene, loader, SHEET_REF.sheet, { fps: 6, loop: true })).toBe(
            null,
        );
    });

    it('is null for a key the live manifest does not list — and asks for nothing', async () => {
        // Every D5 row (`Floor_MagmaCavern2.None` and friends) is in exactly
        // this state until the operator runs the exporter: no request, no
        // 404, no console noise, and a room that still has a theme.
        const spec = { fps: 8, loop: true };
        await expect(
            ensureSheetStrip(fake.scene, loader, 'Floor_MagmaCavern2.None', spec),
        ).resolves.toBe(false);
        expect(fake.loads).toEqual([]);
        expect(sheetStripHandle(fake.scene, loader, 'Floor_MagmaCavern2.None', spec)).toBe(null);
    });
});

describe('the yard is outdoors, never the room (owner playtest 2026-10-07)', () => {
    /** A 5×5 yard — tier 1's — with a swatch saved on it from before the store refused them. */
    const yard = (overrides: Partial<RoomLayout> = {}): RoomLayout =>
        room({ id: EXTERIOR_ID, w: 5, h: 5, floor: SHEET_REF, wallpaper: ATLAS_REF, ...overrides });
    const PAINTING = 'plot-forest-below';
    const CUT = yardGroundCut({ x: 180, y: 156 }, { w: 5, h: 5 }, { w: 504, h: 552 })!;
    const HOUSE = houseForTier('house', 1);
    const HOUSE_TEXTURE = 'sheet:objects:House.Flip';
    const ART: YardGroundArt = {
        ground: { texture: PAINTING, cut: CUT },
        house: { def: HOUSE, texture: HOUSE_TEXTURE, frame: 'House_000_000.png', door: { x: 40, y: 40 } },
    };
    /** Every interior picture the registry could offer: the swatch's atlas and all four styles'. */
    const INTERIOR_TEXTURES = [
        ATLAS_TEXTURE,
        ...Object.values(HOME_STYLES).flatMap(style => [
            `dungeon:atlas:${style.floor.tileset}`,
            `dungeon:atlas:${style.wall.tileset}`,
        ]),
    ];
    const INTERIOR_FRAMES = INTERIOR_TEXTURES.flatMap(key => [`${key}|tileset_0_floor_7`, `${key}|tileset_0_wall_7`]);

    function buildYard(layout = yard(), art: YardGroundArt = ART, style: HomeStyleDef = HOME_STYLES.house) {
        const swatchSkin = vi.fn(seaOnly);
        const built = build(layout, {
            textures: [...INTERIOR_TEXTURES, PAINTING, HOUSE_TEXTURE],
            frames: [...INTERIOR_FRAMES],
            swatchSkin,
            style,
            yardGround: () => art,
        });
        return { ...built, swatchSkin };
    }

    it.each(Object.values(HOME_STYLES).map(style => [style.id, style] as const))(
        'never resolves an interior surface key, in a %s, with every one of them loaded',
        (_id, style) => {
            const { added, swatchSkin } = buildYard(yard(), ART, style);
            expect(atlasKeyCalls).toEqual([]);
            expect(swatchSkin).not.toHaveBeenCalled();
            const keys = added.filter(a => a.kind === 'image' || a.kind === 'sprite').map(a => String(a.args[0]));
            for (const key of keys) expect(INTERIOR_TEXTURES).not.toContain(key);
            expect(keys.some(key => key.startsWith('sheet:objects:Floor_Home') || key.startsWith('sheet:objects:Wall_Home'))).toBe(false);
        },
    );

    it('stands on the camp painting, cut under its grid', () => {
        const { added } = buildYard();
        const ground = added.find(a => a.kind === 'image' && a.args[0] === PAINTING)!;
        expect(ground).toBeDefined();
        expect(ground.args[1]).toBe(`yard-ground:${CUT.region.x},${CUT.region.y},${CUT.region.w},${CUT.region.h}`);
        expect({ x: ground.x, y: ground.y }).toEqual({ x: ORIGIN.x + CUT.at.x, y: ORIGIN.y + CUT.at.y });
        expect(ground.depth).toBe(INTERIOR_DEPTHS.floorSkin);
    });

    it('falls back to generic grass with no painting — still never the floor', () => {
        const { added } = buildYard(yard(), { ground: null, house: null });
        const grass = added.find(a => a.kind === 'rectangle' && a.args[2] === BALANCE.homeYard.grass);
        expect(grass).toBeDefined();
        expect(added.some(a => a.kind === 'rectangle' && (a.args[2] === 0xd9b06a || a.args[2] === 0x6b5a48))).toBe(false);
        expect(atlasKeyCalls).toEqual([]);
    });

    it('has no wall face, no trim, no contact shadow and no lit threshold', () => {
        const { added } = buildYard();
        expect(atDepth(added, INTERIOR_DEPTHS.wallSkin)).toEqual([]);
        expect(atDepth(added, INTERIOR_DEPTHS.shadow)).toEqual([]);
        expect(atDepth(added, INTERIOR_DEPTHS.threshold)).toEqual([]);
        const colours = added.filter(a => a.kind === 'rectangle').map(a => a.args[2]);
        expect(colours).not.toContain(homeStyleTrim('house'));
        expect(colours).not.toContain(BALANCE.homeInterior.door.colour);
        // The margin is the open plot, dimmed — under the pieces, over the ground.
        const veil = added.filter(a => a.kind === 'rectangle' && a.args[2] === BALANCE.homeYard.veil.colour
            && a.args[3] === BALANCE.homeYard.veil.alpha);
        expect(veil).toHaveLength(4);
        for (const band of veil) expect(band.depth).toBe(INTERIOR_DEPTHS.trim);
    });

    it('stands the structure on its door, y-sorted with the pieces on that row', () => {
        const { added } = buildYard();
        const house = added.find(a => a.kind === 'sprite' && a.args[0] === HOUSE_TEXTURE)!;
        expect(house).toBeDefined();
        expect({ x: house.x, y: house.y }).toEqual({ x: ORIGIN.x + 40, y: ORIGIN.y + 40 });
        expect({ w: house.w, h: house.h }).toEqual(HOUSE.art);
        expect(house.depth).toBe(yardPaneHouseDepth(2));
    });

    it('keeps drawing its pieces — a yard-only one included', () => {
        const item = at('house_normal', 0, 3);
        const { added, set } = build(yard({ placed: [item] }), {
            textures: [PAINTING, 'furniture-house_normal'],
            yardGround: () => ART,
        });
        expect(added.some(a => a.kind === 'image' && a.args[0] === 'furniture-house_normal')).toBe(true);
        // …and a commit redraws the ground with them.
        set.refresh(yard({ placed: [item, at('pot', 4, 4)] }));
        const live = added.filter(a => !a.destroyed);
        expect(live.filter(a => a.kind === 'image' && a.args[0] === PAINTING)).toHaveLength(1);
        expect(atlasKeyCalls).toEqual([]);
    });

    it('a ROOM is still the room: the yard branch takes nothing from it', () => {
        const { added } = build(room(), { textures: [ATLAS_TEXTURE], frames: ATLAS_FRAMES, yardGround: () => ART });
        expect(added.some(a => a.args[0] === PAINTING || a.args[0] === HOUSE_TEXTURE)).toBe(false);
        expect(atDepth(added, INTERIOR_DEPTHS.wallSkin).length).toBeGreaterThan(0);
    });
});


describe('actual yard builder required-support failure', () => {
    it.each([false, true])('cleans every owned allocation when timber readiness is %s', ready => {
        const f = fakeScene(ready ? [GROUND_TIMBER_TEXTURE] : []);
        const pixels = new Uint8ClampedArray(24 * 24 * 4).fill(255);
        const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
            drawImage: vi.fn(), getImageData: () => ({ data: pixels }),
        } as unknown as CanvasRenderingContext2D);
        const texture = vi.spyOn(f.scene.textures, 'get').mockReturnValue({
            get: () => ({ realWidth: 24, realHeight: 24 }), getSourceImage: () => ({}),
            has: () => false, add: vi.fn(),
        } as unknown as Phaser.Textures.Texture);
        let count = 0;
        const image = vi.spyOn(f.scene.add, 'image').mockImplementation(() => {
            if (++count === 2) throw new Error('partial support allocation');
            return f.make('image', 0, 0, []) as unknown as Phaser.GameObjects.Image;
        });
        const supports = [0, 24].map(x => ({ at: { x, y: 0, w: 24, h: 24 }, source: { x: 0, y: 0, w: 24, h: 24 } }));
        try {
            expect(groundTimberReady(f.scene)).toBe(ready);
            expect(() => buildInteriorSet({ scene: f.scene, room: room({ id: EXTERIOR_ID }), style: HOME_STYLES.house,
                originX: 0, originY: 0, debug: false, text: () => { throw new Error('unexpected text'); }, nameOf: def => def.label,
                atlasKey: key => key, yardGround: () => ({ ground: null, house: null, supports }),
            })).toThrow(ready ? 'partial support allocation' : 'Required yard timber is unavailable');
            expect(f.added.every(object => object.destroyed)).toBe(true);
            if (!ready) expect(f.added).toHaveLength(0);
        } finally { image.mockRestore(); texture.mockRestore(); canvas.mockRestore(); }
    });
});
