/**
 * A controller that changes how many buttons or axes it reports while it is
 * connected (Sentry PMD-ONLINE-CR: "Cannot read properties of undefined
 * (reading 'value')" out of `Gamepad.update`).
 *
 * Phaser 4.2.1 makes one `Button` and one `Axis` per entry the pad had when
 * it was first seen, then reads the live pad by index every frame. It makes
 * a new `Gamepad` only when the slot's `id` changes, so a pad that keeps its
 * id and reports fewer buttons is read past its end. That throws inside the
 * frame step, which ends the game loop for good (`game-loop-watch.ts`). A
 * missing axis does not throw, but reads as `undefined`, and so does the
 * stick made from it.
 *
 * So a button or axis the pad no longer reports reads as at rest: a held
 * button goes up, with Phaser's own up events. One it did not report before
 * is added as a newly connected pad's would be: already down if it is held,
 * with no down event. The `Gamepad` stays the same object, so listeners on
 * it and the plugin's `pad1`..`pad4` stay good. A pad whose counts have not
 * changed goes straight through Phaser's own code.
 *
 * Every scene has its own plugin with its own `Gamepad`s, which is why this
 * sits on the class. No Phaser here: the class is passed in.
 */

/** The parts of a browser `Gamepad` Phaser's `update` reads. */
type LivePad = Pick<Gamepad, 'timestamp' | 'axes'> & { readonly buttons: readonly { readonly value: number }[] };

/** The parts of a `Phaser.Input.Gamepad.Gamepad` this touches. */
interface PhaserPad {
    readonly manager: unknown;
    readonly buttons: { pad: unknown }[];
    readonly axes: { pad: unknown }[];
}

interface PhaserPadClass {
    new (manager: unknown, pad: LivePad): PhaserPad;
    readonly prototype: { update(this: PhaserPad, pad: LivePad): void };
}

const AT_REST = { value: 0 };

/** Give `pad` the buttons and axes `live` has and it does not, from a `Gamepad` Phaser makes for `live`. */
function addMissingInputs(PadClass: PhaserPadClass, pad: PhaserPad, live: LivePad): void {
    const fresh = new PadClass(pad.manager, live);
    for (const list of ['buttons', 'axes'] as const) {
        for (const input of fresh[list].slice(pad[list].length)) {
            input.pad = pad;
            pad[list].push(input);
        }
    }
    // `up`, `A`, `L1` and the rest read fields the constructor pointed at a
    // button, or at a stand-in when the pad had none: point them at ours.
    for (const [field, value] of Object.entries(fresh)) {
        const button = fresh.buttons.indexOf(value);
        const axis = fresh.axes.indexOf(value);
        if (button >= 0) Reflect.set(pad, field, pad.buttons[button]);
        else if (axis >= 0) Reflect.set(pad, field, pad.axes[axis]);
    }
}

/**
 * Install it on `Phaser.Input.Gamepad.Gamepad`. Returns the undo. A missing
 * class (a spec's Phaser stub) is left alone.
 */
export function guardGamepadShape(gamepadClass: unknown): () => void {
    const PadClass = gamepadClass as PhaserPadClass | null | undefined;
    if (!PadClass) return () => undefined;
    const prototype = PadClass.prototype;
    const update = prototype.update;

    const guarded = function (this: PhaserPad, live: LivePad): void {
        if (live.buttons.length > this.buttons.length || live.axes.length > this.axes.length) {
            addMissingInputs(PadClass, this, live);
        }
        if (live.buttons.length === this.buttons.length && live.axes.length === this.axes.length) {
            update.call(this, live);
            return;
        }
        update.call(this, {
            // Phaser skips a pad not updated since it was first seen. This
            // one has changed since, so what it lost is always let go of.
            timestamp: Infinity,
            buttons: this.buttons.map((_, i) => live.buttons[i] ?? AT_REST),
            axes: this.axes.map((_, i) => live.axes[i] ?? 0),
        });
    };
    prototype.update = guarded;
    return () => {
        if (prototype.update === guarded) prototype.update = update;
    };
}
