import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { viewInsidePainting } from '../lib/boss/boss-arena-framing';

/**
 * The dungeon scene's camera on a painted boss arena (owner 2026-11-23,
 * boss-arena-framing.ts), on Phaser's own `Camera.js`: bounded to the
 * painting and held at its fill zoom while no boss scene holds the camera,
 * and let go while one does.
 */

const require = createRequire(join(process.cwd(), 'package.json'));
const native = (path: string) => require(join(dirname(require.resolve('phaser/package.json')), 'src', path));

/** Phaser's own `Camera.js`. Loading it probes canvas support, the one jsdom gap supplied here. */
function loadCamera(): typeof Phaser.Cameras.Scene2D.Camera {
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        fillRect() {}, putImageData() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    } as unknown as CanvasRenderingContext2D);
    try { return native('cameras/2d/Camera.js'); }
    finally { canvas.mockRestore(); }
}

const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

/** Mt. Thunder's painting (432 x 352) round the arena's room, as the backdrop puts it. */
const PAINTED = { x: 36, y: 28, width: 432, height: 352 };

function arenaScene(width: number, painted: typeof PAINTED | null = PAINTED) {
    const camera = new (loadCamera())(0, 0, width, 1080);
    camera.setZoom(BALANCE.dungeonZoom.base);
    const bossFloor = { bossScene: null as object | null };
    /** What the log on the picture covers of the view (a phone held upright). */
    const log = { cover: 0 };
    const scene = Object.create(DungeonScene.prototype) as object;
    Object.defineProperty(scene, 'bossFloor', { get: () => bossFloor });
    Object.assign(scene, {
        cameras: { main: camera },
        secretRoom: undefined,
        playerAdapter: undefined,
        dungeonTurnStore: { cutsceneActive: () => false, hudLogCover: () => log.cover },
        bossBackdrop: { paintedRect: () => (painted ? { ...painted } : null) },
    });
    return { scene, camera, bossFloor, log };
}

describe('the dungeon camera on a painted boss arena', () => {
    it('runs on under the log of a phone held upright, so a leader at the bottom wall stands clear of it (2026-12-27)', () => {
        const { scene, camera, log } = arenaScene(1920);
        call(scene, 'frameBoundedRoom');
        const [zoom, { height }] = [camera.zoom, camera.getBounds()];
        log.cover = 0.25;
        call(scene, 'frameBoundedRoom');
        expect(camera.zoom, 'the log moves no zoom').toBe(zoom);
        expect(camera.getBounds().height - height).toBeCloseTo((0.25 * 1080) / zoom);
        log.cover = 0;
        call(scene, 'frameBoundedRoom');
        expect(camera.getBounds().height).toBe(height);
    });

    it('is bounded to the painting at 16:9, so a leader at the entrance sees nothing past the art', () => {
        const { scene, camera } = arenaScene(1920);
        call(scene, 'frameBoundedRoom');
        expect(camera.zoom).toBe(BALANCE.dungeonZoom.base);
        expect(camera.useBounds).toBe(true);
        // The leader on the entrance tile (10, 12), the lowest the party starts.
        camera.centerOn(tileToWorld(10), tileToWorld(13));
        camera.preRender();
        const center = { x: camera.midPoint.x, y: camera.midPoint.y };
        expect(viewInsidePainting(center, PAINTED, { width: 1920, height: 1080, zoom: camera.zoom })).toBe(true);
    });

    it('raises a zoom-locked camera to the fill zoom on a wide game, and holds it there', () => {
        const { scene, camera } = arenaScene(2640);
        call(scene, 'frameBoundedRoom');
        expect(camera.zoom).toBe(6.5);
        camera.centerOn(tileToWorld(4), tileToWorld(13));
        camera.preRender();
        expect(viewInsidePainting({ x: camera.midPoint.x, y: camera.midPoint.y }, PAINTED,
            { width: 2640, height: 1080, zoom: camera.zoom })).toBe(true);
        // The pinch pin's resting zoom is the same number.
        expect(call(scene, 'dungeonRestZoom')).toBe(6.5);
    });

    it('lets go of the bounds while a boss scene holds the camera, and takes them back after', () => {
        const { scene, camera, bossFloor } = arenaScene(1920);
        call(scene, 'frameBoundedRoom');
        expect(camera.useBounds).toBe(true);
        bossFloor.bossScene = {};
        call(scene, 'frameBoundedRoom');
        expect(camera.useBounds).toBe(false);
        // …and the scene's zoom is its own: nothing pins it back.
        camera.setZoom(3);
        call(scene, 'frameBoundedRoom');
        expect(camera.zoom).toBe(3);
        bossFloor.bossScene = null;
        call(scene, 'frameBoundedRoom');
        expect(camera.useBounds).toBe(true);
        expect(camera.zoom).toBe(BALANCE.dungeonZoom.base);
    });

    it('frames the tiles as on any floor when the painting never drew', () => {
        const { scene, camera } = arenaScene(2640, null);
        call(scene, 'frameBoundedRoom');
        expect(camera.useBounds).toBe(false);
        expect(camera.zoom).toBe(BALANCE.dungeonZoom.base);
        expect(call(scene, 'dungeonRestZoom')).toBe(BALANCE.dungeonZoom.base);
    });
});

/**
 * The Farsight Specs' zoom across a floor change (Discord 2026-12-24).
 * `cleanupTurnSystem` drops the leader's adapter and the next one stands only
 * once the new floor is built, and the scene's frame runs all through it.
 */
describe('the dungeon zoom while the next floor is built', () => {
    const holding = (heldItem: string | null) => ({ heldItem, stats: {} });

    it("keeps the Specs holder's zoom until the next leader stands, then asks that one", () => {
        const { scene, camera } = arenaScene(1920);
        const floor = scene as { playerAdapter?: object };
        floor.playerAdapter = holding('farsight_specs');
        expect(call(scene, 'zoomUnlocked')).toBe(true);
        camera.setZoom(3);

        floor.playerAdapter = undefined;
        expect(call(scene, 'zoomUnlocked')).toBe(true);
        call(scene, 'frameBoundedRoom');
        expect(camera.zoom).toBe(3);

        floor.playerAdapter = holding('farsight_specs');
        call(scene, 'frameBoundedRoom');
        expect(camera.zoom).toBe(3);

        // The Specs left the leader's hand: the pin is back.
        floor.playerAdapter = holding(null);
        call(scene, 'frameBoundedRoom');
        expect(camera.zoom).toBe(BALANCE.dungeonZoom.base);
    });

    it('stays locked through the change for a leader without them, and before the first leader', () => {
        const { scene } = arenaScene(1920);
        const floor = scene as { playerAdapter?: object };
        expect(call(scene, 'zoomUnlocked')).toBe(false);
        floor.playerAdapter = holding('xray_specs');
        expect(call(scene, 'zoomUnlocked')).toBe(false);
        floor.playerAdapter = undefined;
        expect(call(scene, 'zoomUnlocked')).toBe(false);
    });
});
