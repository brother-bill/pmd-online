import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import { BALANCE } from '../../../../shared/config/balance.config';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { STORY_PROPS, storyPropTextureKey } from '../../../story/scenes/story-backdrops';
import { LANTERN_ART } from '../../../story/scenes/story-lantern-art';
import { INVERTED_ARENAS, invertedArenaFor } from '../../config/inverted-arena.config';
import { INVERTED_ARENA_WASH_COLOR, InvertedArena, quarterTurnsForShare } from './inverted-arena';

/**
 * Giratina's turned, inverted arena (doc 70 §14 item 11): the quarter turn
 * by the boss's HP share, the turn back on its fall, nothing turned under
 * Reduce motion, the input told the turn the view shows, and the props
 * hung from the arena's tiles. Over a fake scene, as `graypatch-wash.spec.ts`
 * drives the wash: a WebGL one whose filter list records, and a Canvas one.
 */

const ROW = INVERTED_ARENAS['world-abyss'];
const FRAME_MS = 1000 / 60;
const QUARTER = Math.PI / 2;

function imageStub(key: string, x: number, y: number) {
    const image = {
        key, x, y, angle: 0, originX: 0.5, originY: 0.5, scale: 1, depth: 0, destroyed: false,
        setOrigin: (ox: number, oy: number) => ((image.originX = ox), (image.originY = oy), image),
        setScale: (s: number) => ((image.scale = s), image),
        setDepth: (d: number) => ((image.depth = d), image),
        setAngle: (a: number) => ((image.angle = a), image),
        destroy: () => void (image.destroyed = true),
    };
    return image;
}

function rectStub(color: number) {
    const rect = {
        color, alpha: 1, depth: 0, scrollFactor: 1, destroyed: false,
        setScrollFactor: (f: number) => ((rect.scrollFactor = f), rect),
        setDepth: (d: number) => ((rect.depth = d), rect),
        setAlpha: (a: number) => ((rect.alpha = a), rect),
        destroy: () => void (rect.destroyed = true),
    };
    return rect;
}

function fakeScene(opts: { webgl: boolean; art?: boolean }) {
    const events = new TestEventEmitter();
    const matrixCalls: string[] = [];
    const filters = {
        list: [] as object[],
        removed: [] as object[],
        addColorMatrix: () => {
            const matrix = { alpha: 1, negative: () => (matrixCalls.push('negative'), matrix) };
            const filter = { colorMatrix: matrix };
            filters.list.push(filter);
            return filter;
        },
        remove: (filter: object) => {
            filters.list.splice(filters.list.indexOf(filter), 1);
            filters.removed.push(filter);
            return filters;
        },
    };
    const camera = {
        width: 800, height: 450, rotation: 0,
        setRotation(radians: number) { camera.rotation = radians; return camera; },
        filters: opts.webgl ? { internal: filters } : undefined,
    };
    const images: ReturnType<typeof imageStub>[] = [];
    const rects: ReturnType<typeof rectStub>[] = [];
    const loader = Object.assign(new TestEventEmitter(), { image: vi.fn(), isLoading: () => false, start: vi.fn() });
    const scene = {
        renderer: opts.webgl ? { gl: {} } : {},
        cameras: { main: camera },
        add: {
            image: (x: number, y: number, key: string) => {
                const image = imageStub(key, x, y);
                images.push(image);
                return image;
            },
            rectangle: (_x: number, _y: number, _w: number, _h: number, color: number) => {
                const rect = rectStub(color);
                rects.push(rect);
                return rect;
            },
        },
        // The art already in the cache (or, `art: false`, no asset joiner at all).
        assetUrl: opts.art === false ? undefined : (path: string) => `https://cdn.test/${path}`,
        load: loader,
        textures: { exists: () => opts.art !== false },
        time: { delayedCall: vi.fn() },
        events,
    } as unknown as Phaser.Scene;
    return { scene, camera, filters, matrixCalls, images, rects, events };
}

function arena(opts: { webgl?: boolean; art?: boolean; share?: number | null; reduced?: boolean } = {}) {
    const h = fakeScene({ webgl: opts.webgl ?? true, art: opts.art });
    const state = { share: opts.share ?? 1 as number | null, reduced: opts.reduced ?? false };
    const inputTurns: number[] = [];
    const subject = new InvertedArena(h.scene, ROW, {
        bossHpShare: () => state.share,
        reducedMotion: () => state.reduced,
        turnInput: turns => inputTurns.push(turns),
    });
    /** `ms` of frames at 60 fps, through the scene's own update event. */
    const run = (ms: number) => {
        for (let t = 0; t < ms; t += FRAME_MS) h.events.emit('update', 0, FRAME_MS);
    };
    const lastInput = () => inputTurns[inputTurns.length - 1];
    return { ...h, state, subject, run, inputTurns, lastInput };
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

    it('turns 90° and then 180°, and hangs only the props that have art, off the room', () => {
        expect(ROW.quarterTurnAt).toEqual([0.66, 0.33]);
        expect(new Set(ROW.props.map(p => p.art))).toEqual(new Set(['door', 'lantern']));
        for (const prop of ROW.props) {
            const inRoom = prop.tile.x >= 4 && prop.tile.x <= 16 && prop.tile.y >= 3 && prop.tile.y <= 13;
            expect(inRoom, `${prop.art} at ${prop.tile.x},${prop.tile.y}`).toBe(false);
        }
    });
});

describe('InvertedArena', () => {
    it('turns the colors negative through a camera ColorMatrix, faded in', () => {
        const h = arena();
        expect(h.subject.mode).toBe('filter');
        expect(h.filters.list).toHaveLength(1);
        expect(h.matrixCalls).toEqual(['negative']);
        const matrix = (h.filters.list[0] as { colorMatrix: { alpha: number } }).colorMatrix;
        expect(matrix.alpha).toBe(0);
        h.run(BALANCE.invertedArena.invertMs / 2);
        expect(matrix.alpha).toBeGreaterThan(0.3);
        expect(matrix.alpha).toBeLessThan(0.7);
        h.run(BALANCE.invertedArena.invertMs);
        expect(matrix.alpha).toBe(1);
        expect(h.subject.snapshot().inversion).toBe(1);
    });

    it('falls back to a flat wash with no WebGL filters', () => {
        const h = arena({ webgl: false });
        expect(h.subject.mode).toBe('overlay');
        expect(h.rects).toHaveLength(1);
        expect(h.rects[0].color).toBe(INVERTED_ARENA_WASH_COLOR);
        expect(h.rects[0].scrollFactor).toBe(0);
        h.run(SETTLE_MS);
        expect(h.rects[0].alpha).toBeCloseTo(0.45, 6);
        h.subject.destroy();
        expect(h.rects[0].destroyed).toBe(true);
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
        // The colors stay negative until the arena ends.
        expect(h.subject.snapshot()).toMatchObject({ active: true, inversion: 1 });
    });

    it('never turns under Reduce motion, and still inverts', () => {
        const h = arena({ share: 0.2, reduced: true });
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBe(0);
        expect(h.inputTurns.every(turns => turns === 0)).toBe(true);
        expect(h.subject.snapshot().inversion).toBe(1);
        expect(h.matrixCalls).toEqual(['negative']);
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

    it('hangs the door and the paper lantern from their tiles, swinging from the top edge', async () => {
        const h = arena();
        await h.subject.propsHung;
        expect(h.images).toHaveLength(ROW.props.length);
        ROW.props.forEach((prop, i) => {
            const image = h.images[i];
            expect(image.key).toBe(prop.art === 'door' ? storyPropTextureKey('doorDusk') : LANTERN_ART.texture);
            expect({ x: image.x, y: image.y }).toEqual({ x: tileToWorld(prop.tile.x), y: tileToWorld(prop.tile.y) });
            expect({ originX: image.originX, originY: image.originY, scale: image.scale }).toEqual({ originX: 0.5, originY: 0, scale: prop.scale });
        });
        expect(STORY_PROPS.doorDusk).toBe('Door_Dusk.None');
        expect(LANTERN_ART.path).toBe('objects/Lantern_Paper.None.png');
        const angles = () => h.images.map(image => image.angle);
        const before = angles();
        h.run(BALANCE.invertedArena.swayPeriodMs / 4);
        expect(angles()).not.toEqual(before);
        for (const angle of angles()) expect(Math.abs(angle)).toBeLessThanOrEqual(BALANCE.invertedArena.swayDegrees);
    });

    it('holds the props still under Reduce motion', async () => {
        const h = arena({ reduced: true });
        await h.subject.propsHung;
        h.run(BALANCE.invertedArena.swayPeriodMs / 3);
        expect(h.images.map(image => image.angle)).toEqual(ROW.props.map(() => 0));
    });

    it('hangs nothing when the art is not there, and the rest still works', async () => {
        const h = arena({ art: false, share: 0.5 });
        await h.subject.propsHung;
        expect(h.images).toEqual([]);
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
        expect(h.filters.list).toEqual([]);
        expect(h.filters.removed).toHaveLength(1);
        expect(h.images.every(image => image.destroyed)).toBe(true);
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
        expect(h.filters.list).toEqual([]);
    });

    it('takes itself down with the scene, the camera straight and the input as pressed', () => {
        const h = arena({ share: 0.2 });
        h.run(SETTLE_MS);
        h.events.emit('shutdown');
        expect(h.subject.active).toBe(false);
        expect(h.camera.rotation).toBe(0);
        expect(h.lastInput()).toBe(0);
        expect(h.filters.list).toEqual([]);
    });

    it('hangs no prop whose art lands after the arena was taken down', async () => {
        const h = arena();
        h.subject.destroy();
        await h.subject.propsHung;
        expect(h.images).toEqual([]);
    });
});
