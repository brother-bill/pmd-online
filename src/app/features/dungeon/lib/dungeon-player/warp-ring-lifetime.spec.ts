import { describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import { DungeonPlayer } from './dungeon-player';

/**
 * The warp ring's frame listener ends with the ring (e2e
 * `boss-scene-party`, 2026-12-02).
 *
 * A warp spawns a ring that grows for 350ms off `scene.events`' `update`.
 * When the scene shut down inside those 350ms, the shutdown destroyed the
 * ring with the rest of the display list, and the listener stayed on
 * `scene.events`, which outlives the visit. On the scene's next run it
 * called `setRadius` on a circle whose geometry was gone, and the throw
 * inside Phaser's frame step ended the game loop: a guest following the
 * next runStart froze in the square with the dungeon's HUD up.
 */

/** A Phaser `Arc` as far as the ring uses it: a destroyed one has no geometry. */
class FakeRing extends TestEventEmitter {
    geom: { radius: number } | null = { radius: 4 };
    alpha = 1;
    setStrokeStyle() { return this; }
    setDepth() { return this; }
    setAlpha(alpha: number) { this.alpha = alpha; return this; }
    setRadius(radius: number) {
        // Phaser's Arc writes through `geom`, which `preDestroy` nulls.
        this.geom!.radius = radius;
        return this;
    }
    destroy() {
        if (!this.geom) return;
        this.emit('destroy', this);
        this.geom = null;
    }
}

function makePlayer() {
    const events = new TestEventEmitter();
    const rings: FakeRing[] = [];
    const scene = {
        events,
        add: {
            circle: vi.fn(() => {
                const ring = new FakeRing();
                rings.push(ring);
                return ring;
            }),
        },
    };
    const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
        scene,
        sprite: { depth: 5 },
        TILE_SIZE: 24,
    }) as unknown as DungeonPlayer;
    const spawn = (player as unknown as { spawnWarpRing(x: number, y: number): void }).spawnWarpRing.bind(player);
    return { events, rings, spawn };
}

describe('DungeonPlayer warp ring', () => {
    it('grows for 350ms, then destroys itself and leaves no frame listener', () => {
        const { events, rings, spawn } = makePlayer();
        spawn(10, 10);
        expect(events.listenerCount('update')).toBe(1);

        events.emit('update', 0, 175);
        expect(rings[0].geom?.radius).toBe(14);
        events.emit('update', 0, 175);

        expect(rings[0].geom).toBeNull();
        expect(events.listenerCount('update')).toBe(0);
    });

    it('a ring the scene destroyed mid-growth takes its listener with it, so the next run’s frame does not throw', () => {
        const { events, rings, spawn } = makePlayer();
        spawn(10, 10);
        events.emit('update', 0, 100);

        // The scene shuts down: its display list destroys the ring; the
        // scene's own emitter (and every listener on it) stays.
        rings[0].destroy();

        expect(events.listenerCount('update')).toBe(0);
        // The scene's next run: its first frame must not reach the dead ring.
        expect(() => events.emit('update', 0, 16)).not.toThrow();
    });
});
