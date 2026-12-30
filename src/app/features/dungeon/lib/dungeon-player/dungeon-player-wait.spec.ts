import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
import { Subject } from 'rxjs';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { DungeonPlayer } from './dungeon-player';
import type { RestWatch } from './rest-hold';
import { SHIPPED_REST, type RestRoutes } from './rest-routes';
import { BALANCE } from '../../../../shared/config/balance.config';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { KeyTapLatch } from '../../../../shared/lib/input/key-tap-latch';
import type { EntityAction } from '../turn-system/entity-types';
import type { Direction8 } from '../../../../shared/types/grid';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/** Phaser's `JustDown`: true once per keydown, and it consumes the edge. */
function justDown(key: { _justDown?: boolean }): boolean {
    const down = !!key._justDown;
    key._justDown = false;
    return down;
}

/**
 * Wait (owner 2026-12-02): the attack press with Sprint held passes the turn
 * and never swings; held, it keeps passing turns until the game or the player
 * ends it. Driven through the walker's REAL frame loop (`setupRxJS`), built
 * over the prototype as the other `dungeon-player-*` specs are.
 */
interface Key {
    isDown: boolean;
    _justDown?: boolean;
}

function connectPad(pressed: number[]): void {
    const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: 0, touched: false }));
    const pad = { buttons, axes: [0, 0, 0, 0], connected: true, index: 0, id: 'test pad', mapping: 'standard' };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
}

function makePlayer() {
    const at = { x: 5, y: 5 };
    const cursors: Record<'left' | 'right' | 'up' | 'down', Key> = {
        left: { isDown: false },
        right: { isDown: false },
        up: { isDown: false },
        down: { isDown: false },
    };
    const spaceKey: Key = { isDown: false };
    const sprite = {
        scene: {},
        x: tileToWorld(at.x),
        y: tileToWorld(at.y),
        anims: { isPlaying: false, currentAnim: null },
        setPosition: vi.fn(),
        play: vi.fn(),
        once: vi.fn(),
        off: vi.fn(),
    };
    const shadow = { scene: {}, x: sprite.x, y: sprite.y, setPosition: vi.fn(), play: vi.fn() };
    const driver = {
        playWalk: vi.fn(),
        playAttack: vi.fn(),
        setIdle: vi.fn((_d: Direction8) => undefined),
    };
    const decided: EntityAction[] = [];
    const completed: EntityAction[] = [];
    const stopped: string[] = [];
    let sprint = false;
    let routes: RestRoutes = SHIPPED_REST;
    let now: RestWatch = { hp: 10, maxHp: 20, hits: 0, statuses: [], visibleFoes: [] };
    const confusionRedirect = vi.fn(() => null);
    const talkInstead = vi.fn(() => false);

    const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
        destroy$: new Subject<void>(),
        input$: new Subject<{ dx: number; dy: number; timestamp: number }>(),
        update$: new Subject<{ time: number; delta: number }>(),
        keyTaps: new KeyTapLatch(),
        logger: { debug: vi.fn() },
        scene: { events: { on: vi.fn(), off: vi.fn() }, time: { now: 0 } },
        sprite,
        shadow,
        animationDriver: driver,
        cursors,
        spaceKey,
        dataManager: { getTileAt: () => ({ type: 2 }) },
        currentGridPosition: { ...at },
        currentDirection: 'down',
        isMoving: false,
        isAttacking: false,
        rotationLocked: false,
        turnLocked: false,
        sprintHeld: () => sprint,
        restRoutes: () => routes,
        confusionRedirect,
        talkInstead,
        restWatch: () => now,
        onRestStopped: (reason: string) => stopped.push(reason),
        onTurnActionDecided: (action: EntityAction) => decided.push(action),
        onTurnActionComplete: (action: EntityAction) => completed.push(action),
    }) as unknown as DungeonPlayer;
    const priv = player as unknown as {
        setupRxJS(): void;
        update$: Subject<{ time: number; delta: number }>;
        destroy$: Subject<void>;
        keyTaps: KeyTapLatch;
    };
    priv.setupRxJS();

    let time = 0;
    const frame = (delta = 16) => {
        time += delta;
        priv.update$.next({ time, delta });
    };
    const keyboard = {
        /** Space goes down (Phaser's keydown: `isDown`, `_justDown`, and the latch's edge). */
        pressSpace: () => {
            spaceKey.isDown = true;
            spaceKey._justDown = true;
            priv.keyTaps.tapped(spaceKey as never);
        },
        releaseSpace: () => {
            spaceKey.isDown = false;
            spaceKey._justDown = false;
        },
    };
    return {
        player,
        driver,
        decided,
        completed,
        stopped,
        confusionRedirect,
        talkInstead,
        frame,
        keyboard,
        setSprint: (held: boolean) => (sprint = held),
        setRoutes: (over: Partial<RestRoutes>) => (routes = { ...routes, ...over }),
        setWatch: (over: Partial<RestWatch>) => (now = { ...now, ...over }),
        teardown: () => priv.destroy$.next(),
    };
}

const WAIT: EntityAction = { type: 'wait' };

// The shared Phaser stand-in has no `JustDown`; this file lends it one.
const keyboardNs = Phaser.Input.Keyboard as unknown as Record<string, unknown>;
beforeEach(() => {
    keyboardNs['JustDown'] = justDown;
});
afterEach(() => {
    Reflect.deleteProperty(keyboardNs, 'JustDown');
    Reflect.deleteProperty(navigator, 'getGamepads');
});

describe('DungeonPlayer Wait (Sprint + attack)', () => {
    it('Shift+Space: one press is one wait, and no swing at all', () => {
        const view = makePlayer();
        view.setSprint(true);
        view.keyboard.pressSpace();
        view.frame();
        expect(view.decided).toEqual([WAIT]);
        // Completed with it: there is no animation for the engine to await.
        expect(view.completed).toEqual([WAIT]);
        expect(view.driver.playAttack).not.toHaveBeenCalled();
        expect(view.confusionRedirect).not.toHaveBeenCalled();
        expect(view.talkInstead).not.toHaveBeenCalled();
        expect((view.player as unknown as { isAttacking: boolean }).isAttacking).toBe(false);

        // Released straight after: nothing more, however many prompts open.
        view.keyboard.releaseSpace();
        view.setSprint(false);
        for (let i = 0; i < 40; i++) view.frame();
        expect(view.decided).toEqual([WAIT]);
        expect(view.stopped).toEqual([]);
        view.teardown();
    });

    it('pad Ⓑ+Ⓐ is the same wait, and Ⓐ alone still swings', () => {
        const view = makePlayer();
        connectPad([LibGamepadButton.B, LibGamepadButton.A]);
        view.setSprint(true);
        view.frame();
        expect(view.decided).toEqual([WAIT]);
        expect(view.driver.playAttack).not.toHaveBeenCalled();

        connectPad([]);
        view.setSprint(false);
        view.frame();
        connectPad([LibGamepadButton.A]);
        view.frame();
        expect(view.decided).toEqual([WAIT, { type: 'attack', direction: 'down', confused: false }]);
        expect(view.driver.playAttack).toHaveBeenCalledOnce();
        view.teardown();
    });

    it('a tap held for a few frames is still one wait', () => {
        const view = makePlayer();
        view.setSprint(true);
        view.keyboard.pressSpace();
        // Held a little under the repeat delay, the prompt open every frame.
        const frames = Math.floor(BALANCE.restHoldRepeatDelayMs / 16) - 1;
        for (let i = 0; i < frames; i++) view.frame();
        view.keyboard.releaseSpace();
        view.frame();
        expect(view.decided).toEqual([WAIT]);
        view.teardown();
    });

    it('held, it rests turn after turn until HP is full, and says so once', () => {
        const view = makePlayer();
        view.setSprint(true);
        view.keyboard.pressSpace();
        view.frame();
        view.frame(BALANCE.restHoldRepeatDelayMs);
        view.frame();
        view.frame();
        expect(view.decided).toEqual([WAIT, WAIT, WAIT, WAIT]);

        view.setWatch({ hp: 20 });
        view.frame();
        view.frame();
        expect(view.decided).toHaveLength(4);
        expect(view.stopped).toEqual(['full']);
        view.teardown();
    });

    it.each([
        ['foe', { visibleFoes: ['e1'] }],
        ['hurt', { hits: 1 }],
        ['status', { statuses: ['poison'] }],
    ] as const)('a held rest stops on %s', (reason, change) => {
        const view = makePlayer();
        view.setSprint(true);
        view.keyboard.pressSpace();
        view.frame();
        view.frame(BALANCE.restHoldRepeatDelayMs);
        expect(view.decided).toEqual([WAIT, WAIT]);
        view.setWatch(change);
        view.frame();
        view.frame();
        expect(view.decided).toEqual([WAIT, WAIT]);
        expect(view.stopped).toEqual([reason]);
        view.teardown();
    });

    it('letting go of either key ends the rest quietly', () => {
        for (const release of ['sprint', 'attack'] as const) {
            const view = makePlayer();
            view.setSprint(true);
            view.keyboard.pressSpace();
            view.frame();
            view.frame(BALANCE.restHoldRepeatDelayMs);
            if (release === 'sprint') view.setSprint(false);
            else view.keyboard.releaseSpace();
            view.frame();
            // Sprint pressed again with Space still down is no new press.
            view.setSprint(true);
            view.frame();
            expect(view.decided).toEqual([WAIT, WAIT]);
            expect(view.stopped).toEqual([]);
            view.teardown();
        }
    });

    it('never waits ahead of the turn gate: a locked prompt holds it, an opened one takes it', () => {
        const view = makePlayer();
        view.player.turnLocked = true;
        view.setSprint(true);
        view.keyboard.pressSpace();
        for (let i = 0; i < 30; i++) view.frame();
        expect(view.decided).toEqual([]);
        expect(view.driver.playAttack).not.toHaveBeenCalled();
        view.player.turnLocked = false;
        view.frame();
        expect(view.decided).toEqual([WAIT]);
        view.teardown();
    });

    it('under a menu the chord does nothing', () => {
        const view = makePlayer();
        view.player.isUiCaptured = () => true;
        view.setSprint(true);
        view.keyboard.pressSpace();
        view.frame();
        expect(view.decided).toEqual([]);
        view.teardown();
    });

    describe('on a key or a button of its own (owner 2026-12-30)', () => {
        it('one press waits, holding rests, and the chord it replaced swings', () => {
            const view = makePlayer();
            view.setRoutes({ keyChord: false });
            view.frame();
            view.setRoutes({ held: true, keyPresses: 1 });
            view.frame();
            view.frame();
            expect(view.decided).toEqual([WAIT]);
            view.frame(BALANCE.restHoldRepeatDelayMs);
            expect(view.decided).toEqual([WAIT, WAIT]);
            view.setRoutes({ held: false });
            view.frame(BALANCE.restHoldRepeatDelayMs);
            expect(view.decided).toEqual([WAIT, WAIT]);
            expect(view.driver.playAttack).not.toHaveBeenCalled();

            view.setSprint(true);
            view.keyboard.pressSpace();
            view.frame();
            expect(view.decided.at(-1)).toEqual({ type: 'attack', direction: 'down', confused: false });
            view.teardown();
        });

        it('a key pressed and let go between two frames is still one wait', () => {
            const view = makePlayer();
            view.setRoutes({ keyChord: false });
            view.frame();
            view.setRoutes({ keyPresses: 1 });
            view.frame();
            view.frame(BALANCE.restHoldRepeatDelayMs);
            expect(view.decided).toEqual([WAIT]);
            view.teardown();
        });

        it('a press under a menu is spent there, held through its close or not', () => {
            const view = makePlayer();
            view.player.isUiCaptured = () => true;
            view.frame();
            view.setRoutes({ held: true, keyPresses: 1 });
            view.frame();
            view.player.isUiCaptured = () => false;
            view.frame();
            view.frame(BALANCE.restHoldRepeatDelayMs);
            expect(view.decided).toEqual([]);
            view.teardown();
        });

        it('a pad keeps the chord when only the keyboard was changed', () => {
            const view = makePlayer();
            view.setRoutes({ keyChord: false });
            view.setSprint(true);
            connectPad([LibGamepadButton.B, LibGamepadButton.A]);
            view.frame();
            expect(view.decided).toEqual([WAIT]);
            view.teardown();
        });
    });
});

describe('DungeonPlayer.attackToward: a left press while the right button aims (owner 2026-12-30)', () => {
    const swing = (direction: string): EntityAction => ({ type: 'attack', direction, confused: false }) as EntityAction;
    const aiming = () => {
        const view = makePlayer();
        view.player.isFacePointerHeld = () => true;
        Object.assign(view.player, { drawRotationGrid: vi.fn(), drawRotationHighlight: vi.fn(), clearRotationOverlay: vi.fn() });
        view.frame();
        expect(view.player.isRotationLocked).toBe(true);
        return view;
    };

    it('turns and swings once through the face lock, and Sprint does not make it a rest', () => {
        const view = aiming();
        view.setSprint(true);
        view.player.attackToward('left');
        view.frame();
        expect(view.decided).toEqual([swing('left')]);
        expect(view.driver.playAttack).toHaveBeenCalledExactlyOnceWith('left');
        // The swing over and the prompt open again: a held button is no new press.
        Object.assign(view.player, { isAttacking: false });
        for (let i = 0; i < 40; i++) view.frame();
        expect(view.decided).toHaveLength(1);
        view.teardown();
    });

    it('with no direction swings the way the leader faces', () => {
        const view = aiming();
        view.player.attackToward(null);
        view.frame();
        expect(view.decided).toEqual([swing('down')]);
        view.teardown();
    });

    it('out of turn, or under a dialog, the press is dropped and not kept for later', () => {
        for (const block of ['turn', 'dialog'] as const) {
            const view = aiming();
            if (block === 'turn') view.player.turnLocked = true;
            else view.player.isUiCaptured = () => true;
            view.player.attackToward('left');
            view.frame();
            view.player.turnLocked = false;
            view.player.isUiCaptured = () => false;
            view.frame();
            expect(view.decided, block).toEqual([]);
            view.teardown();
        }
    });

    it('a charge neither turns nor swings, and says why', () => {
        const view = aiming();
        const refused = vi.fn();
        view.player.aimHeldBy = () => 'charge';
        view.player.onTurnRefused = refused;
        view.player.attackToward('left');
        view.frame();
        expect(refused).toHaveBeenCalledOnce();
        expect(view.decided).toEqual([]);
        expect((view.player as unknown as { currentDirection: string }).currentDirection).toBe('down');
        view.teardown();
    });

    it('facing somebody to talk to, it talks as Space does', () => {
        const view = aiming();
        view.talkInstead.mockReturnValue(true);
        view.player.attackToward('left');
        view.frame();
        expect(view.talkInstead).toHaveBeenCalledExactlyOnceWith('left', 'mouse');
        expect(view.decided).toEqual([]);
        view.teardown();
    });
});
