import { afterEach, describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { BALANCE } from '../../../../shared/config/balance.config';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { KeyTapLatch } from '../../../../shared/lib/input/key-tap-latch';
import { bellyWarningLevel, type BellyWarningLevel } from '../turn-system/belly-warning';
import type { EntityAction } from '../turn-system/entity-types';
import type { Direction8 } from '../../../../shared/types/grid';
import { DungeonPlayer } from './dungeon-player';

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
 * The hunger stop on a held walk or sprint (#5509, owner 2026-12-04; a
 * player starved to death while sprinting), through the walker's REAL update
 * loop and movement stream. Each landed step drains one belly point, as a
 * turn of the engine would, and the scene's wiring (`bellyWarning`,
 * `onHungerStop`) is given as the scene gives it.
 *
 * Built over the prototype, as `dungeon-player-auto-step.spec.ts` is: the
 * constructor mounts Phaser sprites. Only the fields the loop reads are given.
 */
interface Key {
    isDown: boolean;
}

function makePlayer(startBelly: number) {
    const cursors: Record<'left' | 'right' | 'up' | 'down', Key> = {
        left: { isDown: false },
        right: { isDown: false },
        up: { isDown: false },
        down: { isDown: false },
    };
    const at = { x: 1, y: 5 };
    const sprite = {
        scene: {},
        x: tileToWorld(at.x),
        y: tileToWorld(at.y),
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
    const stops: BellyWarningLevel[] = [];
    const state = { belly: startBelly };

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
        // A long open corridor: nothing but the hunger stop ends the walk.
        dataManager: {
            getTileAt: (x: number, y: number) => (x < 0 || y < 0 || x >= 60 || y >= 10 ? null : { type: 2 }),
        },
        currentGridPosition: { ...at },
        currentDirection: 'right',
        isMoving: false,
        isAttacking: false,
        rotationLocked: false,
        turnLocked: false,
        tileOccupiedCheck: () => false,
        onTurnActionDecided: (action: EntityAction) => steps.push(action),
        onTurnActionComplete: () => undefined,
        // Sprint held the whole time: the run is what starved the player.
        sprintHeld: () => true,
        // One belly point a step, taken as the step lands (the turn's drain).
        onStepLanded: () => {
            state.belly = Math.max(0, state.belly - 1);
        },
        bellyWarning: () => bellyWarningLevel(state.belly),
        onHungerStop: (level: BellyWarningLevel) => stops.push(level),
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
    return { player, cursors, steps, stops, state, frame, frames, teardown: () => priv.destroy$.next() };
}

describe('DungeonPlayer hunger stop (held walk and sprint)', () => {
    afterEach(() => {
        Reflect.deleteProperty(navigator, 'getGamepads');
    });

    it('a held sprint stops when the belly drops below the first line, and walks again only on a new press', () => {
        const first = BALANCE.bellyWarningBelow.first;
        const view = makePlayer(first + 2);
        view.cursors.right.isDown = true;
        view.frames(20);
        expect(view.player.isRunHeld).toBe(true);

        // Two steps above the line, the third crosses it: the leader stands
        // on the tile it crossed on, however long the key stays held.
        expect(view.state.belly).toBe(first - 1);
        expect(view.steps).toHaveLength(3);
        expect(view.stops).toEqual([1]);
        const stoppedAt = { ...view.player.currentGridPosition };
        view.frames(10);
        expect(view.steps).toHaveLength(3);
        expect(view.player.currentGridPosition).toEqual(stoppedAt);

        // Let go, press again: the walk resumes, and carries on (above the
        // second line every step does) until the next line.
        view.cursors.right.isDown = false;
        view.frame();
        view.cursors.right.isDown = true;
        view.frames(4);
        expect(view.steps.length).toBeGreaterThan(3);
        expect(view.player.currentGridPosition.x).toBeGreaterThan(stoppedAt.x);
        expect(view.stops).toEqual([1]);
        view.teardown();
    });

    it('stops at every line: below the second, and when starvation begins', () => {
        const view = makePlayer(BALANCE.bellyWarningBelow.first);
        view.cursors.right.isDown = true;
        const pressAgain = () => {
            view.cursors.right.isDown = false;
            view.frame();
            view.cursors.right.isDown = true;
        };
        view.frames(10);
        expect(view.stops).toEqual([1]);
        pressAgain();
        view.frames(40);
        expect(view.stops).toEqual([1, 2]);
        expect(view.state.belly).toBe(BALANCE.bellyWarningBelow.second - 1);
        pressAgain();
        view.frames(40);
        expect(view.stops).toEqual([1, 2, 3]);
        expect(view.state.belly).toBe(0);
        view.teardown();
    });

    it('starving, a held key takes one step and each further step needs its own press', () => {
        const view = makePlayer(0);
        view.cursors.right.isDown = true;
        view.frames(10);
        expect(view.steps).toHaveLength(1);
        // Starvation already began before this walk: no new line to announce.
        expect(view.stops).toEqual([]);

        for (let press = 2; press <= 4; press++) {
            view.cursors.right.isDown = false;
            view.frame();
            view.cursors.right.isDown = true;
            view.frames(10);
            expect(view.steps).toHaveLength(press);
        }
        view.teardown();
    });

    it('a quick tap while starving still steps every time', () => {
        const view = makePlayer(0);
        for (let tap = 1; tap <= 3; tap++) {
            view.cursors.right.isDown = true;
            view.frame();
            view.cursors.right.isDown = false;
            view.frames(3);
            expect(view.steps).toHaveLength(tap);
        }
        view.teardown();
    });

    it('the pad: a held stick stops at the line and the stick back to neutral is the release', () => {
        const view = makePlayer(BALANCE.bellyWarningBelow.first + 1);
        const stick = { axes: [1, 0], buttons: [], connected: true } as unknown as Gamepad;
        connectPad(stick);
        view.frames(10);
        expect(view.stops).toEqual([1]);
        const stoppedSteps = view.steps.length;
        view.frames(5);
        expect(view.steps).toHaveLength(stoppedSteps);

        connectPad({ axes: [0, 0], buttons: [], connected: true } as unknown as Gamepad);
        view.frame();
        connectPad(stick);
        view.frames(2);
        expect(view.steps.length).toBeGreaterThan(stoppedSteps);
        view.teardown();
    });

    it('with nothing wired, a held walk never stops for hunger', () => {
        const view = makePlayer(BALANCE.bellyWarningBelow.first + 1);
        view.player.bellyWarning = undefined;
        view.cursors.right.isDown = true;
        view.frames(30);
        expect(view.stops).toEqual([]);
        expect(view.steps.length).toBeGreaterThanOrEqual(14);
        view.teardown();
    });
});
