import { afterEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { BALANCE } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import { canvasTextures, roomTiles } from '../lib/boss/arena-canvas.fixture';
import { BossFloor, type BossFloorHost } from './boss-floor';

/**
 * `BossFloor`'s hold on Giratina's turned, inverted arena (doc 70 §14 item
 * 11, `inverted-arena.ts`): mounted on World Abyss as the fight starts and on
 * no other arena, turned by the boss HP on this client's board, its turn
 * handed to the leader's input, and ended by the outro (or a Pit trial won)
 * and dropped with the scene. The arena's own behavior is
 * `lib/boss/inverted-arena.spec.ts`.
 */

const FRAME_MS = 1000 / 60;
const SETTLE_MS = BALANCE.invertedArena.quarterTurnMs * 2 + BALANCE.invertedArena.invertMs + 200;

function stage() {
    const events = new TestEventEmitter();
    const camera = {
        width: 800, height: 450, rotation: 0,
        setRotation(radians: number) { camera.rotation = radians; return camera; },
    };
    const image = {
        destroyed: false, setOrigin: () => image, setAlpha: () => image, once: () => image,
        destroy: () => void (image.destroyed = true),
    };
    const added = vi.fn(() => image);
    const scene = {
        renderer: { gl: {} },
        cameras: { main: camera },
        add: { image: added, rectangle: added },
        // No asset joiner: the props stay unloaded, which this spec does not read.
        load: Object.assign(new TestEventEmitter(), { image: vi.fn(), isLoading: () => false, start: vi.fn() }),
        textures: canvasTextures().textures,
        time: { addEvent: () => ({ remove: vi.fn() }), delayedCall: vi.fn() },
        events,
    } as unknown as Phaser.Scene;
    const run = (ms: number) => {
        for (let t = 0; t < ms; t += FRAME_MS) events.emit('update', 0, FRAME_MS);
    };
    return { scene, camera, added, image, events, run };
}

function harness(dungeonId: string, opts: { reduced?: boolean } = {}) {
    const s = stage();
    const def = getDungeonById(dungeonId)!;
    const giratina = { isBoss: true, stats: { hp: 100, maxHp: 100 } };
    const board: object[] = [giratina, { isBoss: false, stats: { hp: 1, maxHp: 50 } }];
    const turns: number[] = [];
    const grids: unknown[] = [];
    const tiles = roomTiles();
    const host = {
        stage: s.scene,
        run: { dungeon: () => def },
        uiSettings: { reduceMotion: () => opts.reduced ?? false },
        player: { setViewQuarterTurns: (n: number) => turns.push(n), setRotationGridLook: (look: unknown) => grids.push(look) },
        dungeonRenderer: tiles,
        turnEngine: { getAllEnemies: () => board },
        session: { isActive: () => false },
        floorSync: { isSyncing: () => false, isHosting: () => false, hostAnnounceScenePhase: vi.fn() },
        dungeonTurnStore: { floorNumber: () => 24 },
    } as unknown as BossFloorHost;
    const floor = new BossFloor(host);
    const lastTurn = () => turns[turns.length - 1];
    return { ...s, floor, host, giratina, board, turns, lastTurn, tiles, lastGrid: () => grids[grids.length - 1] };
}

describe('the inverted arena on the boss floor', () => {
    afterEach(() => vi.restoreAllMocks());

    it('mounts on World Abyss as the fight starts, its floor painted over the tiles and the view straight', () => {
        const h = harness('world-abyss');
        expect(h.floor.invertedArenaSnapshot()).toBeNull();
        h.floor.mountInvertedArena();
        expect(h.floor.invertedArenaSnapshot()).toMatchObject({ active: true, painted: true, targetTurns: 0 });
        expect(h.tiles.laid).toEqual([h.image]);
        h.run(FRAME_MS);
        expect(h.lastGrid()).toMatchObject({ color: 0xffffff, tiles: { left: 2, top: 2 } });
    });

    it('mounts nothing on any other dungeon', () => {
        const others = DUNGEON_REGISTRY.filter(def => def.id !== 'world-abyss');
        expect(others.length).toBeGreaterThan(50);
        for (const def of others) {
            const h = harness(def.id);
            h.floor.mountInvertedArena();
            expect(h.floor.invertedArenaSnapshot(), def.id).toBeNull();
            expect(h.tiles.laid, def.id).toEqual([]);
            expect(h.added, def.id).not.toHaveBeenCalled();
            h.run(SETTLE_MS);
            expect(h.camera.rotation, def.id).toBe(0);
            expect(h.turns, def.id).toEqual([]);
        }
    });

    it('turns by Giratina\'s HP on this board, and hands the turn to the leader\'s input', () => {
        const h = harness('world-abyss');
        h.floor.mountInvertedArena();
        h.run(SETTLE_MS);
        expect(h.lastTurn()).toBe(0);
        h.giratina.stats.hp = 60;
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBeCloseTo(Math.PI / 2, 9);
        expect(h.lastTurn()).toBe(1);
        h.giratina.stats.hp = 30;
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBeCloseTo(Math.PI, 9);
        expect(h.lastTurn()).toBe(2);
    });

    it('turns back when Giratina falls on the board', () => {
        const h = harness('world-abyss');
        h.floor.mountInvertedArena();
        h.giratina.stats.hp = 10;
        h.run(SETTLE_MS);
        h.giratina.stats.hp = 0;
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBe(0);
        expect(h.lastTurn()).toBe(0);
    });

    it('holds its turn while the board has no boss on it (a rebuild), and the outro turns it back and takes it down', async () => {
        const h = harness('world-abyss');
        h.floor.mountInvertedArena();
        h.giratina.stats.hp = 10;
        h.run(SETTLE_MS);
        h.board.length = 0;
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBeCloseTo(Math.PI, 9);

        // The outro with no scene to play still lets go of the arena first.
        (h.floor as unknown as { buildBossCutsceneCtx: () => Promise<null> }).buildBossCutsceneCtx = async () => null;
        await h.floor.runBossOutroCinematic();
        expect(h.floor.invertedArenaSnapshot()).toMatchObject({ ending: true });
        h.run(SETTLE_MS);
        expect(h.floor.invertedArenaSnapshot()).toBeNull();
        expect(h.camera.rotation).toBe(0);
        expect(h.lastTurn()).toBe(0);
        expect(h.image.destroyed).toBe(true);
        expect(h.lastGrid()).toBeNull();
    });

    it('never turns under Reduce motion, and still changes color', () => {
        const h = harness('world-abyss', { reduced: true });
        h.floor.mountInvertedArena();
        h.giratina.stats.hp = 10;
        h.run(SETTLE_MS);
        expect(h.camera.rotation).toBe(0);
        expect(h.turns.every(n => n === 0)).toBe(true);
        expect(h.floor.invertedArenaSnapshot()).toMatchObject({ inversion: 1 });
    });

    it('is dropped with the floor, and a second mount replaces the first', () => {
        const h = harness('world-abyss');
        h.floor.mountInvertedArena();
        h.floor.mountInvertedArena();
        expect(h.tiles.laid).toHaveLength(2);
        h.giratina.stats.hp = 10;
        h.run(SETTLE_MS);
        h.floor.shutdown();
        expect(h.floor.invertedArenaSnapshot()).toBeNull();
        expect(h.camera.rotation).toBe(0);
        expect(h.lastTurn()).toBe(0);
        expect(h.image.destroyed).toBe(true);
        expect(h.lastGrid()).toBeNull();
    });
});
