import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestApiService } from './test-api.service';
import {
    gameToClientPoint,
    readDungeonTileClientPoint,
    tileClientPoint,
    worldToGamePoint,
    type DungeonTileClientPoint,
    type PointerCamera,
} from './dungeon-pointer-hooks';
import { tileToWorld, worldToTile } from '../../shared/config/dungeon-grid/dungeon.config';

/**
 * `__pmdTestApi.dungeonTileClientPoint(x, y)` (#4540): a tile's centre in
 * client px, for `dungeon-click-walk.spec.ts`'s real mouse presses. The
 * check that matters is the round trip: the point this answers, put back
 * through what Phaser does with a press (canvas box → game px →
 * `getWorldPoint` → `worldToTile`), lands on the same tile.
 */

// Read when used: the grid config is still evaluating when this module loads.
const tileSize = () => tileToWorld(1) - tileToWorld(0);

function camera(over: Partial<PointerCamera> = {}): PointerCamera {
    return { x: 0, y: 0, width: 960, height: 540, scrollX: 0, scrollY: 0, zoom: 1, originX: 0.5, originY: 0.5, ...over };
}

/** Phaser's way in: `ScaleManager.transformX/Y`, then `Camera.getWorldPoint`, then `worldToTile`. */
function tileUnderClient(
    client: { x: number; y: number },
    cam: PointerCamera,
    box: { left: number; top: number; width: number; height: number },
    size: { width: number; height: number },
) {
    const gx = (client.x - box.left) * (size.width / box.width);
    const gy = (client.y - box.top) * (size.height / box.height);
    const ox = cam.width * cam.originX;
    const oy = cam.height * cam.originY;
    const wx = (gx - cam.x - ox) / cam.zoom + ox + cam.scrollX;
    const wy = (gy - cam.y - oy) / cam.zoom + oy + cam.scrollY;
    return { x: worldToTile(wx), y: worldToTile(wy), wx, wy };
}

describe('dungeon pointer hook maths', () => {
    it('projects through scroll alone at zoom 1', () => {
        expect(worldToGamePoint({ x: 500, y: 300 }, camera({ scrollX: 100, scrollY: 50 }))).toEqual({ x: 400, y: 250 });
    });

    it('zooms about the middle of the view (origin 0.5)', () => {
        const cam = camera({ zoom: 2, scrollX: 100, scrollY: 40 });
        // The world point at the view's middle stays there whatever the zoom.
        const middle = { x: cam.scrollX + cam.width / 2, y: cam.scrollY + cam.height / 2 };
        expect(worldToGamePoint(middle, cam)).toEqual({ x: 480, y: 270 });
        // One world px off it is `zoom` game px off it.
        expect(worldToGamePoint({ x: middle.x + 10, y: middle.y - 5 }, cam)).toEqual({ x: 500, y: 260 });
    });

    it('offsets by a camera that does not sit at the canvas corner', () => {
        expect(worldToGamePoint({ x: 0, y: 0 }, camera({ x: 30, y: 20 }))).toEqual({ x: 30, y: 20 });
    });

    it('scales game px into the canvas box', () => {
        const box = { left: 10, top: 100, width: 480, height: 270 };
        expect(gameToClientPoint({ x: 960, y: 540 }, box, { width: 960, height: 540 })).toEqual({ x: 490, y: 370 });
        expect(gameToClientPoint({ x: 0, y: 0 }, box, { width: 960, height: 540 })).toEqual({ x: 10, y: 100 });
    });

    it.each([
        { name: 'plain', cam: camera(), box: { left: 0, top: 0, width: 960, height: 540 } },
        { name: 'zoomed and scrolled', cam: camera({ zoom: 2.5, scrollX: 230, scrollY: 117 }), box: { left: 0, top: 0, width: 960, height: 540 } },
        { name: 'fractional zoom, letterboxed CSS box', cam: camera({ zoom: 1.75, scrollX: 61, scrollY: 9 }), box: { left: 120, top: 37, width: 1440, height: 810 } },
        { name: 'shrunk on a phone', cam: camera({ zoom: 3, scrollX: 300, scrollY: 200 }), box: { left: 0, top: 44, width: 390, height: 219.375 } },
    ])('round-trips to the same tile through Phaser’s own input path ($name)', ({ cam, box }) => {
        const size = { width: 960, height: 540 };
        // A block of tiles round the view's middle (the world point the zoom
        // pivots on), so an off-by-half anywhere in it fails.
        const midX = Math.floor((cam.scrollX + cam.width * cam.originX) / tileSize());
        const midY = Math.floor((cam.scrollY + cam.height * cam.originY) / tileSize());
        let checked = 0;
        for (let x = midX - 4; x <= midX + 4; x++) {
            for (let y = midY - 2; y <= midY + 2; y++) {
                const client = tileClientPoint({ x, y }, cam, box, size);
                if (!client) continue;
                const back = tileUnderClient(client, cam, box, size);
                expect({ x: back.x, y: back.y }).toEqual({ x, y });
                expect(back.wx).toBeCloseTo(tileToWorld(x), 6);
                expect(back.wy).toBeCloseTo(tileToWorld(y), 6);
                checked++;
            }
        }
        expect(checked).toBe(45);
    });

    it('is null for a tile outside the camera’s view, or with no box to scale through', () => {
        const cam = camera({ zoom: 2, scrollX: 0, scrollY: 0 });
        const box = { left: 0, top: 0, width: 960, height: 540 };
        const size = { width: 960, height: 540 };
        // At zoom 2 the view shows world 240..720 × 135..405.
        expect(tileClientPoint({ x: 0, y: 0 }, cam, box, size)).toBeNull();
        expect(tileClientPoint({ x: Math.floor(480 / tileSize()), y: Math.floor(270 / tileSize()) }, cam, box, size)).not.toBeNull();
        expect(tileClientPoint({ x: 20, y: 10 }, camera(), { ...box, width: 0 }, size)).toBeNull();
        expect(tileClientPoint({ x: 20, y: 10 }, camera(), box, { width: 0, height: 540 })).toBeNull();
    });

    it('reads the canvas box and says whether the canvas is topmost there', () => {
        const canvas = document.createElement('canvas');
        vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 960, 540));
        const scene = { cameras: { main: camera() }, game: { canvas, scale: { width: 960, height: 540 } } };
        const elementFromPoint = vi.fn<(x: number, y: number) => Element | null>(() => canvas);
        Object.defineProperty(document, 'elementFromPoint', { value: elementFromPoint, configurable: true });
        try {
            const hit = readDungeonTileClientPoint(scene, { x: 3, y: 2 }, true);
            expect(hit).toEqual({ x: tileToWorld(3), y: tileToWorld(2), explored: true, onCanvas: true });
            expect(elementFromPoint).toHaveBeenCalledWith(tileToWorld(3), tileToWorld(2));

            elementFromPoint.mockReturnValue(document.body);
            expect(readDungeonTileClientPoint(scene, { x: 3, y: 2 }, false)).toMatchObject({ explored: false, onCanvas: false });
        } finally {
            delete (document as { elementFromPoint?: unknown }).elementFromPoint;
        }
    });
});

interface PointerHooks {
    dungeonTileClientPoint(x: number, y: number): DungeonTileClientPoint | null;
    dungeonState(): { leaderFacing: string | null };
}

const testWindow = window as unknown as { __pmdTestApi?: PointerHooks };

describe('the dungeon pointer hooks on __pmdTestApi', () => {
    afterEach(() => {
        delete testWindow.__pmdTestApi;
        vi.restoreAllMocks();
    });

    function install(scene: object, describeTile: (pos: { x: number; y: number }) => unknown): PointerHooks {
        const service = Object.create(TestApiService.prototype) as TestApiService;
        const store = {
            exploredTiles: () => ['4,5'],
            dungeonActive: () => true, floorNumber: () => 1, turnNumber: () => 0, phase: () => 'player',
            endReason: () => null, belly: () => 100, inventory: () => [], messages: () => [],
            playerEntity: () => ({ direction: 'down' }), entities: () => [], enemyCount: () => 0,
            currentWeather: () => null, allyTacticFor: () => null,
        };
        Object.assign(service, {
            installEventLogs: vi.fn().mockResolvedValue(undefined),
            scenes: { getCurrentScene: () => scene },
            dialogs: { hasOpenDialogs: () => false },
            store,
            turnEngine: { describeTile, getAllEnemies: () => [] },
        });
        service.install();
        const api = testWindow.__pmdTestApi;
        if (!api) throw new Error('Test API was not installed');
        return api;
    }

    function dungeonScene(direction = 'left') {
        const canvas = document.createElement('canvas');
        vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 960, 540));
        return {
            scene: { key: 'DungeonScene' },
            cameras: { main: camera() },
            game: { canvas, scale: { width: 960, height: 540 } },
            player: { direction, sprite: { isDestroyed: false } },
        };
    }

    it('answers a tile on the live floor, explored or not', () => {
        const api = install(dungeonScene(), () => ({ type: 2 }));
        expect(api.dungeonTileClientPoint(4, 5)).toMatchObject({ x: tileToWorld(4), y: tileToWorld(5), explored: true });
        expect(api.dungeonTileClientPoint(6, 5)).toMatchObject({ x: tileToWorld(6), explored: false });
    });

    it('is null off the grid and off a dungeon floor', () => {
        expect(install(dungeonScene(), () => null).dungeonTileClientPoint(4, 5)).toBeNull();
        delete testWindow.__pmdTestApi;
        const hub = { ...dungeonScene(), scene: { key: 'HubWorldScene' } };
        expect(install(hub, () => ({ type: 2 })).dungeonTileClientPoint(4, 5)).toBeNull();
    });

    it('reads the leader’s live facing, not the store’s turn-boundary snapshot', () => {
        expect(install(dungeonScene('up-right'), () => null).dungeonState().leaderFacing).toBe('up-right');
        delete testWindow.__pmdTestApi;
        expect(install({ ...dungeonScene(), scene: { key: 'HubWorldScene' } }, () => null).dungeonState().leaderFacing).toBeNull();
    });
});
