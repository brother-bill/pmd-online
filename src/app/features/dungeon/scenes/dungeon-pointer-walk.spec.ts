import { describe, expect, it, vi } from 'vitest';
import type { ClickWalkCancelCause, ClickWalkSnapshot } from '../lib/click-walk/dungeon-click-walk';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import type { Direction8, GridPosition } from '../../../shared/types/grid';
import {
    DungeonPointerWalk,
    pickupTally,
    type PointerWalkHost,
    type PointerWalkLeader,
    type PointerWalkScene,
    type WalkPointer,
} from './dungeon-pointer-walk';

/**
 * The dungeon's pointer (#4540), over a fake scene, leader and pointer: a
 * 10×10 room, all explored, walled round its edge, the leader on (2, 2).
 * The camera maps screen px to world px one to one, so a pointer at
 * `tileToWorld(x)` is over tile x. The leader's `update` loop is not run:
 * a "turn" here is the spec asking `autoStep` and moving the leader itself,
 * which is what `DungeonPlayer` does with the step it gets.
 */

const SIZE = 10;
const key = (x: number, y: number) => `${x},${y}`;

type Handler = (pointer: WalkPointer) => void;

interface FakePointer extends WalkPointer {
    button: number;
    buttons: number;
    wasTouch: boolean;
    isDown: boolean;
    downElement: unknown;
    x: number;
    y: number;
}

function setup(opts: { known?: (x: number, y: number) => boolean } = {}) {
    const canvas = document.createElement('canvas');
    const handlers = new Map<string, Set<Handler>>();
    const input = {
        on: vi.fn((event: string, fn: Handler) => {
            if (!handlers.has(event)) handlers.set(event, new Set());
            handlers.get(event)!.add(fn);
        }),
        off: vi.fn((event: string, fn: Handler) => handlers.get(event)?.delete(fn)),
        pointer1: { isDown: false, downElement: canvas as unknown },
        pointer2: { isDown: false, downElement: canvas as unknown },
    };
    const scene: PointerWalkScene = {
        input,
        cameras: { main: { getWorldPoint: (x: number, y: number) => ({ x, y }) } },
        game: { canvas },
    };
    const emit = (event: string, pointer: WalkPointer) => {
        for (const fn of handlers.get(event) ?? []) fn(pointer);
    };
    const listenerCount = () => [...handlers.values()].reduce((n, set) => n + set.size, 0);

    const bodies = new Set<string>();
    const items = new Set<string>();
    const traps = new Set<string>();
    const stairs = new Set<string>();
    const walls = (x: number, y: number) => x <= 0 || y <= 0 || x >= SIZE - 1 || y >= SIZE - 1;

    const state = {
        blocked: null as ClickWalkCancelCause | null,
        levelUp: false,
        mouseWalk: true,
        mouseAttack: true,
        snapshot: {
            visibleEnemyIds: [],
            leaderHp: 30,
            pickupTally: 0,
            onStairs: false,
            knownTraps: 0,
            bellyWarning: 0,
        } as ClickWalkSnapshot,
    };
    const host: PointerWalkHost = {
        blockedBy: () => state.blocked,
        floor: {
            isKnown: (x, y) => opts.known?.(x, y) ?? true,
            knownTrapAt: (x, y) => traps.has(key(x, y)),
            isStairs: (x, y) => stairs.has(key(x, y)),
            occupantAt: (x, y) => bodies.has(key(x, y)),
            itemAt: (x, y) => items.has(key(x, y)),
        },
        snapshot: () => state.snapshot,
        levelUpDismissible: () => state.levelUp,
        mouseWalk: () => state.mouseWalk,
        mouseAttack: () => state.mouseAttack,
    };

    const domTarget = new EventTarget();
    let pad: Gamepad | null = null;
    const walk = new DungeonPointerWalk(scene, host, { domTarget, readPad: () => pad });

    const leader = makeLeader(walls, bodies);
    walk.install();
    walk.bind(leader);

    const pointer = (over: Partial<FakePointer> = {}): FakePointer => ({
        button: 0,
        buttons: 1,
        wasTouch: false,
        isDown: true,
        downElement: canvas,
        x: 0,
        y: 0,
        ...over,
    });
    const at = (tile: GridPosition, over: Partial<FakePointer> = {}) =>
        pointer({ x: tileToWorld(tile.x), y: tileToWorld(tile.y), ...over });

    /** One turn: ask the leader's `autoStep`, take the step, tell the walk it landed. */
    const turn = () => {
        const step = leader.autoStep?.() ?? null;
        if (step) {
            leader.currentGridPosition = {
                x: leader.currentGridPosition.x + step.dx,
                y: leader.currentGridPosition.y + step.dy,
            };
            leader.onStepLanded?.({ ...leader.currentGridPosition });
        }
        return step;
    };

    return {
        walk,
        leader,
        state,
        bodies,
        items,
        traps,
        stairs,
        canvas,
        input,
        emit,
        listenerCount,
        domTarget,
        pointer,
        at,
        turn,
        setPad: (next: Gamepad | null) => (pad = next),
    };
}

function makeLeader(walls: (x: number, y: number) => boolean, bodies: Set<string>) {
    const leader = {
        currentGridPosition: { x: 2, y: 2 } as GridPosition,
        rotationLocked: false,
        facing: null as Direction8 | null,
        autoStep: undefined as PointerWalkLeader['autoStep'],
        onStepLanded: undefined as PointerWalkLeader['onStepLanded'],
        isFacePointerHeld: undefined as PointerWalkLeader['isFacePointerHeld'],
        faceToward: vi.fn((direction: Direction8) => {
            leader.facing = direction;
        }),
        attackToward: vi.fn((_direction: Direction8 | null) => undefined),
        canWalkStep: (sx: number, sy: number, dx: number, dy: number, ignoreBodies = false) => {
            const tx = sx + dx;
            const ty = sy + dy;
            if (walls(tx, ty)) return false;
            if (dx !== 0 && dy !== 0 && (walls(sx + dx, sy) || walls(sx, sy + dy))) return false;
            return ignoreBodies || !bodies.has(key(tx, ty));
        },
        get isRotationLocked() {
            return leader.rotationLocked;
        },
    };
    return leader;
}

function fakePad(buttons: boolean[], axes: number[] = [0, 0, 0, 0]): Gamepad {
    return { buttons: buttons.map(pressed => ({ pressed, touched: pressed, value: pressed ? 1 : 0 })), axes } as unknown as Gamepad;
}

describe('DungeonPointerWalk: the dungeon pointer (#4540)', () => {
    describe('a press', () => {
        it('a left press on the canvas starts a walk there, one leader step a turn', () => {
            const t = setup();
            t.emit('pointerdown', t.at({ x: 5, y: 2 }));
            expect(t.walk.walk.active).toBe(true);
            expect(t.walk.walk.goal?.tile).toEqual({ x: 5, y: 2 });
            t.emit('pointerup', t.at({ x: 5, y: 2 }, { isDown: false, buttons: 0 }));
            expect(t.turn()).toEqual({ dx: 1, dy: 0 });
            t.turn();
            t.turn();
            expect(t.leader.currentGridPosition).toEqual({ x: 5, y: 2 });
            expect(t.turn()).toBeNull();
            expect(t.walk.walk.active).toBe(false);
        });

        it('a right press never walks', () => {
            const t = setup();
            t.emit('pointerdown', t.at({ x: 5, y: 2 }, { button: 2, buttons: 2 }));
            expect(t.walk.walk.active).toBe(false);
            expect(t.turn()).toBeNull();
        });

        it('a press over a page element (the HUD, the chat) is not the walk\'s; a tap on the canvas walks', () => {
            const t = setup();
            const hud = document.createElement('div');
            t.emit('pointerdown', t.at({ x: 5, y: 2 }, { downElement: hud }));
            expect(t.walk.walk.active).toBe(false);

            t.emit('pointerdown', t.at({ x: 2, y: 6 }, { wasTouch: true, button: 0, buttons: 0 }));
            expect(t.walk.walk.goal?.tile).toEqual({ x: 2, y: 6 });
        });

        it('a click on a wall or an unexplored tile does nothing', () => {
            const t = setup({ known: (x, y) => !(x === 6 && y === 6) });
            t.emit('pointerdown', t.at({ x: 0, y: 2 }));
            expect(t.walk.walk.active).toBe(false);
            t.emit('pointerdown', t.at({ x: 6, y: 6 }));
            expect(t.walk.walk.active).toBe(false);
        });

        it('a click on somebody walks up beside them and turns to face them', () => {
            const t = setup();
            t.bodies.add(key(6, 2));
            t.emit('pointerdown', t.at({ x: 6, y: 2 }));
            t.emit('pointerup', t.at({ x: 6, y: 2 }, { isDown: false, buttons: 0 }));
            for (let i = 0; i < 5; i++) t.turn();
            expect(t.leader.currentGridPosition).toEqual({ x: 5, y: 2 });
            expect(t.leader.facing).toBe('right');
        });

        it('holding the left button steers the walk to the pointer before each step', () => {
            const t = setup();
            const held = t.at({ x: 7, y: 2 });
            t.emit('pointerdown', held);
            t.turn();
            expect(t.leader.currentGridPosition).toEqual({ x: 3, y: 2 });
            // Dragged down to (3, 7) with the button still held.
            held.x = tileToWorld(3);
            held.y = tileToWorld(7);
            t.emit('pointermove', held);
            t.turn();
            expect(t.walk.walk.goal?.tile).toEqual({ x: 3, y: 7 });
            expect(t.leader.currentGridPosition).toEqual({ x: 3, y: 3 });

            // Let go: the walk keeps its goal, and a later move steers nothing.
            held.isDown = false;
            held.buttons = 0;
            t.emit('pointerup', held);
            held.x = tileToWorld(8);
            t.turn();
            expect(t.walk.walk.goal?.tile).toEqual({ x: 3, y: 7 });
        });

        describe('with walking by mouse off (owner 2026-12-29)', () => {
            const off = () => {
                const t = setup();
                t.state.mouseWalk = false;
                return t;
            };

            it('a click on the floor, a known trap or the stairs walks nowhere', () => {
                const t = off();
                t.traps.add(key(6, 2));
                t.stairs.add(key(2, 6));
                for (const tile of [{ x: 5, y: 2 }, { x: 6, y: 2 }, { x: 2, y: 6 }]) {
                    t.emit('pointerdown', t.at(tile));
                    expect(t.walk.walk.active, key(tile.x, tile.y)).toBe(false);
                }
                expect(t.turn()).toBeNull();
            });

            it('a click on somebody still walks up beside them and faces them', () => {
                const t = off();
                t.bodies.add(key(5, 2));
                t.emit('pointerdown', t.at({ x: 5, y: 2 }));
                for (let i = 0; i < 4; i++) t.turn();
                expect(t.leader.currentGridPosition).toEqual({ x: 4, y: 2 });
                expect(t.leader.facing).toBe('right');
            });

            it('a click on an item still walks onto it, and holding the button steers nothing', () => {
                const t = off();
                t.items.add(key(5, 2));
                const held = t.at({ x: 5, y: 2 });
                t.emit('pointerdown', held);
                t.turn();
                held.y = tileToWorld(7);
                t.emit('pointermove', held);
                t.turn();
                expect(t.walk.walk.goal?.tile).toEqual({ x: 5, y: 2 });
                t.turn();
                expect(t.leader.currentGridPosition).toEqual({ x: 5, y: 2 });
            });

            it('a finger still walks and steers', () => {
                const t = off();
                const finger = t.at({ x: 7, y: 2 }, { wasTouch: true, buttons: 0 });
                t.emit('pointerdown', finger);
                t.turn();
                finger.x = tileToWorld(3);
                finger.y = tileToWorld(7);
                t.turn();
                expect(t.walk.walk.goal?.tile).toEqual({ x: 3, y: 7 });
            });

            it('the right button still faces, and the minimap still walks', () => {
                const t = off();
                t.emit('pointerdown', t.at({ x: 2, y: 6 }, { button: 2, buttons: 2 }));
                expect(t.leader.facing).toBe('down');
                t.emit('pointerup', t.at({ x: 2, y: 6 }, { button: 2, buttons: 0, isDown: false }));
                expect(t.walk.walkToMapTile({ x: 5, y: 2 })).toBe(true);
            });
        });

        it('the press that puts the level-up panel away does not also walk', () => {
            const t = setup();
            t.state.levelUp = true;
            t.domTarget.dispatchEvent(new Event('pointerdown'));
            t.emit('pointerdown', t.at({ x: 5, y: 2 }));
            expect(t.walk.walk.active).toBe(false);

            // The panel is gone: the next press walks.
            t.state.levelUp = false;
            t.domTarget.dispatchEvent(new Event('pointerdown'));
            t.emit('pointerdown', t.at({ x: 5, y: 2 }));
            expect(t.walk.walk.active).toBe(true);
        });

        it('the press that cancels a buffered action does not also walk (owner 2026-12-06)', () => {
            const t = setup();
            t.walk.swallowBufferCancelPress();
            t.emit('pointerdown', t.at({ x: 5, y: 2 }));
            expect(t.walk.walk.active).toBe(false);

            // Spent by that press: the next one walks.
            t.emit('pointerdown', t.at({ x: 5, y: 2 }));
            expect(t.walk.walk.active).toBe(true);
        });

        it('is refused while something captures input or owns the floor', () => {
            const t = setup();
            for (const cause of ['menu', 'floor'] as const) {
                t.state.blocked = cause;
                t.emit('pointerdown', t.at({ x: 5, y: 2 }));
                t.emit('pointerdown', t.at({ x: 5, y: 2 }, { button: 2, buttons: 2 }));
                expect(t.walk.walk.active).toBe(false);
                expect(t.walk.rightHeld).toBe(false);
                expect(t.leader.faceToward).not.toHaveBeenCalled();
            }
        });
    });

    describe('the right button held: face only', () => {
        it('faces the pointer on the press and on every move, never spends a turn, and lifts on release', () => {
            const t = setup();
            const right = t.at({ x: 6, y: 2 }, { button: 2, buttons: 2 });
            t.emit('pointerdown', right);
            expect(t.leader.facing).toBe('right');
            expect(t.leader.isFacePointerHeld?.()).toBe(true);
            expect(t.turn()).toBeNull();

            right.x = tileToWorld(2);
            right.y = tileToWorld(7);
            t.emit('pointermove', right);
            expect(t.leader.facing).toBe('down');
            expect(t.leader.currentGridPosition).toEqual({ x: 2, y: 2 });

            right.isDown = false;
            right.buttons = 0;
            t.emit('pointerup', right);
            expect(t.walk.rightHeld).toBe(false);
            expect(t.leader.isFacePointerHeld?.()).toBe(false);
        });

        it('with the attack turned off, a left click while the right button is held only turns the leader', () => {
            const t = setup();
            t.state.mouseAttack = false;
            t.emit('pointerdown', t.at({ x: 6, y: 2 }, { button: 2, buttons: 2 }));
            t.emit('pointerdown', t.at({ x: 2, y: 0 }, { button: 0, buttons: 3 }));
            expect(t.leader.facing).toBe('up');
            expect(t.leader.attackToward).not.toHaveBeenCalled();
            expect(t.walk.walk.active).toBe(false);
        });

        it('a left click while facing in place by another route (Z, the toggle) turns and does not walk', () => {
            const t = setup();
            t.leader.rotationLocked = true;
            t.emit('pointerdown', t.at({ x: 6, y: 6 }));
            expect(t.leader.facing).toBe('down-right');
            expect(t.walk.walk.active).toBe(false);
        });

        it('a right press drops a walk under way', () => {
            const t = setup();
            t.emit('pointerdown', t.at({ x: 7, y: 2 }));
            t.emit('pointerdown', t.at({ x: 2, y: 7 }, { button: 2, buttons: 2 }));
            expect(t.walk.walk.active).toBe(false);
        });
    });

    describe('a left press while the right button is held: attack (owner 2026-12-30)', () => {
        const aiming = () => {
            const t = setup();
            t.emit('pointerdown', t.at({ x: 6, y: 2 }, { button: 2, buttons: 2 }));
            return t;
        };
        const left = { button: 0, buttons: 3 };

        it('attacks toward the pointer, once, and never walks, whichever button is let go first', () => {
            for (const first of ['left', 'right'] as const) {
                const t = aiming();
                t.emit('pointerdown', t.at({ x: 2, y: 6 }, left));
                expect(t.leader.attackToward.mock.calls).toEqual([['down']]);
                // Held, dragged, let go one at a time: nothing more.
                t.emit('pointermove', t.at({ x: 7, y: 2 }, left));
                t.emit('pointerup', t.at({ x: 7, y: 2 }, first === 'left' ? { button: 0, buttons: 2 } : { button: 2, buttons: 1 }));
                expect(t.walk.rightHeld).toBe(first === 'left');
                t.emit('pointermove', t.at({ x: 7, y: 3 }, { buttons: first === 'left' ? 2 : 1 }));
                t.emit('pointerup', t.at({ x: 7, y: 3 }, { button: first === 'left' ? 2 : 0, buttons: 0, isDown: false }));
                expect(t.leader.attackToward).toHaveBeenCalledTimes(1);
                expect(t.walk.rightHeld).toBe(false);
                expect(t.walk.walk.active).toBe(false);
                expect(t.turn()).toBeNull();
            }
        });

        it('over the leader’s own tile it attacks the way the leader faces', () => {
            const t = aiming();
            t.emit('pointerdown', t.at({ x: 2, y: 2 }, left));
            expect(t.leader.attackToward.mock.calls).toEqual([[null]]);
        });

        it('does nothing while a dialog is open or the floor is not the player’s', () => {
            for (const cause of ['menu', 'floor'] as const) {
                const t = aiming();
                t.state.blocked = cause;
                t.emit('pointerdown', t.at({ x: 2, y: 6 }, left));
                expect(t.leader.attackToward).not.toHaveBeenCalled();
                expect(t.walk.walk.active).toBe(false);
            }
        });

        it('a press on the HUD is the HUD’s', () => {
            const t = aiming();
            t.emit('pointerdown', t.at({ x: 2, y: 6 }, { ...left, downElement: document.createElement('button') }));
            expect(t.leader.attackToward).not.toHaveBeenCalled();
        });

        it('still attacks when the right press itself was taken by something else', () => {
            const t = setup();
            t.walk.swallowBufferCancelPress();
            t.emit('pointerdown', t.at({ x: 6, y: 2 }, { button: 2, buttons: 2 }));
            expect(t.walk.rightHeld).toBe(false);
            t.emit('pointerdown', t.at({ x: 6, y: 2 }, left));
            expect(t.leader.attackToward.mock.calls).toEqual([['right']]);
            expect(t.walk.walk.active).toBe(false);
        });

        it('the press that puts the level-up panel away is only that, with no pointerdown to say so', () => {
            const t = aiming();
            t.state.levelUp = true;
            t.domTarget.dispatchEvent(new MouseEvent('mousedown', left));
            t.emit('pointerdown', t.at({ x: 2, y: 6 }, left));
            expect(t.leader.attackToward).not.toHaveBeenCalled();
            expect(t.walk.walk.active).toBe(false);
        });

        it('a left click after a release nobody saw walks as ever', () => {
            const t = aiming();
            t.emit('pointerdown', t.at({ x: 5, y: 2 }));
            expect(t.leader.attackToward).not.toHaveBeenCalled();
            expect(t.walk.walk.active).toBe(true);
        });

        it('a one-button mouse and a finger attack nothing: their presses are what they were', () => {
            const t = setup();
            // macOS: Ctrl+click reaches Phaser as the left button with `buttons` 2.
            t.emit('pointerdown', t.at({ x: 5, y: 2 }, { button: 0, buttons: 2 }));
            expect(t.walk.walk.active).toBe(true);
            t.emit('pointerdown', t.at({ x: 2, y: 5 }, { wasTouch: true, buttons: 0 }));
            expect(t.walk.walk.goal?.tile).toEqual({ x: 2, y: 5 });
            expect(t.leader.attackToward).not.toHaveBeenCalled();
        });
    });

    describe('what drops a walk', () => {
        const walking = () => {
            const t = setup();
            t.emit('pointerdown', t.at({ x: 7, y: 7 }));
            t.emit('pointerup', t.at({ x: 7, y: 7 }, { isDown: false, buttons: 0 }));
            t.walk.tick();
            expect(t.walk.walk.active).toBe(true);
            return t;
        };

        it('a key press, but not a held key\'s auto-repeat', () => {
            const t = walking();
            t.domTarget.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', repeat: true }));
            expect(t.walk.walk.active).toBe(true);
            t.domTarget.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
            expect(t.walk.walk.active).toBe(false);
        });

        it('a pad button press, not one already held', () => {
            const t = setup();
            t.setPad(fakePad([true, false]));
            t.walk.tick();
            t.emit('pointerdown', t.at({ x: 7, y: 7 }));
            t.walk.tick();
            expect(t.walk.walk.active).toBe(true);
            t.setPad(fakePad([true, true]));
            t.walk.tick();
            expect(t.walk.walk.active).toBe(false);
        });

        it('a stick press', () => {
            const t = walking();
            t.setPad(fakePad([false]));
            t.walk.tick();
            t.setPad(fakePad([false], [0.9, 0, 0, 0]));
            t.walk.tick();
            expect(t.walk.walk.active).toBe(false);
        });

        it('a second finger (a pinch), on its press and on the frame', () => {
            const t = walking();
            t.input.pointer1.isDown = true;
            t.input.pointer2.isDown = true;
            t.emit('pointerdown', t.at({ x: 3, y: 3 }, { wasTouch: true, buttons: 0 }));
            expect(t.walk.walk.active).toBe(false);

            const u = walking();
            u.input.pointer1.isDown = true;
            u.input.pointer2.isDown = true;
            u.walk.tick();
            expect(u.walk.walk.active).toBe(false);
        });

        it('but not a finger on a DOM control over the field, nor one Phaser never saw lift', () => {
            // Phaser makes a pointer of a touch on a HUD button too (it
            // listens on window): a thumb resting there is not a pinch
            // (Discord 2026-12-04, pinchingOnCanvas).
            const t = walking();
            t.input.pointer1.isDown = true;
            t.input.pointer2.isDown = true;
            t.input.pointer2.downElement = document.createElement('button');
            t.walk.tick();
            expect(t.walk.walk.active).toBe(true);
        });

        it.each([['menu'], ['floor']] as const)('the floor or input being taken (%s)', cause => {
            const t = walking();
            t.state.blocked = cause;
            t.walk.tick();
            expect(t.walk.walk.active).toBe(false);
        });

        it('a new leader (a floor advance, a boss floor, a leader switch), which is wired afresh', () => {
            const t = walking();
            const old = t.leader;
            const fresh = makeLeader(() => false, new Set());
            t.walk.bind(fresh);
            expect(t.walk.walk.active).toBe(false);
            expect(fresh.autoStep).toBeTypeOf('function');
            expect(fresh.onStepLanded).toBeTypeOf('function');
            // The old leader's hook no longer drives anything.
            expect(old.autoStep?.()).toBeNull();

            // A click now walks the new leader.
            t.emit('pointerdown', t.at({ x: 2, y: 5 }));
            expect(fresh.autoStep?.()).toEqual({ dx: 0, dy: 1 });
        });

        it('leaving the scene, which takes every listener off', () => {
            const t = walking();
            t.walk.dispose();
            expect(t.walk.walk.active).toBe(false);
            expect(t.listenerCount()).toBe(0);
            expect(t.leader.autoStep).toBeUndefined();
            // A key on the window reaches nothing now.
            t.domTarget.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
        });

        it('an enemy coming into view, after the step that showed it', () => {
            const t = walking();
            t.turn();
            expect(t.walk.walk.active).toBe(true);
            t.state.snapshot = { ...t.state.snapshot, visibleEnemyIds: ['foe'] };
            t.turn();
            expect(t.walk.walk.active).toBe(false);
        });

        it('what the turn did after a step landed (a hit), before another step is taken', () => {
            const t = walking();
            t.turn();
            const at = { ...t.leader.currentGridPosition };
            // The turn plays out after the landing: the leader is hit.
            t.state.snapshot = { ...t.state.snapshot, leaderHp: 25 };
            expect(t.turn()).toBeNull();
            expect(t.leader.currentGridPosition).toEqual(at);
            expect(t.walk.walk.active).toBe(false);
        });

        it.each([
            ['a trap found', { knownTraps: 1 }],
            ['a hunger warning', { bellyWarning: 1 }],
        ] as const)('%s (owner 2026-12-04)', (_name, change) => {
            const t = walking();
            t.turn();
            t.state.snapshot = { ...t.state.snapshot, ...change };
            expect(t.turn()).toBeNull();
            expect(t.walk.walk.active).toBe(false);
        });
    });

    describe('a spot picked on the minimap (owner 2026-12-04)', () => {
        it('walks the leader there, one step a turn, as a click does', () => {
            const t = setup();
            expect(t.walk.walkToMapTile({ x: 5, y: 2 })).toBe(true);
            expect(t.walk.walk.goal?.tile).toEqual({ x: 5, y: 2 });
            for (let i = 0; i < 5; i++) t.turn();
            expect(t.leader.currentGridPosition).toEqual({ x: 5, y: 2 });
            expect(t.walk.walk.active).toBe(false);
        });

        it('a wall picked takes the nearest open tile', () => {
            const t = setup();
            // (9, 2) is the room's east wall; (8, 2) is open floor beside it.
            expect(t.walk.walkToMapTile({ x: 9, y: 2 })).toBe(true);
            expect(t.walk.walk.goal?.tile).toEqual({ x: 8, y: 2 });
        });

        it('is refused on the leader’s own tile and while the floor or input is taken', () => {
            const t = setup();
            expect(t.walk.walkToMapTile({ x: 2, y: 2 })).toBe(false);
            t.state.blocked = 'menu';
            expect(t.walk.walkToMapTile({ x: 5, y: 5 })).toBe(false);
            expect(t.walk.walk.active).toBe(false);
        });

        it('the Ⓐ that picked the spot does not stop it; the next press does', () => {
            const t = setup();
            t.setPad(fakePad([false]));
            t.walk.tick();
            // Ⓐ goes down on the map's cursor; the walk starts with it held.
            t.setPad(fakePad([true]));
            expect(t.walk.walkToMapTile({ x: 7, y: 7 })).toBe(true);
            t.walk.tick();
            expect(t.walk.walk.active).toBe(true);
            t.setPad(fakePad([false]));
            t.walk.tick();
            expect(t.walk.walk.active).toBe(true);
            t.setPad(fakePad([true]));
            t.walk.tick();
            expect(t.walk.walk.active).toBe(false);
        });

        it('stops on a key press like any walk', () => {
            const t = setup();
            t.walk.walkToMapTile({ x: 7, y: 7 });
            t.domTarget.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
            expect(t.walk.walk.active).toBe(false);
        });
    });

    it('turns the canvas context menu off', () => {
        const t = setup();
        const menu = new MouseEvent('contextmenu', { cancelable: true });
        t.canvas.dispatchEvent(menu);
        expect(menu.defaultPrevented).toBe(true);
    });

    it('a right press that began on the canvas opens no menu where it ends; one on the HUD still may', () => {
        const t = setup();
        const press = (target: EventTarget) => {
            const down = new MouseEvent('mousedown', { button: 2, buttons: 2 });
            Object.defineProperty(down, 'target', { value: target });
            t.domTarget.dispatchEvent(new Event('pointerdown'));
            t.domTarget.dispatchEvent(down);
            const menu = new MouseEvent('contextmenu', { button: 2, cancelable: true });
            t.domTarget.dispatchEvent(menu);
            return menu.defaultPrevented;
        };
        expect(press(t.canvas)).toBe(true);
        expect(press(document.createElement('div'))).toBe(false);
    });

    it('a second visit adds no more listeners than the first', () => {
        const t = setup();
        const first = t.listenerCount();
        t.walk.install();
        expect(t.listenerCount()).toBe(first);
        t.walk.dispose();
        const again = new DungeonPointerWalk(
            { input: t.input, cameras: { main: { getWorldPoint: (x, y) => ({ x, y }) } }, game: { canvas: t.canvas } },
            {} as PointerWalkHost,
            { domTarget: t.domTarget, readPad: () => null },
        );
        again.install();
        expect(t.listenerCount()).toBe(first);
    });

    it('the pickup tally is the bag\'s items plus the money', () => {
        expect(pickupTally([{ count: 2 }, { count: 1 }], 40)).toBe(43);
    });
});
