import { describe, beforeEach, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
// Real Phaser cannot be imported under jsdom (`phaser.mock.ts`), and
// `SheetLoaderService` reaches for `Phaser.Loader.Events`.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { AssetService } from '../../services/asset.service';
import { SheetLoaderService } from '../../../shared/lib/dungeon/sheets/sheet-loader.service';
import {
    ensureSheetStrip,
    sheetStripHandle,
} from '../../../shared/lib/dungeon/sheets/animated-prop';
import type { AnimatedPropHandle } from '../../../shared/lib/dungeon/sheets/animated-prop';
import {
    fakePhaserScene,
    makeSpriteManifest,
    type FakePhaserScene,
} from '../../../../testing/phaser-scene.fake';
import OBJECTS_MANIFEST from '../../../../testing/fixtures/objects-manifest.json';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { CELL_PX } from '../../../shared/lib/home/furniture-draw';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home/placement';
import type { SheetSwatchRef, SwatchRef } from '../../../shared/config/swatch-registry';
import { buildInteriorSet, INTERIOR_DEPTHS } from './interior-set';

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
    } = {},
) {
    const { scene, added, make } = fakeScene(options.textures ?? [], options.frames ?? []);
    const set = buildInteriorSet({
        scene,
        room: layout,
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
    });
    return { set, added };
}

/** Tilesets `skinFor` asked the scene to name a key for, this build. */
let atlasKeyCalls: string[] = [];
beforeEach(() => {
    atlasKeyCalls = [];
});

describe('interior placement redraw', () => {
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
        anim: 'sheet:objects:Sea_Cradle.None:down@6r-1',
        frames: 6,
        spec: { fps: 6, loop: true },
        ...overrides,
    };
}

const ATLAS_TEXTURE = 'dungeon:atlas:StormySea1';
const ATLAS_FRAMES = [
    `${ATLAS_TEXTURE}|tileset_0_floor_0`,
    `${ATLAS_TEXTURE}|tileset_0_wall_0`,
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
        const { added } = build(room({ floor: SHEET_REF }), {
            swatchSkin: () => handle(),
        });
        const sprites = added.filter(a => a.kind === 'sprite');
        // 4 wide × 2 floor rows (row 0 is the back wall, still flat colour).
        expect(sprites).toHaveLength(8);
        for (const sprite of sprites) {
            expect(sprite.args[0]).toBe('sheet:objects:Sea_Cradle.None');
            expect(sprite.depth).toBe(INTERIOR_DEPTHS.floorSkin);
            expect({ w: sprite.w, h: sprite.h }).toEqual({ w: CELL_PX, h: CELL_PX });
        }
        // The wall row is untouched by a FLOOR swatch.
        expect(added.filter(a => a.kind === 'sprite' && a.y === ORIGIN.y)).toEqual([]);
    });

    it('phases each cell from the cell, so a wall does not pulse in lockstep', () => {
        const { added } = build(room({ floor: SHEET_REF }), { swatchSkin: () => handle() });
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
        const first = build(room({ floor: SHEET_REF }), { swatchSkin: () => handle() });
        const second = build(room({ floor: SHEET_REF }), { swatchSkin: () => handle() });
        const delays = (r: typeof first) =>
            r.added.filter(a => a.kind === 'sprite').map(a => a.played?.delay);
        expect(delays(first)).toEqual(delays(second));
    });

    it('holds frame 0 under reduced motion, and still draws the room', () => {
        const { added } = build(room({ floor: SHEET_REF }), {
            swatchSkin: () => handle(),
            reducedMotion: true,
        });
        const sprites = added.filter(a => a.kind === 'sprite');
        expect(sprites).toHaveLength(8);
        for (const sprite of sprites) {
            expect(sprite.played, 'an animation played under reduced motion').toBeUndefined();
            expect(sprite.frame).toBe('Sea_Cradle.None_000_000.png');
        }
    });

    it('skins the WALL row from an animated wallpaper', () => {
        const { added } = build(room({ wallpaper: SHEET_REF }), { swatchSkin: () => handle() });
        const sprites = added.filter(a => a.kind === 'sprite');
        expect(sprites).toHaveLength(4);
        for (const sprite of sprites) {
            expect(sprite.y).toBe(ORIGIN.y);
            expect(sprite.depth).toBe(INTERIOR_DEPTHS.wallSkin);
        }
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
        expect(images[0].args).toEqual([ATLAS_TEXTURE, 'tileset_0_floor_0']);
    });

    it('falls back to flat colour when neither the strip nor the atlas is in', () => {
        const { added } = build(room({ floor: SHEET_REF }), { swatchSkin: () => null });
        expect(added.filter(a => a.kind === 'sprite')).toEqual([]);
        expect(added.filter(a => a.kind === 'image')).toEqual([]);
        // Every cell plus the void rectangle and the doorway.
        expect(added.filter(a => a.kind === 'rectangle').length).toBe(4 * 3 + 2);
    });

    it('still draws a plain atlas swatch exactly as it did before D3', () => {
        const { added } = build(room({ floor: ATLAS_REF, wallpaper: ATLAS_REF }), {
            textures: [ATLAS_TEXTURE],
            frames: ATLAS_FRAMES,
        });
        const images = added.filter(a => a.kind === 'image');
        expect(images).toHaveLength(12);
        expect(images.filter(i => i.args[1] === 'tileset_0_wall_0')).toHaveLength(4);
        expect(images.filter(i => i.args[1] === 'tileset_0_floor_0')).toHaveLength(8);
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
        expect(added.filter(a => a.kind === 'rectangle').length).toBe(4 * 3 + 2);
    });

    it('destroys every cell sprite on refresh — no strip outlives its room', () => {
        const { set, added } = build(room({ floor: SHEET_REF }), { swatchSkin: () => handle() });
        const first = added.length;
        set.refresh(room({ floor: SHEET_REF }));
        expect(added.slice(0, first).every(a => a.destroyed)).toBe(true);
        set.destroy();
        expect(added.every(a => a.destroyed)).toBe(true);
    });
});

describe('the interior reports what the room DOES (doc 31 §2.2)', () => {
    it('resolves the rooms effects, and re-resolves them on refresh', () => {
        const { set } = build(room({ floor: SHEET_REF }), { swatchSkin: () => handle() });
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
