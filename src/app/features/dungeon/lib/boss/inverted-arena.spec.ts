import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import { BALANCE } from '../../../../shared/config/balance.config';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import OBJECTS from '../../../../../testing/fixtures/objects-manifest.json';
import { STORY_PROPS, storyPropTextureKey } from '../../../story/scenes/story-backdrops';
import { LANTERN_ART } from '../../../story/scenes/story-lantern-art';
import { INVERTED_ARENAS, invertedArenaFor, type InvertedArenaPropArt } from '../../config/inverted-arena.config';
import { viewTurnOf } from '../../../../shared/lib/pokemon-sprite/view-turn';
import type { RotationGridLook } from '../dungeon-player/dungeon-player';
import { canvasTextures, roomTiles } from './arena-canvas.fixture';
import { ARENA_FLOOR_TEXTURE } from './arena-paint';
import { InvertedArena, quarterTurnsForShare } from './inverted-arena';

/**
 * Giratina's turned, inverted arena (doc 70 §14 item 11): the quarter turn
 * by the boss's HP share, the turn back on its fall, nothing turned under
 * Reduce motion, the input and the scene told the turn the view shows, the
 * floor painted over the tiles and nothing filtered on the camera, and the
 * props hung from the arena's tiles. Over a fake scene whose canvas textures
 * hold real pixels (`arena-canvas.fixture.ts`; the painting itself is
 * `arena-paint.spec.ts`).
 */

const ROW = INVERTED_ARENAS['world-abyss'];
const FRAME_MS = 1000 / 60;
const QUARTER = Math.PI / 2;
/** `buildBossArena`'s grid and room, in tiles. */
const GRID = { width: 21, height: 17 };
const ROOM = { left: 4, right: 16, top: 3, bottom: 13 };
const TILE_PX = tileToWorld(1) - tileToWorld(0);

/** The texture each art is drawn under, and the objects-pack sheet it is cut from (the door is a story prop). */
const ART_TEXTURE: Record<InvertedArenaPropArt, string> = {
    door: storyPropTextureKey('doorDusk'),
    lantern: LANTERN_ART.texture,
    kite: 'inverted-arena-kite',
    teapot: 'inverted-arena-teapot',
    swing: 'inverted-arena-swing',
};
const ART_SHEET: Partial<Record<InvertedArenaPropArt, string>> = {
    lantern: 'Lantern_Paper.None',
    kite: 'Toys_Kite.None',
    teapot: 'Extra_Teapot.None',
    swing: 'Swing_Rope.None',
};
/**
 * The frame of a sheet the objects-manifest fixture does not list yet. The
 * swing's is the uploaded file's (24x38, one frame, the ropes meeting at
 * its top center), as `docs/art/orders/2026-12-16-inverted-arena-swing.md`
 * ordered it (24 wide, 36 to 40 tall).
 */
const UNLISTED_FRAMES: Readonly<Record<string, { frame_width: number; frame_height: number }>> = {
    'Swing_Rope.None': { frame_width: 24, frame_height: 38 },
};

function imageStub(key: string, x: number, y: number) {
    const image = {
        key, x, y, angle: 0, alpha: 1, originX: 0.5, originY: 0.5, scale: 1, depth: 0, destroyed: false,
        onDestroy: [] as (() => void)[],
        once: (_event: string, run: () => void) => (image.onDestroy.push(run), image),
        setAlpha: (a: number) => ((image.alpha = a), image),
        setOrigin: (ox: number, oy = ox) => ((image.originX = ox), (image.originY = oy), image),
        setScale: (s: number) => ((image.scale = s), image),
        setDepth: (d: number) => ((image.depth = d), image),
        setAngle: (a: number) => ((image.angle = a), image),
        destroy: () => {
            image.destroyed = true;
            for (const run of image.onDestroy.splice(0)) run();
        },
    };
    return image;
}

function fakeScene(opts: { canvas?: boolean; art?: boolean; cached?: boolean }) {
    const events = new TestEventEmitter();
    const canvas = canvasTextures({ canvas: opts.canvas, loaded: () => opts.art !== false && opts.cached !== false });
    const filter = vi.fn();
    const camera = {
        width: 800, height: 450, rotation: 0,
        setRotation(radians: number) { camera.rotation = radians; return camera; },
        filters: { internal: { addColorMatrix: filter } },
    };
    const images: ReturnType<typeof imageStub>[] = [];
    const loader = Object.assign(new TestEventEmitter(), { image: vi.fn(), isLoading: () => false, start: vi.fn() });
    const scene = {
        renderer: { gl: {} },
        cameras: { main: camera },
        add: {
            image: (x: number, y: number, key: string) => {
                const image = imageStub(key, x, y);
                images.push(image);
                return image;
            },
        },
        // The art already in the cache (or, `art: false`, no asset joiner at
        // all; `cached: false`, a joiner and nothing cached, so it is fetched).
        assetUrl: opts.art === false ? undefined : (path: string) => `https://cdn.test/${path}`,
        load: loader,
        textures: canvas.textures,
        time: { delayedCall: vi.fn() },
        events,
    } as unknown as Phaser.Scene;
    return {
        scene, camera, filter, events, made: canvas.made,
        floors: () => images.filter(image => image.key === ARENA_FLOOR_TEXTURE),
        props: () => images.filter(image => image.key !== ARENA_FLOOR_TEXTURE),
    };
}

function arena(opts: { canvas?: boolean; art?: boolean; cached?: boolean; share?: number | null; reduced?: boolean } = {}) {
    const h = fakeScene(opts);
    const state = { share: opts.share ?? 1 as number | null, reduced: opts.reduced ?? false, tiles: roomTiles() as ReturnType<typeof roomTiles> | null };
    const grids: (RotationGridLook | null)[] = [];
    const inputTurns: number[] = [];
    const subject = new InvertedArena(h.scene, ROW, {
        bossHpShare: () => state.share,
        reducedMotion: () => state.reduced,
        turnInput: turns => inputTurns.push(turns),
        tiles: () => state.tiles,
        gridLook: look => grids.push(look),
    });
    /** `ms` of frames at 60 fps, through the scene's own update event. */
    const run = (ms: number) => {
        for (let t = 0; t < ms; t += FRAME_MS) h.events.emit('update', 0, FRAME_MS);
    };
    const lastInput = () => inputTurns[inputTurns.length - 1];
    return { ...h, state, subject, run, inputTurns, lastInput, lastGrid: () => grids[grids.length - 1] };
}

/** Long enough for any turn here (at most two quarters) and the inversion to land. */
const SETTLE_MS = BALANCE.invertedArena.quarterTurnMs * 2 + BALANCE.invertedArena.invertMs + 200;

describe('quarterTurnsForShare', () => {
    it.each([
        [1, 0], [0.9, 0], [0.67, 0], [0.66, 1], [0.5, 1], [0.34, 1], [0.33, 2], [0.05, 2], [0, 0], [-1, 0],
    ])('a boss at %s of its HP has turned the view %s quarter turns', (share, turns) => {
        expect(quarterTurnsForShare(ROW, share)).toBe(turns);
    });
});

describe('the inverted arena config', () => {
    it('has World Abyss and nothing else', () => {
        expect(Object.keys(INVERTED_ARENAS)).toEqual(['world-abyss']);
        expect(invertedArenaFor('world-abyss')).toBe(ROW);
        for (const id of ['tiny-woods', 'mt-thunder', 'silent-chasm', 'hidden-land', 'constructor', '', null, undefined]) {
            expect(invertedArenaFor(id)).toBeNull();
        }
    });

    it('turns 90° and then 180°, and hangs all five props: the door, the lantern, the kite, the teapot and the swing', () => {
        expect(ROW.quarterTurnAt).toEqual([0.66, 0.33]);
        expect(new Set(ROW.props.map(p => p.art))).toEqual(new Set(['door', 'lantern', 'kite', 'teapot', 'swing']));
        // No two swing together.
        expect(new Set(ROW.props.map(p => p.swayPhase)).size).toBe(ROW.props.length);
    });

    it('every prop hangs in the walls\' dark', () => {
        const tiles = new Set<string>();
        // The room and its one-tile wall, in world px.
        const lit = {
            left: (ROOM.left - 1) * TILE_PX,
            right: (ROOM.right + 2) * TILE_PX,
            top: (ROOM.top - 1) * TILE_PX,
            bottom: (ROOM.bottom + 2) * TILE_PX,
        };
        for (const prop of ROW.props) {
            const { x, y } = prop.tile;
            const where = `${prop.art} at ${x},${y}`;
            expect(x >= 0 && x < GRID.width && y >= 0 && y < GRID.height, `${where}: on the grid`).toBe(true);
            const inRoom = x >= ROOM.left && x <= ROOM.right && y >= ROOM.top && y <= ROOM.bottom;
            expect(inRoom, `${where}: off the room`).toBe(false);
            expect(tiles.has(`${x},${y}`), `${where}: a tile of its own`).toBe(false);
            tiles.add(`${x},${y}`);

            const sheetKey = ART_SHEET[prop.art];
            if (!sheetKey) continue;
            const sheet = OBJECTS.sheets.find(s => s.key === sheetKey) ?? UNLISTED_FRAMES[sheetKey];
            expect(sheet, `${sheetKey} in the objects manifest`).toBeDefined();
            if (!sheet) continue;
            const halfWidth = (sheet.frame_width * prop.scale) / 2;
            const drawn = {
                left: tileToWorld(x) - halfWidth,
                right: tileToWorld(x) + halfWidth,
                top: tileToWorld(y),
                bottom: tileToWorld(y) + sheet.frame_height * prop.scale,
            };
            const clear = drawn.right <= lit.left || drawn.left >= lit.right || drawn.bottom <= lit.top || drawn.top >= lit.bottom;
            expect(clear, `${where}: drawn ${JSON.stringify(drawn)} clear of the room and its wall ${JSON.stringify(lit)}`).toBe(true);
        }
    });
});

describe('InvertedArena', () => {
    it('fades its own floor in over the tiles, and filters nothing: the fighters keep their colors', () => {
        const h = arena();
        const [floor] = h.floors();
        expect(h.state.tiles!.laid).toEqual([floor]);
        expect(floor.alpha).toBe(0);
        h.run(BALANCE.invertedArena.invertMs / 2);
        expect(floor.alpha).toBeGreaterThan(0.3);
        expect(floor.alpha).toBeLessThan(0.7);
        h.run(BALANCE.invertedArena.invertMs);
        expect(floor.alpha).toBe(1);
        expect(h.subject.snapshot()).toMatchObject({ painted: true, inversion: 1 });
        expect(h.filter).not.toHaveBeenCalled();
    });

    it('leaves the plain floor where it cannot be painted, and still turns', () => {
        const h = arena({ canvas: false, share: 0.5 });
        h.run(SETTLE_MS);
        expect(h.floors()).toEqual([]);
        expect(h.subject.snapshot()).toMatchObject({ painted: false, turns: 1 });
    });

    it('paints a rebuilt floor again, once, and waits out the gap before it', () => {
        const h = arena();
        h.run(SETTLE_MS);
        h.state.tiles = null;
        h.run(FRAME_MS * 3);
        expect(h.floors()).toHaveLength(1);
        const rebuilt = roomTiles();
        h.state.tiles = rebuilt;
        h.run(FRAME_MS * 3);
        const [before, after] = h.floors();
        expect(before.destroyed).toBe(true);
        expect(rebuilt.laid).toEqual([after]);
        expect(after.alpha).toBe(1);
        expect(h.made.has(ARENA_FLOOR_TEXTURE)).toBe(true);
    });

    it('rules the Face grid over the open floor in the arena\'s color, and gives the usual one back', () => {
        const h = arena();
        h.run(FRAME_MS);
        const look = h.lastGrid();
        expect(look).toEqual({ ...ROW.grid, tiles: { left: 2, top: 2, right: 4, bottom: 3 } });
        h.run(FRAME_MS);
        // The same object each frame: the leader compares it by identity.
        expect(h.lastGrid()).toBe(look);
        h.subject.destroy();
        expect(h.lastGrid()).toBeNull();
    });

    it('tells the scene the turn, for the bodies that stand upright in it', () => {
        const h = arena({ share: 0.2 });
        h.run(SETTLE_MS);
        expect(viewTurnOf(h.scene).quarters).toBe(2);
        expect(viewTurnOf(h.scene).radians).toBeCloseTo(Math.PI, 9);
        h.subject.destroy();
        expect(viewTurnOf(h.scene)).toEqual({ radians: 0, quarters: 0 });
    });

    it('turns the view a quarter at two thirds of the boss\'s HP and a half at one third, and the input with it', () => {
        const h = arena();
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBe(0);
        expect(h.lastInput()).toBe(0);

        h.state.share = 0.6;
        h.run(BALANCE.invertedArena.quarterTurnMs / 4);
        // Eased, not cut: a quarter of the way there, and the input still as pressed.
        expect(h.camera.rotation).toBeGreaterThan(0);
        expect(h.camera.rotation).toBeLessThan(QUARTER);
        expect(h.lastInput()).toBe(0);
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBeCloseTo(QUARTER, 9);
        expect(h.lastInput()).toBe(1);

        h.state.share = 0.2;
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBeCloseTo(Math.PI, 9);
        expect(h.lastInput()).toBe(2);
        expect(h.subject.snapshot()).toMatchObject({ targetTurns: 2, inputTurns: 2 });
    });

    it('switches the input at a turn\'s halfway point', () => {
        const h = arena({ share: 0.5 });
        h.run(BALANCE.invertedArena.quarterTurnMs * 0.4);
        expect(h.lastInput()).toBe(0);
        h.run(BALANCE.invertedArena.quarterTurnMs * 0.2);
        expect(h.lastInput()).toBe(1);
    });

    it('never turns back while the boss stands: a heal keeps the turn, and so does an unreadable board', () => {
        const h = arena({ share: 0.2 });
        h.run(SETTLE_MS);
        h.state.share = 0.9;
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBeCloseTo(Math.PI, 9);
        // A rebuild's gap, or the fallen boss already off the board.
        h.state.share = null;
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBeCloseTo(Math.PI, 9);
        expect(h.lastInput()).toBe(2);
    });

    it('turns back to 0° when the boss falls, and the input with it', () => {
        const h = arena({ share: 0.2 });
        h.run(SETTLE_MS);
        h.state.share = 0;
        h.run(BALANCE.invertedArena.quarterTurnMs / 2);
        expect(h.camera.rotation).toBeGreaterThan(0);
        expect(h.camera.rotation).toBeLessThan(Math.PI);
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBe(0);
        expect(h.lastInput()).toBe(0);
        // Fallen is fallen: a share read after it turns nothing.
        h.state.share = 0.1;
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBe(0);
        // The arena keeps its colors until it ends.
        expect(h.subject.snapshot()).toMatchObject({ active: true, inversion: 1 });
    });

    it('never turns under Reduce motion, and still changes color', () => {
        const h = arena({ share: 0.2, reduced: true });
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBe(0);
        expect(h.inputTurns.every(turns => turns === 0)).toBe(true);
        expect(h.subject.snapshot()).toMatchObject({ painted: true, inversion: 1 });
    });

    it('cuts the turn back when Reduce motion is switched on mid-fight', () => {
        const h = arena({ share: 0.5 });
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBeCloseTo(QUARTER, 9);
        h.state.reduced = true;
        h.run(FRAME_MS);
        expect(h.camera.rotation).toBe(0);
        expect(h.lastInput()).toBe(0);
    });

    it('hangs the door, the paper lantern, the kite, the teapot and the swing from their tiles, swinging from the top edge', async () => {
        const h = arena();
        await h.subject.propsHung;
        expect(h.props()).toHaveLength(ROW.props.length);
        ROW.props.forEach((prop, i) => {
            const image = h.props()[i];
            // Each its art's own dimmed copy.
            expect(image.key).toBe(`${ART_TEXTURE[prop.art]}:hanging`);
            expect({ x: image.x, y: image.y }).toEqual({ x: tileToWorld(prop.tile.x), y: tileToWorld(prop.tile.y) });
            expect({ originX: image.originX, originY: image.originY, scale: image.scale }).toEqual({ originX: 0.5, originY: 0, scale: prop.scale });
        });
        expect(STORY_PROPS.doorDusk).toBe('Door_Dusk.None');
        expect(LANTERN_ART.path).toBe('objects/Lantern_Paper.None.png');
        const angles = () => h.props().map(image => image.angle);
        const before = angles();
        h.run(BALANCE.invertedArena.swayPeriodMs / 4);
        expect(angles()).not.toEqual(before);
        for (const angle of angles()) expect(Math.abs(angle)).toBeLessThanOrEqual(BALANCE.invertedArena.swayDegrees);
    });

    it('fetches each art from its CDN path under the arena\'s texture key', () => {
        const h = arena({ cached: false });
        const asked = new Map((h.scene.load.image as unknown as ReturnType<typeof vi.fn>).mock.calls.map(([key, url]) => [key, url]));
        expect(asked.get('inverted-arena-kite')).toBe('https://cdn.test/objects/Toys_Kite.None.png');
        expect(asked.get('inverted-arena-teapot')).toBe('https://cdn.test/objects/Extra_Teapot.None.png');
        expect(asked.get('inverted-arena-swing')).toBe('https://cdn.test/objects/Swing_Rope.None.png');
        expect(asked.get(LANTERN_ART.texture)).toBe(`https://cdn.test/${LANTERN_ART.path}`);
        expect(asked.get(storyPropTextureKey('doorDusk'))).toBe(`https://cdn.test/objects/${STORY_PROPS.doorDusk}.png`);
        h.subject.destroy();
    });

    it('holds the props still under Reduce motion', async () => {
        const h = arena({ reduced: true });
        await h.subject.propsHung;
        h.run(BALANCE.invertedArena.swayPeriodMs / 3);
        expect(h.props().map(image => image.angle)).toEqual(ROW.props.map(() => 0));
    });

    it('hangs nothing when the art is not there, and the rest still works', async () => {
        const h = arena({ art: false, share: 0.5 });
        await h.subject.propsHung;
        expect(h.props()).toEqual([]);
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBeCloseTo(QUARTER, 9);
    });

    it('ends by turning back and giving the colors back, then takes everything down', async () => {
        const h = arena({ share: 0.2 });
        await h.subject.propsHung;
        h.run(SETTLE_MS);
        h.subject.end();
        h.run(FRAME_MS * 3);
        expect(h.subject.active).toBe(true);
        expect(h.camera.rotation).toBeGreaterThan(0);
        h.run(SETTLE_MS);
        expect(h.subject.active).toBe(false);
        expect(h.camera.rotation).toBe(0);
        expect(h.lastInput()).toBe(0);
        expect(h.made.has(ARENA_FLOOR_TEXTURE)).toBe(false);
        expect([...h.props(), ...h.floors()].every(image => image.destroyed)).toBe(true);
        // Inert afterwards: no listener left on the scene.
        const writes = h.inputTurns.length;
        h.run(SETTLE_MS);
        expect(h.inputTurns.length).toBe(writes);
    });

    it('ends at once under Reduce motion', () => {
        const h = arena({ reduced: true });
        h.run(SETTLE_MS);
        h.subject.end();
        expect(h.subject.active).toBe(false);
        expect(h.floors().every(image => image.destroyed)).toBe(true);
    });

    it('takes itself down with the scene, the camera straight and the input as pressed', () => {
        const h = arena({ share: 0.2 });
        h.run(SETTLE_MS);
        h.events.emit('shutdown');
        expect(h.subject.active).toBe(false);
        expect(h.camera.rotation).toBe(0);
        expect(h.lastInput()).toBe(0);
        expect(h.floors().every(image => image.destroyed)).toBe(true);
    });

    it('hangs no prop whose art lands after the arena was taken down', async () => {
        const h = arena();
        h.subject.destroy();
        await h.subject.propsHung;
        expect(h.props()).toEqual([]);
    });
});
