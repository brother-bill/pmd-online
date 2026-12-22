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
