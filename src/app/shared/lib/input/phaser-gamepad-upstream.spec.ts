// A guard on Phaser's OWN `GamepadPlugin` prototype, not on a patch of ours.
//
// The bug report ("losing a raid, then re-entering, crashes"): Phaser 3.90's
// `GamepadPlugin.stopListeners()` and `disconnectAll()` dereferenced every
// slot of `this.gamepads`, which `refreshPads()` fills at the BROWSER's
// `Gamepad.index` — so after a reconnect, an idle-timed-out pad or a device
// exposing both XInput and DirectInput the array was sparse
// (`[<empty>, Gamepad]`) and every scene transition threw
// `undefined.removeAllListeners()`. We carried `patchPhaserGamepadPlugin`, a
// prototype patch with the holes skipped, until Phaser 4.0 shipped the same
// null guards (doc 47 §2.2, P4-5) and the patch was retired.
//
// This file is what stops a future Phaser bump from quietly taking them out
// again. Every other spec runs on the shared phaser mock (`phaser.setup.ts`),
// and the real bundle cannot boot under jsdom — so it loads the vendor
// SOURCE module by absolute path (the package's `exports` map does not
// expose `src/`, and a path bypasses it) and calls the real prototype.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

interface FakePad {
    removeAllListeners: ReturnType<typeof vi.fn>;
    pad: { connected: boolean };
}

function fakePad(): FakePad {
    return { removeAllListeners: vi.fn(), pad: { connected: true } };
}

/** A GamepadPlugin instance shaped like the internals the two methods touch. */
function pluginContext(gamepads: (FakePad | undefined)[]) {
    return {
        target: { removeEventListener: vi.fn() },
        onGamepadHandler: () => {},
        sceneInputPlugin: { pluginEvents: { off: vi.fn() } },
        update: () => {},
        gamepads,
    };
}

interface VendorProto {
    stopListeners(this: ReturnType<typeof pluginContext>): void;
    disconnectAll(this: ReturnType<typeof pluginContext>): void;
}

function vendorPrototype(): VendorProto {
    const require = createRequire(join(process.cwd(), 'package.json'));
    const plugin = require(join(process.cwd(), 'node_modules/phaser/src/input/gamepad/GamepadPlugin.js')) as {
        prototype: VendorProto;
    };
    return plugin.prototype;
}

describe("Phaser's GamepadPlugin (upstream since 4.0; was patchPhaserGamepadPlugin)", () => {
    const proto = vendorPrototype();

    it('stopListeners does not throw on a sparse gamepads array and still cleans the present pad', () => {
        const pad = fakePad();
        const gamepads: (FakePad | undefined)[] = [];
        gamepads[1] = pad; // hole at index 0, length === 2
        const ctx = pluginContext(gamepads);
        expect(() => proto.stopListeners.call(ctx)).not.toThrow();
        expect(pad.removeAllListeners).toHaveBeenCalledTimes(1);
        expect(ctx.target.removeEventListener).toHaveBeenCalledWith('gamepadconnected', ctx.onGamepadHandler);
        expect(ctx.target.removeEventListener).toHaveBeenCalledWith('gamepaddisconnected', ctx.onGamepadHandler);
        expect(ctx.sceneInputPlugin.pluginEvents.off).toHaveBeenCalledWith('update', ctx.update);
    });

    it('disconnectAll does not throw on a sparse array and still disconnects the present pad', () => {
        const pad = fakePad();
        const gamepads: (FakePad | undefined)[] = [];
        gamepads[2] = pad;
        const ctx = pluginContext(gamepads);
        expect(() => proto.disconnectAll.call(ctx)).not.toThrow();
        expect(pad.pad.connected).toBe(false);
    });
});
