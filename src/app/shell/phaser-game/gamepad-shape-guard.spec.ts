import { createRequire } from 'node:module';
import { join } from 'node:path';
import type Phaser from 'phaser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardGamepadShape } from './gamepad-shape-guard';

/**
 * A pad that changes its button count (Sentry PMD-ONLINE-CR), over Phaser's
 * own gamepad plugin from the installed package; only the browser's pad list
 * is a stand-in.
 */
const require = createRequire(join(process.cwd(), 'package.json'));
const vendor = (path: string): unknown => require(join(process.cwd(), 'node_modules/phaser/src', path));
// `update` and `refreshPads` are private to Phaser, so its types leave them out.
const PhaserGamepad = vendor('input/gamepad/Gamepad.js') as { prototype: { update(pad: unknown): void } };
const GamepadPlugin = vendor('input/gamepad/GamepadPlugin.js') as new (
    input: unknown,
) => Phaser.Input.Gamepad.GamepadPlugin & { refreshPads(): void };
const EventEmitter = vendor('events/EventEmitter.js') as typeof Phaser.Events.EventEmitter;

const DPAD_UP = 12;

/** One plugin over a browser that reports one pad, always the same id and index. */
function setup(buttons: number[], axes: number[]) {
    const live = { id: 'pad', index: 0, connected: true, timestamp: performance.now() + 1_000, buttons: [{ value: 0 }], axes };
    const set = (nextButtons: number[], nextAxes = live.axes) => {
        live.buttons = nextButtons.map(value => ({ value }));
        live.axes = nextAxes;
    };
    set(buttons);
    vi.stubGlobal('navigator', { getGamepads: () => [live] });
    const plugin = new GamepadPlugin({
        scene: { sys: { settings: {} } },
        pluginEvents: new EventEmitter(),
    });
    const heard: string[] = [];
    plugin.on('down', (_pad: unknown, button: Phaser.Input.Gamepad.Button) => heard.push(`down ${button.index}`));
    plugin.on('up', (_pad: unknown, button: Phaser.Input.Gamepad.Button) => heard.push(`up ${button.index}`));
    /** One frame of the plugin, which is where the reported throw came from. */
    const frame = () => plugin.refreshPads();
    frame();
    const pad = plugin.getPad(0);
    return { live, set, plugin, pad, frame, heard };
}

const none = (count: number) => new Array<number>(count).fill(0);
const holding = (count: number, ...held: number[]) => none(count).map((_, i) => (held.includes(i) ? 1 : 0));

describe('guardGamepadShape', () => {
    let release: () => void;

    beforeEach(() => {
        release = guardGamepadShape(PhaserGamepad);
    });

    afterEach(() => {
        release();
        vi.unstubAllGlobals();
    });

    it('is the fault: without it a pad with fewer buttons throws, and a missing axis reads as undefined', () => {
        release();
        const s = setup(none(17), [0, 0, 0, 0]);
        s.set(none(17), [0.5]);
        s.frame();
        expect(s.pad.getAxisValue(1)).toBeUndefined();
        s.set(none(4));
        expect(() => s.frame()).toThrow(/reading 'value'/);
    });

    it('fewer buttons: no throw, the held one that went is let go of, the others still read', () => {
        const s = setup(none(17), [0, 0, 0, 0]);
        s.set(holding(17, 0, DPAD_UP));
        s.frame();
        expect(s.pad.up).toBe(true);

        s.set(holding(4, 0));
        s.frame();
        s.frame();
        expect(s.pad.up).toBe(false);
        expect(s.pad.isButtonDown(DPAD_UP)).toBe(false);
        expect(s.pad.getButtonValue(DPAD_UP)).toBe(0);
        expect(s.pad.isButtonDown(0)).toBe(true);
        expect(s.heard).toEqual(['down 0', 'down 12', 'up 12']);

        s.set(holding(4, 1));
        s.frame();
        expect(s.pad.A).toBe(false);
        expect(s.pad.B).toBe(true);
    });

    it('no buttons at all lets go of every one', () => {
        const s = setup(none(17), [0, 0]);
        s.set(holding(17, 0, 5, 16));
        s.frame();
        s.set([], []);
        s.frame();
        expect(s.pad.buttons.some(button => button.pressed)).toBe(false);
    });

    it('lets go of a button held since the pad was first seen, even when its timestamp never moved', () => {
        const s = setup(holding(17, DPAD_UP), [0, 0]);
        s.live.timestamp = 0;
        expect(s.pad.up).toBe(true);
        s.set(none(4));
        s.frame();
        expect(s.pad.up).toBe(false);
        expect(s.heard).toEqual(['up 12']);
    });

    it('buttons that come back work again', () => {
        const s = setup(none(17), [0, 0]);
        s.set(none(4));
        s.frame();
        s.set(holding(17, DPAD_UP));
        s.frame();
        expect(s.pad.up).toBe(true);
        expect(s.pad.getButtonTotal()).toBe(17);
        expect(s.heard).toEqual(['down 12']);
    });

    it('more buttons: they read, by index and by name, and the pad stays the same object', () => {
        const s = setup(none(4), [0, 0]);
        s.set(holding(4, 0));
        s.frame();
        s.set(holding(17, 0));
        s.frame();
        s.set(holding(17, 0, DPAD_UP));
        const onPad = vi.fn();
        s.pad.on('down', onPad);
        s.frame();
        expect(s.pad.getButtonTotal()).toBe(17);
        expect(s.pad.isButtonDown(DPAD_UP)).toBe(true);
        expect(s.pad.up).toBe(true);
        expect(s.pad.A).toBe(true);
        expect(s.heard).toEqual(['down 0', 'down 12']);
        expect(onPad).toHaveBeenCalledExactlyOnceWith(DPAD_UP, 1, s.pad.buttons[DPAD_UP]);
        expect(s.pad.buttons.every(button => button.pad === s.pad)).toBe(true);
        expect(s.plugin.pad1).toBe(s.pad);

        s.set(none(17));
        s.frame();
        expect(s.pad.up).toBe(false);
        expect(s.pad.A).toBe(false);
    });

    it('a button already held when it appears is down with no press, like a new pad’s', () => {
        const s = setup(none(4), [0, 0]);
        s.set(holding(17, DPAD_UP));
        s.frame();
        expect(s.pad.up).toBe(true);
        expect(s.heard).toEqual([]);
        s.set(none(17));
        s.frame();
        expect(s.heard).toEqual(['up 12']);
    });

    it('fewer axes: the stick that went is centered, the other still reads', () => {
        const s = setup(none(17), [0, 0, 0, 0]);
        s.set(holding(17, 0), [0.5, -0.5, 1, 1]);
        s.frame();
        expect(s.pad.rightStick).toMatchObject({ x: 1, y: 1 });

        s.set(holding(17, 0), [0.75, -0.5]);
        s.frame();
        expect(s.pad.rightStick).toMatchObject({ x: 0, y: 0 });
        expect(s.pad.leftStick).toMatchObject({ x: 0.75, y: -0.5 });
        expect(s.pad.getAxisValue(3)).toBe(0);
        expect(s.pad.A).toBe(true);
    });

    it('more axes: the new stick reads', () => {
        const s = setup(none(17), []);
        s.set(none(17), [0, 1, -1, 0]);
        s.frame();
        expect(s.pad.leftStick).toMatchObject({ x: 0, y: 1 });
        expect(s.pad.rightStick).toMatchObject({ x: -1, y: 0 });
        expect(s.pad.getAxisTotal()).toBe(4);
    });

    it('an ordinary pad goes through Phaser’s own update with the live pad itself', () => {
        release();
        const own = vi.spyOn(PhaserGamepad.prototype, 'update');
        release = guardGamepadShape(PhaserGamepad);
        const s = setup(none(17), [0, 0, 0, 0]);
        s.set(holding(17, 3), [1, 0, 0, 0]);
        s.frame();
        expect(own).toHaveBeenCalledExactlyOnceWith(s.live);
        expect(s.pad.Y).toBe(true);
        expect(s.pad.leftStick.x).toBe(1);
        expect(s.heard).toEqual(['down 3']);
        release();
        own.mockRestore();
    });

    it('the undo puts Phaser’s method back, and a missing class is left alone', () => {
        const guarded = PhaserGamepad.prototype.update;
        release();
        expect(PhaserGamepad.prototype.update).not.toBe(guarded);
        expect(() => guardGamepadShape(undefined)()).not.toThrow();
    });
});
