import Phaser from 'phaser';

/**
 * Vendor bug guard (fleet/job-344: "losing a raid, then re-entering, crashes").
 *
 * Phaser 3.90's `GamepadPlugin.stopListeners()` and `disconnectAll()` iterate
 * `this.gamepads` by index and dereference every slot — but `refreshPads()`
 * fills that array at the BROWSER's `Gamepad.index`. After a disconnect/
 * reconnect, an idle-timed-out pad, or a device exposing both an XInput and a
 * DirectInput interface, the browser can enumerate a pad at index 1+ with the
 * lower slots never filled, leaving `gamepads` sparse (`[<empty>, Gamepad]`).
 * The hole then throws `undefined.removeAllListeners()` on EVERY scene
 * transition (SceneManager.stop → Systems.shutdown → InputPlugin.shutdown →
 * GamepadPlugin.stopListeners), until the pad happens to re-enumerate at 0.
 *
 * The replacements below are the vendor bodies with holes skipped. A
 * `pnpm patch` of phaser would also work; the prototype patch is lower-risk
 * (survives installs/upgrades without patch-file drift).
 */

/** The slice of Phaser's wrapped Gamepad object these methods touch. */
interface SceneGamepad {
    removeAllListeners(): void;
    pad: { connected: boolean };
}

/** The slice of GamepadPlugin internals the patched methods touch. */
interface GamepadPluginInternals {
    target: EventTarget;
    onGamepadHandler: EventListener;
    sceneInputPlugin: {
        pluginEvents: { off(event: string, fn: (...args: unknown[]) => void): unknown };
    };
    update: (...args: unknown[]) => void;
    gamepads: (SceneGamepad | undefined)[];
    stopListeners(): void;
    disconnectAll(): void;
}

/**
 * The prototypes already patched — NOT a process-wide `installed` flag.
 *
 * The flag this replaces could not answer the question it was asked. What
 * "already done" describes is one `GamepadPlugin.prototype`, and a run can
 * hold more than one: a second `Phaser.Game`, or — under the unit-test
 * builder, where specs share bundled chunks with `isolate: false` — a spec
 * file whose own phaser stub won the race to load this module. All of them
 * reach the patch through ONE copy of this function, so a boolean set by the
 * first caller answered for an object every later caller had never seen: the
 * patch returned early, their prototype kept the vendor bodies, and the
 * sparse-array crash described above came back. Keyed on the prototype, each
 * one is answered for itself — the same per-registry fix as
 * `PokemonSpriteManager.refCounts`, which used to count holders of a texture
 * key process-wide when that key names a different atlas in every game.
 *
 * Marked AFTER the assignments, never before: reaching
 * `Phaser.Input.Gamepad` can throw (a test double with no gamepad surface),
 * and a latch set on the way in would leave this module claiming a patch it
 * never applied — to every later caller, for the life of the process.
 */
const patchedPrototypes = new WeakSet<object>();

/** Install once before constructing the Phaser.Game. Idempotent. */
export function patchPhaserGamepadPlugin(): void {
    const proto = Phaser.Input.Gamepad.GamepadPlugin.prototype as unknown as GamepadPluginInternals;
    if (patchedPrototypes.has(proto)) return;

    proto.stopListeners = function (this: GamepadPluginInternals): void {
        this.target.removeEventListener('gamepadconnected', this.onGamepadHandler);
        this.target.removeEventListener('gamepaddisconnected', this.onGamepadHandler);
        this.sceneInputPlugin.pluginEvents.off(Phaser.Input.Events.UPDATE, this.update);

        // for...of visits holes as undefined instead of throwing on them
        for (const pad of this.gamepads) pad?.removeAllListeners();
    };

    proto.disconnectAll = function (this: GamepadPluginInternals): void {
        for (const pad of this.gamepads) {
            if (pad) pad.pad.connected = false;
        }
    };

    patchedPrototypes.add(proto);
}
