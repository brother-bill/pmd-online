import { afterEach, describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { KeyTapLatch } from '../../../../shared/lib/input/key-tap-latch';
import type { EntityAction } from '../turn-system/entity-types';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';
import { DungeonPlayer } from './dungeon-player';
import { RunStop } from './run-stop';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/** The pad the update loop polls; null is "no pad" (jsdom has none). */
function connectPad(pad: Gamepad | null): void {
    Object.defineProperty(navigator, 'getGamepads', {
        configurable: true,
        value: () => (pad ? [pad] : []),
    });
}

/**
 * The run stop beside a buried item (`run-stop.ts`, after Explorers of
 * Sky's dash), through the walker's REAL update loop and movement stream,
 * with the scene's wiring (`sprintHeld`, `runStopAt`) given as the scene
 * gives it.
 *
 * The floor is one open corridor along y = 5, walls everywhere else, and
 * one wall above it, (10, 4), holds a buried item. Running right from
 * (1, 5), the leader arrives beside it on (9, 5); (10, 5) and (11, 5) are
 * beside it too, and (12, 5) is past it.
 *
 * Built over the prototype, as `dungeon-player-hunger-stop.spec.ts` is: the
 * constructor mounts Phaser sprites. Only the fields the loop reads are given.
 */
interface Key {
    isDown: boolean;
}

const CORRIDOR_Y = 5;
const BURIED = { x: 10, y: 4 };

function makePlayer(start: GridPosition = { x: 1, y: CORRIDOR_Y }) {
    const cursors: Record<'left' | 'right' | 'up' | 'down', Key> = {
        left: { isDown: false },
        right: { isDown: false },
        up: { isDown: false },
        down: { isDown: false },
    };
    const sprite = {
        scene: {},
        x: tileToWorld(start.x),
        y: tileToWorld(start.y),
        anims: { isPlaying: false, currentAnim: null },
        setPosition: vi.fn(function (this: { x: number; y: number }, x: number, y: number) {
            this.x = x;
            this.y = y;
        }),
        once: vi.fn(),
        off: vi.fn(),
    };
    const shadow = { scene: {}, x: sprite.x, y: sprite.y, setPosition: vi.fn() };
    const driver = { playWalk: vi.fn(), setIdle: vi.fn((_d: Direction8) => undefined) };
    const steps: EntityAction[] = [];
    const state = { sprint: true, buried: new Set([`${BURIED.x},${BURIED.y}`]) };

    const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
        destroy$: new Subject<void>(),
        input$: new Subject<{ dx: number; dy: number; timestamp: number }>(),
        update$: new Subject<{ time: number; delta: number }>(),
        keyTaps: new KeyTapLatch(),
        logger: { debug: vi.fn() },
        scene: { events: { on: vi.fn(), off: vi.fn() }, time: { now: 0 }, add: { graphics: vi.fn() } },
        sprite,
        shadow,
        animationDriver: driver,
        cursors,
        dataManager: {
            getTileAt: (x: number, y: number) =>
                x < 0 || x >= 60 || y < 0 || y >= 10 ? null : { type: y === CORRIDOR_Y ? 2 : 0 },
        },
        currentGridPosition: { ...start },
        currentDirection: 'right',
        isMoving: false,
        isAttacking: false,
        rotationLocked: false,
        turnLocked: false,
        tileOccupiedCheck: () => false,
        onTurnActionDecided: (action: EntityAction) => steps.push(action),
        onTurnActionComplete: () => undefined,
        sprintHeld: () => state.sprint,
        runStopAt: (tile: GridPosition) => state.buried.has(`${tile.x},${tile.y}`),
    }) as unknown as DungeonPlayer;
    const priv = player as unknown as {
        setupRxJS(): void;
        update$: Subject<{ time: number; delta: number }>;
        destroy$: Subject<void>;
    };
    priv.setupRxJS();

    let time = 0;
    /** One scene frame; a whole second lands any step. */
    const frame = () => {
        time += 1000;
        priv.update$.next({ time, delta: 1000 });
    };
    /** `n` frames with whatever is held now. */
    const frames = (n: number) => {
        for (let i = 0; i < n; i++) frame();
    };
    const x = () => player.currentGridPosition.x;
    return { player, cursors, steps, state, frame, frames, x, teardown: () => priv.destroy$.next() };
}

describe('DungeonPlayer run stop beside a buried item', () => {
    afterEach(() => {
        Reflect.deleteProperty(navigator, 'getGamepads');
    });

    it('a run stops on the tile that arrives beside the buried item, however long the key is held', () => {
        const view = makePlayer();
        view.cursors.right.isDown = true;
        view.frames(30);
        expect(view.player.isRunHeld).toBe(true);
        expect(view.x()).toBe(BURIED.x - 1);
        expect(view.steps).toHaveLength(BURIED.x - 2);
        view.frames(10);
        expect(view.x()).toBe(BURIED.x - 1);
        view.teardown();
    });

    it('a plain walk past the same wall is never stopped', () => {
        const view = makePlayer();
        view.state.sprint = false;
        view.cursors.right.isDown = true;
        view.frames(30);
        expect(view.player.isRunHeld).toBe(false);
        expect(view.x()).toBeGreaterThan(BURIED.x + 2);
        view.teardown();
    });

    it('the click walk is never stopped, Sprint held or not', () => {
        const view = makePlayer();
        view.player.autoStep = () => ({ dx: 1, dy: 0 });
        view.frames(30);
        expect(view.player.isRunHeld).toBe(true);
        expect(view.x()).toBeGreaterThan(BURIED.x + 2);
        view.teardown();
    });

    it('the held direction resumes only once it is let go and pressed again', () => {
        const view = makePlayer();
        view.cursors.right.isDown = true;
        view.frames(30);
        expect(view.x()).toBe(BURIED.x - 1);

        view.cursors.right.isDown = false;
        view.frame();
        expect(view.x()).toBe(BURIED.x - 1);
        view.cursors.right.isDown = true;
        view.frames(30);
        expect(view.x()).toBeGreaterThan(BURIED.x + 2);
        view.teardown();
    });

    it('letting go of Sprint and pressing it again also ends the stop', () => {
        const view = makePlayer();
        view.cursors.right.isDown = true;
        view.frames(30);
        expect(view.x()).toBe(BURIED.x - 1);

        view.state.sprint = false;
        view.frame();
        view.state.sprint = true;
        // The frame Sprint is let go walks one plain step on the held key
        // (a walk is never stopped); the run carries on from there.
        view.frames(30);
        expect(view.x()).toBeGreaterThan(BURIED.x + 2);
        view.teardown();
    });

    it('running along the wall beside the same item stops once, and coming back stops again', () => {
        const view = makePlayer();
        view.cursors.right.isDown = true;
        view.frames(30);
        expect(view.x()).toBe(BURIED.x - 1);
        view.cursors.right.isDown = false;
        view.frame();
        view.cursors.right.isDown = true;
        // (10, 5) and (11, 5) are still beside the item: no second stop.
        view.frames(10);
        expect(view.x()).toBeGreaterThan(BURIED.x + 2);
        view.cursors.right.isDown = false;
        view.frame();

        // Back the other way: the run stops again on (11, 5), the first
        // tile beside the item from that side.
        view.cursors.left.isDown = true;
        view.frames(30);
        expect(view.x()).toBe(BURIED.x + 1);
        view.teardown();
    });

    it('a wall dug open stops nothing', () => {
        const view = makePlayer();
        view.state.buried.clear();
        view.cursors.right.isDown = true;
        view.frames(30);
        expect(view.x()).toBeGreaterThan(BURIED.x + 2);
        view.teardown();
    });

    it('the pad: a held stick with Sprint stops beside the item, and the stick back to neutral is the release', () => {
        const view = makePlayer();
        const stick = { axes: [1, 0], buttons: [], connected: true } as unknown as Gamepad;
        connectPad(stick);
        view.frames(30);
        expect(view.x()).toBe(BURIED.x - 1);

        connectPad({ axes: [0, 0], buttons: [], connected: true } as unknown as Gamepad);
        view.frame();
        connectPad(stick);
        view.frames(5);
        expect(view.x()).toBeGreaterThan(BURIED.x - 1);
        view.teardown();
    });

    it('with nothing wired, a run never stops for a buried item', () => {
        const view = makePlayer();
        view.player.runStopAt = undefined;
        view.cursors.right.isDown = true;
        view.frames(30);
        expect(view.x()).toBeGreaterThan(BURIED.x + 2);
        view.teardown();
    });
});

describe('RunStop', () => {
    const buried = (tile: GridPosition) => tile.x === 5 && tile.y === 0;

    it('stops a run that arrives beside a stop tile, orthogonally or diagonally', () => {
        const stop = new RunStop();
        expect(stop.stepped({ x: 3, y: 1 }, { x: 4, y: 1 }, true, buried)).toBe(true);
        expect(stop.holding).toBe(true);
        const diagonal = new RunStop();
        expect(diagonal.stepped({ x: 5, y: 3 }, { x: 5, y: 1 }, true, buried)).toBe(true);
    });

    it('does not stop a step that stays beside it, or one taken without running', () => {
        const stop = new RunStop();
        expect(stop.stepped({ x: 4, y: 1 }, { x: 5, y: 1 }, true, buried)).toBe(false);
        expect(stop.stepped({ x: 3, y: 1 }, { x: 4, y: 1 }, false, buried)).toBe(false);
        expect(stop.holding).toBe(false);
    });

    it('holds until the direction or Sprint is let go', () => {
        const stop = new RunStop();
        stop.stepped({ x: 3, y: 1 }, { x: 4, y: 1 }, true, buried);
        stop.release(true, true);
        expect(stop.holding).toBe(true);
        stop.release(true, false);
        expect(stop.holding).toBe(false);
        stop.stepped({ x: 3, y: 1 }, { x: 4, y: 1 }, true, buried);
        stop.release(false, true);
        expect(stop.holding).toBe(false);
    });
});
