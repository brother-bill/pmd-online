import { afterEach, describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { DungeonPlayer } from './dungeon-player';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { KeyTapLatch } from '../../../../shared/lib/input/key-tap-latch';
import type { ConfusionRedirect, EntityAction } from '../turn-system/entity-types';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The pad the update loop polls (`activeGamepad` reads
 * `navigator.getGamepads`, which jsdom does not have); null is "no pad".
 */
function connectPad(pad: Gamepad | null): void {
    Object.defineProperty(navigator, 'getGamepads', {
        configurable: true,
        value: () => (pad ? [pad] : []),
    });
}

/**
 * The click walk's hooks on the leader (#4540): `autoStep` (the planned
 * walk's next step), `onStepLanded`, `canWalkStep`, `isRotationLocked` and
 * `faceToward`. The scene wires them; this pins what the walker does with
 * them, through its REAL update loop and movement stream (`setupRxJS`), so
 * an auto step meets confusion, rooting, `actionsHeld` and body blocking
 * exactly where a key press does.
 *
 * Built over the prototype, as `confusion.spec` and the other
 * `dungeon-player-*` specs do: the constructor mounts Phaser sprites. Only
 * the fields the loop reads are given.
 */
interface Key {
    isDown: boolean;
}

/** A 10x10 floor; `walls` are type-0 tiles. */
function makePlayer(opts: { at?: GridPosition; walls?: string[] } = {}) {
    const at = opts.at ?? { x: 5, y: 5 };
    const walls = new Set(opts.walls ?? []);
    const cursors: Record<'left' | 'right' | 'up' | 'down', Key> = {
        left: { isDown: false },
        right: { isDown: false },
        up: { isDown: false },
        down: { isDown: false },
    };
    const graphics = {
        setDepth: vi.fn(),
        clear: vi.fn(),
        fillStyle: vi.fn(),
        fillRect: vi.fn(),
        lineStyle: vi.fn(),
        strokeRect: vi.fn(),
    };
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
    const occupied = new Set<string>();
    const decided: EntityAction[] = [];
    const completed: EntityAction[] = [];

    const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
        destroy$: new Subject<void>(),
        input$: new Subject<{ dx: number; dy: number; timestamp: number }>(),
        update$: new Subject<{ time: number; delta: number }>(),
        keyTaps: new KeyTapLatch(),
        logger: { debug: vi.fn() },
        scene: {
            events: { on: vi.fn(), off: vi.fn() },
            time: { now: 0 },
            add: { graphics: vi.fn(() => graphics) },
        },
        sprite,
        shadow,
        animationDriver: driver,
        cursors,
        dataManager: {
            getTileAt: (x: number, y: number) =>
                x < 0 || y < 0 || x >= 10 || y >= 10
                    ? null
                    : { type: walls.has(`${x},${y}`) ? 0 : 2 },
        },
        currentGridPosition: { ...at },
        currentDirection: 'down',
        isMoving: false,
        isAttacking: false,
        rotationLocked: false,
        turnLocked: false,
        tileOccupiedCheck: (x: number, y: number) => occupied.has(`${x},${y}`),
        onTurnActionDecided: (action: EntityAction) => decided.push(action),
        onTurnActionComplete: (action: EntityAction) => completed.push(action),
    }) as unknown as DungeonPlayer;
    const priv = player as unknown as Record<string, unknown> & {
        setupRxJS(): void;
        update$: Subject<{ time: number; delta: number }>;
        destroy$: Subject<void>;
        isBumping: boolean;
        isWarping: boolean;
        isDisplacing: boolean;
    };
    priv.setupRxJS();

    let time = 0;
    /** One scene frame; a whole second is enough to land any step. */
    const frame = (delta = 1000) => {
        time += delta;
        priv.update$.next({ time, delta });
    };
    /** Frames until the leader is standing again (a step takes two). */
    const settle = () => {
        frame();
        frame();
    };
    return {
        player,
        priv,
        cursors,
        occupied,
        decided,
        completed,
        driver,
        graphics,
        frame,
        settle,
        teardown: () => priv.destroy$.next(),
    };
}

describe('DungeonPlayer click-walk hooks', () => {
    afterEach(() => {
        Reflect.deleteProperty(navigator, 'getGamepads');
    });

    describe('autoStep', () => {
        it('takes one tile and completes one turn action per step', () => {
            const view = makePlayer();
            const autoStep = vi.fn(() => ({ dx: 1, dy: 0 }));
            view.player.autoStep = autoStep;

            view.frame();
            // Decided on the frame it was asked, like a key press…
            expect(view.decided).toEqual([
                { type: 'move', direction: 'right', targetPosition: { x: 6, y: 5 } },
            ]);
            expect(view.completed).toEqual([]);
            expect(view.driver.playWalk).toHaveBeenCalledWith('right', false);

            // …and not asked again while the step is in flight.
            view.frame();
            expect(autoStep).toHaveBeenCalledOnce();
            expect(view.player.currentGridPosition).toEqual({ x: 6, y: 5 });
            expect(view.completed).toEqual([
                { type: 'move', direction: 'right', targetPosition: { x: 6, y: 5 } },
            ]);
            view.teardown();
        });

        it('asks for nothing and does nothing when it returns null, or an illegal step', () => {
            for (const step of [null, { dx: 0, dy: 0 }, { dx: 2, dy: 0 }, { dx: 0.5, dy: 1 }]) {
                const view = makePlayer();
                view.player.autoStep = () => step;
                view.settle();
                expect(view.decided).toEqual([]);
                expect(view.player.currentGridPosition).toEqual({ x: 5, y: 5 });
                view.teardown();
            }
        });

        it.each([
            ['turn-locked', (v: ReturnType<typeof makePlayer>) => (v.player.turnLocked = true)],
            [
                'under a menu',
                (v: ReturnType<typeof makePlayer>) => (v.player.isUiCaptured = () => true),
            ],
            ['rotation-locked', (v: ReturnType<typeof makePlayer>) => (v.priv['rotationLocked'] = true)],
            ['bumping', (v: ReturnType<typeof makePlayer>) => (v.priv.isBumping = true)],
            ['displaced', (v: ReturnType<typeof makePlayer>) => (v.priv.isDisplacing = true)],
        ])('is not even asked while %s', (_name, lock) => {
            const view = makePlayer();
            const autoStep = vi.fn(() => ({ dx: 1, dy: 0 }));
            view.player.autoStep = autoStep;
            lock(view);
            view.settle();
            expect(autoStep).not.toHaveBeenCalled();
            expect(view.decided).toEqual([]);
            expect(view.player.currentGridPosition).toEqual({ x: 5, y: 5 });
            view.teardown();
        });

        it('a held key wins over it', () => {
            const view = makePlayer();
            const autoStep = vi.fn(() => ({ dx: 1, dy: 0 }));
            view.player.autoStep = autoStep;
            view.cursors.up.isDown = true;
            view.frame();
            expect(autoStep).not.toHaveBeenCalled();
            expect(view.decided).toEqual([
                { type: 'move', direction: 'up', targetPosition: { x: 5, y: 4 } },
            ]);
            view.teardown();
        });

        it('a key held while the turn is locked still keeps it out', () => {
            const view = makePlayer();
            const autoStep = vi.fn(() => ({ dx: 1, dy: 0 }));
            view.player.autoStep = autoStep;
            view.cursors.up.isDown = true;
            view.player.turnLocked = true;
            view.frame();
            view.player.turnLocked = false;
            view.cursors.up.isDown = false;
            view.frame();
            // Asked only on the frame no direction was held.
            expect(autoStep).toHaveBeenCalledOnce();
            view.teardown();
        });

        it('a held pad direction wins over it', () => {
            const view = makePlayer();
            const autoStep = vi.fn(() => ({ dx: 1, dy: 0 }));
            view.player.autoStep = autoStep;
            connectPad({ axes: [0, 1], buttons: [], connected: true } as unknown as Gamepad);
            view.frame();
            expect(autoStep).not.toHaveBeenCalled();
            expect(view.decided).toEqual([
                { type: 'move', direction: 'down', targetPosition: { x: 5, y: 6 } },
            ]);
            view.teardown();
        });

        it('goes through confusion: the step lands where the roll sends it', () => {
            const view = makePlayer();
            const asked: [string, Direction8][] = [];
            const redirect: ConfusionRedirect = (kind, intended) => {
                asked.push([kind, intended]);
                return 'up-left';
            };
            view.player.confusionRedirect = redirect;
            view.player.autoStep = () => ({ dx: 1, dy: 0 });
            view.frame();
            expect(asked).toEqual([['move', 'right']]);
            expect(view.decided).toEqual([
                { type: 'move', direction: 'up-left', targetPosition: { x: 4, y: 4 } },
            ]);
            view.teardown();
        });

        it("goes through confusion's hold: the turn is spent standing still", () => {
            const view = makePlayer();
            view.player.confusionRedirect = () => 'hold';
            view.player.autoStep = () => ({ dx: 1, dy: 0 });
            view.frame();
            expect(view.decided).toEqual([{ type: 'wait', confused: true }]);
            expect(view.player.currentGridPosition).toEqual({ x: 5, y: 5 });
            view.teardown();
        });

        it('goes through rooting: the leader turns, does not step, and hears why', () => {
            const view = makePlayer();
            const rooted = vi.fn();
            view.player.movementRooted = () => true;
            view.player.onRootedStep = rooted;
            view.player.autoStep = () => ({ dx: 1, dy: 0 });
            view.settle();
            expect(view.decided).toEqual([]);
            expect(view.player.direction).toBe('right');
            expect(view.player.currentGridPosition).toEqual({ x: 5, y: 5 });
            expect(rooted).toHaveBeenCalled();
            view.teardown();
        });

        it('goes through actionsHeld and body blocking like a key press', () => {
            const held = makePlayer();
            const onHeld = vi.fn();
            held.player.actionsHeld = () => true;
            held.player.onActionHeld = onHeld;
            held.player.autoStep = () => ({ dx: 1, dy: 0 });
            held.frame();
            expect(held.decided).toEqual([]);
            expect(onHeld).toHaveBeenCalled();
            held.teardown();

            const blocked = makePlayer();
            const onBlocked = vi.fn();
            blocked.occupied.add('6,5');
            blocked.player.onBodyBlocked = onBlocked;
            blocked.player.autoStep = () => ({ dx: 1, dy: 0 });
            blocked.settle();
            expect(blocked.decided).toEqual([]);
            // Reported once for the tile, as a held key is.
            expect(onBlocked).toHaveBeenCalledExactlyOnceWith(6, 5);
            blocked.teardown();
        });
    });

    describe('onStepLanded', () => {
        it('fires once per landed step, after onTurnActionComplete', () => {
            const view = makePlayer();
            const order: string[] = [];
            const landed: GridPosition[] = [];
            view.player.onTurnActionComplete = () => order.push('complete');
            view.player.onStepLanded = pos => {
                order.push('landed');
                landed.push(pos);
            };
            const plan = [
                { dx: 1, dy: 0 },
                { dx: 0, dy: 1 },
            ];
            view.player.autoStep = () => plan.shift() ?? null;
            view.settle();
            view.settle();
            view.settle();
            expect(landed).toEqual([
                { x: 6, y: 5 },
                { x: 6, y: 6 },
            ]);
            expect(order).toEqual(['complete', 'landed', 'complete', 'landed']);
            view.teardown();
        });

        it('fires for a keyboard step too, and not for a step that never started', () => {
            const view = makePlayer({ walls: ['5,4'] });
            const landed = vi.fn();
            view.player.onStepLanded = landed;
            view.cursors.up.isDown = true; // into the wall
            view.settle();
            expect(landed).not.toHaveBeenCalled();
            view.cursors.up.isDown = false;
            view.cursors.down.isDown = true;
            view.frame();
            view.cursors.down.isDown = false;
            view.frame();
            expect(landed).toHaveBeenCalledExactlyOnceWith({ x: 5, y: 6 });
            view.teardown();
        });

        it('onStepCounted hears the same landings, right after onStepLanded (doc 91 §2.2)', () => {
            const view = makePlayer({ walls: ['5,4'] });
            const order: string[] = [];
            view.player.onStepLanded = () => order.push('landed');
            view.player.onStepCounted = () => order.push('counted');
            view.cursors.up.isDown = true; // into the wall: no step
            view.settle();
            view.cursors.up.isDown = false;
            const plan = [
                { dx: 1, dy: 0 },
                { dx: 0, dy: 1 },
            ];
            view.player.autoStep = () => plan.shift() ?? null;
            view.settle();
            view.settle();
            view.settle();
            expect(order).toEqual(['landed', 'counted', 'landed', 'counted']);
            view.teardown();
        });
    });

    describe('faceToward', () => {
        it('turns and idles in place, spending no turn', () => {
            const view = makePlayer();
            view.player.faceToward('up-right');
            expect(view.player.direction).toBe('up-right');
            expect(view.driver.setIdle).toHaveBeenCalledWith('up-right');
            expect(view.decided).toEqual([]);
            expect(view.completed).toEqual([]);
            expect(view.player.currentGridPosition).toEqual({ x: 5, y: 5 });
            view.teardown();
        });

        it('redraws the facing highlight only while rotation-locked', () => {
            const view = makePlayer();
            view.player.faceToward('left');
            expect(view.graphics.fillRect).not.toHaveBeenCalled();

            view.priv['rotationLocked'] = true;
            expect(view.player.isRotationLocked).toBe(true);
            view.player.faceToward('up');
            // The tile above (5, 4), in world px.
            const tile = view.priv['TILE_SIZE'] as number;
            expect(view.graphics.fillRect).toHaveBeenLastCalledWith(5 * tile, 4 * tile, tile, tile);
            expect(view.decided).toEqual([]);
            expect(view.completed).toEqual([]);
            view.teardown();
        });

        it('is a no-op for the facing it already has, and mid-step', () => {
            const view = makePlayer();
            view.player.faceToward('down');
            expect(view.driver.setIdle).not.toHaveBeenCalled();

            view.player.autoStep = () => ({ dx: 1, dy: 0 });
            view.frame(); // the step starts
            view.player.faceToward('up');
            expect(view.player.direction).toBe('right');
            view.teardown();
        });
    });

    describe('canWalkStep', () => {
        /** Does a held key take that step from (5, 5)? */
        function keyboardSteps(
            dx: number,
            dy: number,
            setup: (v: ReturnType<typeof makePlayer>) => void,
        ): boolean {
            const view = makePlayer({ walls: ['6,5', '4,4'] });
            setup(view);
            if (dx < 0) view.cursors.left.isDown = true;
            if (dx > 0) view.cursors.right.isDown = true;
            if (dy < 0) view.cursors.up.isDown = true;
            if (dy > 0) view.cursors.down.isDown = true;
            view.frame();
            const moved = view.decided.length > 0;
            view.teardown();
            return moved;
        }

        it('matches the keyboard: wall, corner, body, open floor', () => {
            const view = makePlayer({ walls: ['6,5', '4,4'] });
            view.occupied.add('5,6');
            const cases: [number, number, boolean, string][] = [
                [1, 0, false, 'into a wall'],
                [1, -1, false, 'diagonal past a wall corner (6,5)'],
                [-1, -1, false, 'diagonal into a wall (4,4)'],
                [0, 1, false, 'onto a body'],
                [-1, 0, true, 'open floor'],
                [-1, 1, true, 'open diagonal'],
            ];
            for (const [dx, dy, expected, name] of cases) {
                expect(view.player.canWalkStep(5, 5, dx, dy), name).toBe(expected);
                expect(
                    keyboardSteps(dx, dy, v => v.occupied.add('5,6')),
                    `keyboard: ${name}`,
                ).toBe(expected);
            }
            view.teardown();
        });

        it('ignoreBodies asks whether the step is legal with nobody on the tile', () => {
            const view = makePlayer({ walls: ['6,5'] });
            view.occupied.add('5,6');
            expect(view.player.canWalkStep(5, 5, 0, 1)).toBe(false);
            expect(view.player.canWalkStep(5, 5, 0, 1, true)).toBe(true);
            // A wall is a wall either way.
            expect(view.player.canWalkStep(5, 5, 1, 0, true)).toBe(false);
            view.teardown();
        });

        it('is refused while rooted, as every keyboard step is', () => {
            const view = makePlayer();
            view.player.movementRooted = () => true;
            expect(view.player.canWalkStep(5, 5, -1, 0)).toBe(false);
            view.teardown();
        });
    });
});
