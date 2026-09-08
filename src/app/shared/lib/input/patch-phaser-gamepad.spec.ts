import { vi } from 'vitest';

// The patch only needs the GamepadPlugin prototype and the UPDATE event key —
// mock the phaser entry so the spec doesn't boot the real engine.
vi.mock('phaser', () => {
    const phaser = {
        Input: {
            Events: { UPDATE: 'update' },
            Gamepad: { GamepadPlugin: class {} },
        },
    };
    return { default: phaser, ...phaser };
});

import { beforeAll, describe, expect, it } from 'vitest';
import Phaser from 'phaser';
import { patchPhaserGamepadPlugin } from './patch-phaser-gamepad';

interface FakePad {
    removeAllListeners: ReturnType<typeof vi.fn>;
    pad: { connected: boolean };
}

function fakePad(): FakePad {
    return { removeAllListeners: vi.fn(), pad: { connected: true } };
}

/** A GamepadPlugin instance shaped like the internals stopListeners touches. */
function pluginContext(gamepads: (FakePad | undefined)[]) {
    return {
        target: { removeEventListener: vi.fn() },
        onGamepadHandler: () => {},
        sceneInputPlugin: { pluginEvents: { off: vi.fn() } },
        update: () => {},
        gamepads,
    };
}

interface PatchedProto {
    stopListeners(this: ReturnType<typeof pluginContext>): void;
    disconnectAll(this: ReturnType<typeof pluginContext>): void;
}

describe('patchPhaserGamepadPlugin', () => {
    let proto: PatchedProto;

    beforeAll(() => {
        patchPhaserGamepadPlugin();
        proto = Phaser.Input.Gamepad.GamepadPlugin.prototype as unknown as PatchedProto;
    });

    describe('stopListeners', () => {
        it('does not throw on a genuinely sparse gamepads array and still cleans the present pad', () => {
            const pad = fakePad();
            const gamepads: (FakePad | undefined)[] = [];
            gamepads[1] = pad; // hole at index 0, length === 2

            const ctx = pluginContext(gamepads);
            expect(() => proto.stopListeners.call(ctx)).not.toThrow();
            expect(pad.removeAllListeners).toHaveBeenCalledTimes(1);
        });

        it('handles an explicit [undefined, pad] array', () => {
            const pad = fakePad();
            const ctx = pluginContext([undefined, pad]);

            expect(() => proto.stopListeners.call(ctx)).not.toThrow();
            expect(pad.removeAllListeners).toHaveBeenCalledTimes(1);
        });

        it('keeps the vendor cleanup of DOM and plugin listeners', () => {
            const ctx = pluginContext([]);
            proto.stopListeners.call(ctx);

            expect(ctx.target.removeEventListener).toHaveBeenCalledWith(
                'gamepadconnected',
                ctx.onGamepadHandler,
            );
            expect(ctx.target.removeEventListener).toHaveBeenCalledWith(
                'gamepaddisconnected',
                ctx.onGamepadHandler,
            );
            expect(ctx.sceneInputPlugin.pluginEvents.off).toHaveBeenCalledWith(
                'update',
                ctx.update,
            );
        });
    });

    describe('disconnectAll', () => {
        it('does not throw on a sparse array and still disconnects the present pad', () => {
            const pad = fakePad();
            const gamepads: (FakePad | undefined)[] = [];
            gamepads[2] = pad;

            const ctx = pluginContext(gamepads);
            expect(() => proto.disconnectAll.call(ctx)).not.toThrow();
            expect(pad.pad.connected).toBe(false);
        });
    });

    it('is idempotent — a second call does not reinstall the methods', () => {
        const stopBefore = proto.stopListeners;
        const disconnectBefore = proto.disconnectAll;
        patchPhaserGamepadPlugin();
        expect(proto.stopListeners).toBe(stopBefore);
        expect(proto.disconnectAll).toBe(disconnectBefore);
    });
});
