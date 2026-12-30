import { afterEach, describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { DungeonPlayer } from './dungeon-player';
import { FACE_IN_PLACE_BUTTON, FACE_IN_PLACE_KEYS, tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { KeyTapLatch } from '../../../../shared/lib/input/key-tap-latch';
import { setVirtualButton, setVirtualPadEnabled, setVirtualStick } from '../../../../shared/lib/input/virtual-pad';
import type { EntityAction } from '../turn-system/entity-types';
import type { Direction8 } from '../../../../shared/types/grid';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The face-in-place hold (pad Ⓨ, the touch deck's Y, Z / C / R) lets go
 * when the hold does, whatever happened while it was down.
 *
 * In-game report (2026.12.19, phone landscape 794x305, Mt. Blaze 1F):
 * "Holding Y let me stuck, I can't move anymore". The lock was an EDGE
 * machine: Ⓨ's down edge set it and only its up edge, read on a frame
 * with no menu up, cleared it. A release made while anything owned input
 * (the move wheel opened with L under the other thumb, a floor card, a
 * message, a dialog) was banked as "up" by the menu branch and never
 * cleared the lock, so with the menu gone the leader could only turn:
 * no step, no swing, no wait, until Y was pressed and let go again. A pad
 * unplugged mid-hold, and a Z hold across a window blur (Phaser's
 * `resetKeys` sets `isDown` false and emits no `up`), did the same.
 *
 * Built over the prototype like the other `dungeon-player-*` specs: the
 * constructor mounts Phaser sprites. The touch deck is the real virtual
 * pad (`virtual-pad.ts`), which `activeGamepad` hands the walker.
 */
interface FakeKey {
    isDown: boolean;
    handlers: Map<string, ((...args: unknown[]) => void)[]>;
    on(event: string, handler: (...args: unknown[]) => void): void;
    off(event: string, handler: (...args: unknown[]) => void): void;
    emit(event: string, ...args: unknown[]): void;
}

function fakeKey(): FakeKey {
    const handlers = new Map<string, ((...args: unknown[]) => void)[]>();
    return {
        isDown: false,
        handlers,
        on(event, handler) {
            handlers.set(event, [...(handlers.get(event) ?? []), handler]);
        },
        off(event, handler) {
            handlers.set(event, (handlers.get(event) ?? []).filter(h => h !== handler));
        },
        emit(event, ...args) {
            for (const h of handlers.get(event) ?? []) h(...args);
        },
    };
}

function makePlayer() {
    const at = { x: 5, y: 5 };
    const keys = new Map<string, FakeKey>();
    const keyFor = (name: string | number) => {
        const id = String(name).toUpperCase();
        let key = keys.get(id);
        if (!key) keys.set(id, (key = fakeKey()));
        return key;
    };
    const cursors = { left: fakeKey(), right: fakeKey(), up: fakeKey(), down: fakeKey() };
    const graphics = {
        setDepth: vi.fn(),
        clear: vi.fn(),
        fillStyle: vi.fn(),
        fillRect: vi.fn(),
        lineStyle: vi.fn(),
        strokeRect: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        strokePath: vi.fn(),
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
    const decided: EntityAction[] = [];
    let captured = false;
    let toggled = false;
    let pointerHeld = false;
    let foes: { id: string; x: number; y: number }[] = [];

    const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
        destroy$: new Subject<void>(),
        input$: new Subject<{ dx: number; dy: number; timestamp: number }>(),
        update$: new Subject<{ time: number; delta: number }>(),
        keyTaps: new KeyTapLatch(),
        keyBindings: [],
        logger: { debug: vi.fn() },
        scene: {
            events: { on: vi.fn(), off: vi.fn() },
            time: { now: 0 },
            add: { graphics: vi.fn(() => graphics) },
            input: {
                keyboard: {
                    createCursorKeys: () => cursors,
                    addKey: (name: string | number) => keyFor(name),
                },
            },
        },
        sprite,
        shadow,
        animationDriver: driver,
        dataManager: {
            getTileAt: (x: number, y: number) => (x < 0 || y < 0 || x >= 10 || y >= 10 ? null : { type: 2 }),
        },
        currentGridPosition: { ...at },
        currentDirection: 'down',
        isMoving: false,
        isAttacking: false,
        rotationLocked: false,
        turnLocked: false,
        tileOccupiedCheck: () => false,
        isUiCaptured: () => captured,
        isFaceToggled: () => toggled,
        isFacePointerHeld: () => pointerHeld,
        getVisibleEnemies: () => foes,
        targetCycleIndex: 0,
        nearestTargetId: null,
        onTurnActionDecided: (action: EntityAction) => decided.push(action),
        onTurnActionComplete: vi.fn(),
    }) as unknown as DungeonPlayer;
    const priv = player as unknown as {
        setupControls(): void;
        setupRxJS(): void;
        update$: Subject<{ time: number; delta: number }>;
        destroy$: Subject<void>;
    };
    priv.setupControls();
    // Space's swing reads `Keyboard.JustDown`, which the module mock lacks;
    // nothing here swings.
    (player as unknown as { spaceKey?: unknown }).spaceKey = undefined;
    priv.setupRxJS();

    let time = 0;
    const frame = (delta = 1000) => {
        time += delta;
        priv.update$.next({ time, delta });
    };
    return {
        player,
        decided,
        faceKey: keyFor(FACE_IN_PLACE_KEYS[0]),
        frame,
        setCaptured: (on: boolean) => (captured = on),
        setToggled: (on: boolean) => (toggled = on),
        setPointerHeld: (on: boolean) => (pointerHeld = on),
        setFoes: (next: typeof foes) => (foes = next),
        facing: () => (player as unknown as { currentDirection: Direction8 }).currentDirection,
        setMoving: (on: boolean) => ((player as unknown as { isMoving: boolean }).isMoving = on),
        teardown: () => priv.destroy$.next(),
    };
}

/** The touch deck's Y, as its pointerdown / pointerup write it. */
const holdY = (down: boolean) => setVirtualButton(FACE_IN_PLACE_BUTTON, down);

/** A hardware pad holding `pressed`, through `navigator.getGamepads`. */
function connectPad(pressed: number[] | null): void {
    Object.defineProperty(navigator, 'getGamepads', {
        configurable: true,
        value: () =>
            pressed
                ? [
                      {
                          id: 'pad',
                          index: 0,
                          connected: true,
                          mapping: 'standard',
                          axes: [0, 0, 0, 0],
                          buttons: Array.from({ length: 17 }, (_, i) => ({
                              pressed: pressed.includes(i),
                              touched: false,
                              value: pressed.includes(i) ? 1 : 0,
                          })),
                      },
                  ]
                : [],
    });
}

describe('DungeonPlayer face-in-place hold', () => {
    afterEach(() => {
        setVirtualPadEnabled(false);
        Reflect.deleteProperty(navigator, 'getGamepads');
    });

    it('lets go of the lock when the touch deck Y is released under a menu', () => {
        setVirtualPadEnabled(true);
        const view = makePlayer();
        holdY(true);
        view.frame();
        expect(view.player.isRotationLocked).toBe(true);

        // L opens the move wheel under the other thumb; Y lets go inside it.
        view.setCaptured(true);
        view.frame();
        holdY(false);
        view.frame();
        view.setCaptured(false);
        view.frame();

        expect(view.player.isRotationLocked).toBe(false);
        // …and the stick walks again.
        setVirtualStick(1, 0);
        view.frame();
        expect(view.decided).toEqual([expect.objectContaining({ type: 'move' })]);
        view.teardown();
    });

    it('lets go of the lock when a hardware pad Ⓨ is released under a menu', () => {
        const view = makePlayer();
        connectPad([LibGamepadButton.Y]);
        view.frame();
        expect(view.player.isRotationLocked).toBe(true);
        view.setCaptured(true);
        connectPad([]);
        view.frame();
        view.setCaptured(false);
        view.frame();
        expect(view.player.isRotationLocked).toBe(false);
        view.teardown();
    });

    it('lets go of the lock when the pad holding Ⓨ disappears', () => {
        const view = makePlayer();
        connectPad([LibGamepadButton.Y]);
        view.frame();
        expect(view.player.isRotationLocked).toBe(true);
        connectPad(null);
        view.frame();
        expect(view.player.isRotationLocked).toBe(false);
        view.teardown();
    });

    it('lets go of a Z hold that Phaser reset without an up event (a window blur)', () => {
        const view = makePlayer();
        view.faceKey.isDown = true;
        view.faceKey.emit('down', view.faceKey, { repeat: false });
        view.frame();
        expect(view.player.isRotationLocked).toBe(true);

        // KeyboardPlugin.resetKeys on BLUR / PAUSE / SLEEP: Key.reset(), no 'up'.
        view.faceKey.isDown = false;
        view.frame();
        expect(view.player.isRotationLocked).toBe(false);
        view.teardown();
    });

    it('keeps the lock while Y is still held after the menu closes', () => {
        setVirtualPadEnabled(true);
        const view = makePlayer();
        holdY(true);
        view.frame();
        view.setCaptured(true);
        view.frame();
        view.setCaptured(false);
        view.frame();
        expect(view.player.isRotationLocked).toBe(true);
        holdY(false);
        view.frame();
        expect(view.player.isRotationLocked).toBe(false);
        view.teardown();
    });

    it('does not start a lock from a Y pressed inside a menu', () => {
        setVirtualPadEnabled(true);
        const view = makePlayer();
        view.setCaptured(true);
        holdY(true);
        view.frame();
        view.setCaptured(false);
        view.frame();
        expect(view.player.isRotationLocked).toBe(false);
        view.teardown();
    });

    it('keeps the HUD face toggle on when a held Y is let go', () => {
        setVirtualPadEnabled(true);
        const view = makePlayer();
        view.setToggled(true);
        view.frame();
        holdY(true);
        view.frame();
        holdY(false);
        view.frame();
        expect(view.player.isRotationLocked).toBe(true);
        view.setToggled(false);
        view.frame();
        expect(view.player.isRotationLocked).toBe(false);
        view.teardown();
    });
});

/**
 * Which foe Face turns to (Discord feedback 2026-12-24: "properly face enemy
 * Pokémon (sometimes it does not work)"). The leader stands on (5, 5).
 */
describe('DungeonPlayer face-in-place target', () => {
    const near = { id: 'near', x: 7, y: 5 };
    const far = { id: 'far', x: 5, y: 1 };

    /** One press of Z, let go again. */
    const pressZ = (view: ReturnType<typeof makePlayer>) => {
        view.faceKey.isDown = true;
        view.faceKey.emit('down', view.faceKey, { repeat: false });
        view.frame();
        view.faceKey.isDown = false;
        view.faceKey.emit('up', view.faceKey);
        view.frame();
    };

    it('turns to the nearest foe when the HUD toggle turns on, every time, and only then', () => {
        const view = makePlayer();
        view.setFoes([far, near]);
        view.frame();
        expect(view.facing()).toBe('down');

        view.setToggled(true);
        view.frame();
        expect(view.facing()).toBe('right');
        expect(view.player.isRotationLocked).toBe(true);

        // Left on, it is the player's to aim.
        view.player.faceToward('left');
        view.frame();
        expect(view.facing()).toBe('left');

        view.setToggled(false);
        view.frame();
        view.setToggled(true);
        view.frame();
        expect(view.facing()).toBe('right');
        view.teardown();
    });

    it('turns once the step lands when the toggle turns on mid-step', () => {
        const view = makePlayer();
        view.setFoes([near]);
        view.frame();
        view.setMoving(true);
        const walker = view.player as unknown as { updateMovement: () => void };
        walker.updateMovement = () => undefined;
        view.setToggled(true);
        view.frame();
        expect(view.facing()).toBe('down');
        view.setMoving(false);
        view.frame();
        expect(view.facing()).toBe('right');
        view.teardown();
    });

    it('does not turn a leader built with the toggle already on, wired late or not', () => {
        const view = makePlayer();
        view.setFoes([near]);
        const read = view.player.isFaceToggled;
        view.player.isFaceToggled = undefined;
        view.frame();
        view.player.isFaceToggled = read;
        view.setToggled(true);
        view.frame();
        expect(view.player.isRotationLocked).toBe(true);
        expect(view.facing()).toBe('down');
        view.teardown();
    });

    it('locks but never turns to a foe for the right mouse button', () => {
        const view = makePlayer();
        view.setFoes([near]);
        view.frame();
        view.setPointerHeld(true);
        view.frame();
        expect(view.player.isRotationLocked).toBe(true);
        expect(view.facing()).toBe('down');
        view.setPointerHeld(false);
        view.frame();
        expect(view.player.isRotationLocked).toBe(false);
        view.teardown();
    });

    it('cycles outward on each press, a foe that only moved included', () => {
        const view = makePlayer();
        view.setFoes([far, near]);
        pressZ(view);
        expect(view.facing()).toBe('right');
        // The same foe is still the nearest, a step closer.
        view.setFoes([far, { ...near, x: 6 }]);
        pressZ(view);
        expect(view.facing()).toBe('up');
        pressZ(view);
        expect(view.facing()).toBe('right');
        view.teardown();
    });

    it('starts over when another foe becomes the nearest while the leader stands still', () => {
        const view = makePlayer();
        view.setFoes([far, near]);
        pressZ(view);
        expect(view.facing()).toBe('right');
        view.setFoes([far, near, { id: 'new', x: 4, y: 5 }]);
        pressZ(view);
        expect(view.facing()).toBe('left');
        view.teardown();
    });

    it('counts a diagonal as one step: a foe at the corner comes before one two tiles off', () => {
        const view = makePlayer();
        view.setFoes([{ id: 'line', x: 5, y: 3 }, { id: 'corner', x: 6, y: 6 }]);
        pressZ(view);
        expect(view.facing()).toBe('down-right');
        view.teardown();
    });
});

/**
 * A two-turn move holds the aim it was charged with (owner 2026-12-30, doc 83
 * §3.8): no control turns the leader until the release, and each refused try
 * is handed to the adapter, which answers it in the log. The leader charges
 * facing down.
 */
describe('DungeonPlayer with its aim held', () => {
    afterEach(() => setVirtualPadEnabled(false));

    function held(by: 'charge' | 'strike') {
        const view = makePlayer();
        let holds: 'charge' | 'strike' | null = by;
        const refused = vi.fn();
        view.player.aimHeldBy = () => holds;
        view.player.onTurnRefused = refused;
        view.player.turnLocked = true;
        return { ...view, refused, release: () => (holds = null) };
    }
    const right = { id: 'near', x: 7, y: 5 };

    it.each([
        ['Face held and a direction', (view: ReturnType<typeof held>) => {
            holdY(true);
            setVirtualStick(1, 0);
            view.frame();
            holdY(false);
        }],
        ['Face pressed at a foe', (view: ReturnType<typeof held>) => {
            view.setFoes([right]);
            view.faceKey.emit('down', view.faceKey, { repeat: false });
        }],
        ['the HUD face toggle', (view: ReturnType<typeof held>) => {
            view.setFoes([right]);
            view.frame();
            view.setToggled(true);
            view.frame();
        }],
        ['the pointer', (view: ReturnType<typeof held>) => view.player.faceToward('right')],
        ['a walk, its turn locked', (view: ReturnType<typeof held>) => {
            setVirtualStick(1, 0);
            view.frame();
        }],
        ['a walk at an open prompt', (view: ReturnType<typeof held>) => {
            view.player.turnLocked = false;
            setVirtualStick(1, 0);
            view.frame();
        }],
        ['a click walk\'s step', (view: ReturnType<typeof held>) => {
            view.player.turnLocked = false;
            view.player.autoStep = () => ({ dx: 1, dy: 0 });
            view.frame();
        }],
    ])('%s turns nothing mid-charge, and says so', (_control, press) => {
        setVirtualPadEnabled(true);
        const view = held('charge');
        press(view);
        expect(view.facing()).toBe('down');
        expect(view.decided).toEqual([]);
        expect(view.refused).toHaveBeenCalled();
        view.teardown();
    });

    it('a teammate\'s swap carries the leader without turning it', () => {
        const view = held('charge');
        const walker = view.player as unknown as { scene: Record<string, unknown>; startWalkAnimation(): void };
        walker.startWalkAnimation = vi.fn();
        walker.scene['tweens'] = { add: vi.fn() };
        walker.scene['time'] = { now: 0, delayedCall: vi.fn() };
        expect(view.player.displaceWalkTo(6, 5)).toBe(true);
        expect(view.player.currentGridPosition).toEqual({ x: 6, y: 5 });
        expect(view.facing()).toBe('down');
        view.teardown();
    });

    it('turns again the moment the charge is released', () => {
        const view = held('charge');
        view.player.faceToward('right');
        view.release();
        view.player.faceToward('right');
        expect(view.facing()).toBe('right');
        view.teardown();
    });

    it('a strike still playing out holds it too, quietly, and Face is honored after it', () => {
        const view = held('strike');
        view.setFoes([right]);
        view.faceKey.emit('down', view.faceKey, { repeat: false });
        view.player.faceToward('up');
        view.frame();
        expect(view.facing()).toBe('down');
        expect(view.refused).not.toHaveBeenCalled();
        view.release();
        view.frame();
        expect(view.facing()).toBe('right');
        view.teardown();
    });
});
