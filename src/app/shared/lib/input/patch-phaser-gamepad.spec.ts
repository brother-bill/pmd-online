// The subject patches `Phaser.Input.Gamepad.GamepadPlugin`; the real bundle
// can't boot under jsdom. The gamepad surface comes from the SHARED stub
// (`phaser.setup.ts` installs it for the whole worker) rather than a mock
// declared here: the subject is in a chunk every spec file shares, so it
// binds the phaser that was live when the first of them loaded it, and a
// per-file mock only reaches it when this file happens to be that first one.
import { beforeAll, describe, expect, it, vi } from 'vitest';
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

    /**
     * …and idempotent PER PROTOTYPE, which is the whole of why this file is
     * green no matter which spec files share its worker.
     *
     * The prototype above is not the only one a run can hold: a spec file
     * that installs its own file-scoped phaser stub brings another, and so
     * does a second `Phaser.Game`. They all reach the subject through one
     * module — it is bundled into a chunk every spec file in the worker
     * shares (`isolate: false`) — so a process-wide `installed` flag, which
     * is what this used to be, answered for the FIRST prototype and told
     * every later caller the work was done. Those prototypes kept the vendor
     * bodies, and the sparse-array crash this file exists for came back, in
     * whichever file happened to run second.
     */
    it('patches a second, independent prototype the way another spec file would', () => {
        const gamepad = Phaser.Input.Gamepad as unknown as { GamepadPlugin: unknown };
        const mine = gamepad.GamepadPlugin;
        class OtherFilesGamepadPlugin {}
        gamepad.GamepadPlugin = OtherFilesGamepadPlugin;

        try {
            patchPhaserGamepadPlugin();
        } finally {
            gamepad.GamepadPlugin = mine;
        }

        const other = OtherFilesGamepadPlugin.prototype as unknown as PatchedProto;
        const pad = fakePad();
        const ctx = pluginContext([undefined, pad]);
        expect(() => other.stopListeners.call(ctx)).not.toThrow();
        expect(pad.removeAllListeners).toHaveBeenCalledTimes(1);
    });
});
