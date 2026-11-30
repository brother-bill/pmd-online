import { describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { DungeonPlayer } from './dungeon-player';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { KeyTapLatch } from '../../../../shared/lib/input/key-tap-latch';
import { gridWalkSpeedPxPerSec } from '../grid-walk';
import type { Direction8 } from '../../../../shared/types/grid';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * A held direction is one motion across tiles (owner report 2026-11-30,
 * grid-walk.ts): the step moves in the frame its input arrives, and what the
 * last step overshot its tile by is carried into the next. Before this the
 * leader stood on every tile for two frames of a solo walk, which at 60fps is
 * 3.5 tiles a second against the configured 4.
 *
 * Driven through the leader's REAL update loop and movement stream, built
 * over the prototype as the other `dungeon-player-*` specs are. Nothing here
 * holds the prompt closed between steps, which is the engine's half
 * (`TurnEngine.roundSpannedFrame`, turn-pacing.spec.ts).
 */
const FRAME = 1000 / 60;
const PX_PER_FRAME = (gridWalkSpeedPxPerSec(false) * FRAME) / 1000;

function makePlayer() {
    const at = { x: 2, y: 5 };
    const cursors = {
        left: { isDown: false },
        right: { isDown: false },
        up: { isDown: false },
        down: { isDown: false },
    };
    const sprite = {
        scene: {},
        x: tileToWorld(at.x),
        y: tileToWorld(at.y),
        anims: { isPlaying: false, currentAnim: null },
        setPosition(x: number, y: number) {
            this.x = x;
            this.y = y;
        },
        once: vi.fn(),
        off: vi.fn(),
    };
    const shadow = { scene: {}, x: sprite.x, y: sprite.y, setPosition: vi.fn() };
    const loop = { frame: 0 };
    const completed: unknown[] = [];
    const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
        destroy$: new Subject<void>(),
        input$: new Subject<{ dx: number; dy: number; timestamp: number }>(),
        update$: new Subject<{ time: number; delta: number }>(),
        keyTaps: new KeyTapLatch(),
        logger: { debug: vi.fn() },
        scene: {
            events: { on: vi.fn(), off: vi.fn() },
            time: { now: 0 },
            add: { graphics: vi.fn() },
            game: { loop },
        },
        sprite,
        shadow,
        animationDriver: { playWalk: vi.fn(), setIdle: vi.fn((_d: Direction8) => undefined) },
        cursors,
        dataManager: { getTileAt: (x: number, y: number) => (x < 0 || y < 0 || x >= 40 || y >= 10 ? null : { type: 2 }) },
        currentGridPosition: { ...at },
        currentDirection: 'down',
        isMoving: false,
        isAttacking: false,
        rotationLocked: false,
        turnLocked: false,
        stepClockMs: 0,
        stepCarryMs: 0,
        stepCarryFrame: -1,
        frameDeltaMs: 0,
        tileOccupiedCheck: () => false,
        onTurnActionDecided: () => undefined,
        onTurnActionComplete: (action: unknown) => completed.push(action),
    }) as unknown as DungeonPlayer;
    const priv = player as unknown as {
        setupRxJS(): void;
        update$: Subject<{ time: number; delta: number }>;
        destroy$: Subject<void>;
    };
    priv.setupRxJS();

    let time = 0;
    const frame = (delta = FRAME) => {
        time += delta;
        loop.frame += 1;
        priv.update$.next({ time, delta });
        return sprite.x;
    };
    return { player, sprite, cursors, completed, frame, teardown: () => priv.destroy$.next() };
}

describe('a held direction is one motion across tiles', () => {
    it('moves in the frame the step starts', () => {
        const view = makePlayer();
        const from = view.sprite.x;
        view.cursors.right.isDown = true;

        expect(view.frame() - from).toBeCloseTo(PX_PER_FRAME, 6);
        view.teardown();
    });

    it('never stands still between two tiles of a held walk', () => {
        const view = makePlayer();
        view.cursors.right.isDown = true;
        const from = view.sprite.x;

        let last = from;
        const stalls: number[] = [];
        for (let i = 1; i <= 150; i++) {
            const x = view.frame();
            if (x - last < 0.001) stalls.push(i);
            last = x;
        }

        expect(stalls).toEqual([]);
        // Ten tiles in 150 frames: the configured four tiles a second.
        expect(last - from).toBeCloseTo(PX_PER_FRAME * 150, 3);
        expect(view.completed).toHaveLength(10);
        view.teardown();
    });

    it('carries the overshoot of a step into the one that follows it', () => {
        // Frames that do not divide the step: every landing leaves part of a
        // frame unspent, and dropping it would shorten the walk by that much
        // on every tile.
        const view = makePlayer();
        view.cursors.right.isDown = true;
        const from = view.sprite.x;
        const delta = 23;

        let travelled = 0;
        for (let i = 0; i < 100; i++) travelled = view.frame(delta) - from;

        expect(travelled).toBeCloseTo((gridWalkSpeedPxPerSec(false) * delta * 100) / 1000, 3);
        view.teardown();
    });

    it('does not carry into a step taken after a pause', () => {
        const view = makePlayer();
        view.cursors.right.isDown = true;
        for (let i = 0; i < 14; i++) view.frame(18); // 252ms: lands with 2ms of a frame over
        expect(view.completed).toHaveLength(1);
        const landed = view.sprite.x;

        view.cursors.right.isDown = false;
        view.frame();
        view.frame();
        view.cursors.right.isDown = true;

        expect(view.frame() - landed).toBeCloseTo(PX_PER_FRAME, 6);
        view.teardown();
    });

    it('reports the step it is in, for the followers that walk it with him', () => {
        const view = makePlayer();
        expect(view.player.currentStep()).toBeNull();
        view.cursors.right.isDown = true;
        view.frame();

        const step = view.player.currentStep();
        expect(step?.elapsedMs).toBeCloseTo(FRAME, 6);
        expect(step?.totalMs).toBeCloseTo(250, 6);
        view.teardown();
    });
});
