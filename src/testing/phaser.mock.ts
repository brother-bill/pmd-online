import { Earcut } from 'three/src/extras/Earcut.js';

/**
 * The one `vi.mock('phaser', …)` factory for the whole suite.
 *
 * Booting the real Phaser bundle under jsdom is slow and needs a canvas, so
 * specs that only want `EventBus` (which extends `Phaser.Events.EventEmitter`)
 * stub the package instead. Eighteen of them used to hand-roll that stub as an
 * INERT emitter — `on` recorded nothing, `emit` called nobody, and most had no
 * `removeAllListeners` at all. Nothing asserted through such a bus can fail,
 * so any future "this listener ran" / "this forged event was ignored" check
 * added to one of those files would have passed while proving nothing.
 *
 * `vi.mock` IS file-scoped here — each spec file gets its own module graph, so
 * each gets its own `EventBus` built from its own factory (measured: in one
 * bundled run, `app.component.spec.ts` saw a bus WITH `removeAllListeners`
 * while the turn-system specs simultaneously saw ones without). That makes the
 * inert bus a deterministic property of each file rather than a race — and it
 * means one shared factory, used by every file, fixes all of them at once.
 *
 * Semantics here are real: listeners are stored, `emit` calls them, `off` and
 * `removeAllListeners` actually remove. Use `phaserModuleMock()` — do not
 * re-inline a stub emitter in a spec (`phaser-mock-is-shared.spec.ts` fails
 * the build if one reappears).
 */

type Listener = (...args: unknown[]) => void;

/**
 * The slice of eventemitter3 (Phaser's emitter) that this app's `EventBus`
 * actually uses: on/once/off/emit/removeAllListeners/listenerCount.
 */
export class TestEventEmitter {
    private readonly listeners = new Map<string | symbol, { fn: Listener; once: boolean }[]>();

    on(event: string | symbol, fn: Listener): this {
        return this.add(event, fn, false);
    }

    addListener(event: string | symbol, fn: Listener): this {
        return this.add(event, fn, false);
    }

    once(event: string | symbol, fn: Listener): this {
        return this.add(event, fn, true);
    }

    off(event: string | symbol, fn?: Listener): this {
        if (!fn) {
            this.listeners.delete(event);
            return this;
        }
        const rest = (this.listeners.get(event) ?? []).filter(entry => entry.fn !== fn);
        if (rest.length > 0) this.listeners.set(event, rest);
        else this.listeners.delete(event);
        return this;
    }

    removeListener(event: string | symbol, fn?: Listener): this {
        return this.off(event, fn);
    }

    removeAllListeners(event?: string | symbol): this {
        if (event === undefined) this.listeners.clear();
        else this.listeners.delete(event);
        return this;
    }

    emit(event: string | symbol, ...args: unknown[]): boolean {
        const entries = this.listeners.get(event);
        if (!entries || entries.length === 0) return false;
        // Snapshot: a listener may subscribe or unsubscribe while running.
        for (const entry of [...entries]) {
            if (entry.once) this.off(event, entry.fn);
            entry.fn(...args);
        }
        return true;
    }

    listenerCount(event: string | symbol): number {
        return (this.listeners.get(event) ?? []).length;
    }

    eventNames(): (string | symbol)[] {
        return [...this.listeners.keys()];
    }

    private add(event: string | symbol, fn: Listener, once: boolean): this {
        this.listeners.set(event, [...(this.listeners.get(event) ?? []), { fn, once }]);
        return this;
    }
}

/** The `Phaser.Scene` base class, reduced to what subclassing it needs. */
export class TestScene {
    constructor(_config?: unknown) {}
}

/**
 * Phaser's event-name and loader lifecycle constants, verbatim from the bundle.
 *
 * Reaching for `Phaser.Loader.Events.COMPLETE` is enough to make a spec
 * import the REAL package, and importing it under jsdom throws
 * ("Cannot set properties of null (setting 'fillStyle')") — Phaser probes a
 * canvas at module scope and there is no `canvas` package installed. So the
 * loaders and renderers that legitimately use these constants get them from
 * here instead. They are plain strings or numbers and part of Phaser's public API;
 * if one ever changes, every spec using it fails at once rather than one
 * quietly asserting the wrong name.
 */
export const PHASER_EVENTS = {
    Scenes: {
        Events: {
            CREATE: 'create',
            UPDATE: 'update',
            POST_UPDATE: 'postupdate',
            SLEEP: 'sleep',
            PAUSE: 'pause',
            WAKE: 'wake',
            RESUME: 'resume',
            SHUTDOWN: 'shutdown',
            DESTROY: 'destroy',
            TRANSITION_OUT: 'transitionout',
        },
    },
    Core: { Events: { FOCUS: 'focus', VISIBLE: 'visible', DESTROY: 'destroy' } },
    GameObjects: { Events: { DESTROY: 'destroy' } },
    // FilterMode: Phaser's texture filter constants (src/textures/const.js).
    Textures: { Events: { REMOVE: 'removetexture' }, FilterMode: { LINEAR: 0, NEAREST: 1 } },
    Loader: {
        Events: { COMPLETE: 'complete', FILE_LOAD_ERROR: 'loaderror' },
        // Phaser.Loader lifecycle states (src/loader/const.js), available before any spec extends the mock.
        LOADER_SHUTDOWN: 4,
        LOADER_DESTROYED: 5,
    },
    Animations: {
        Events: {
            ANIMATION_COMPLETE: 'animationcomplete',
            ANIMATION_REPEAT: 'animationrepeat',
        },
    },
    Cameras: {
        Scene2D: {
            Events: {
                FADE_OUT_COMPLETE: 'camerafadeoutcomplete',
                FADE_OUT_START: 'camerafadeoutstart',
                FADE_IN_START: 'camerafadeinstart',
                FADE_IN_COMPLETE: 'camerafadeincomplete',
                FLASH_START: 'cameraflashstart',
                FLASH_COMPLETE: 'cameraflashcomplete',
                SHAKE_START: 'camerashakestart',
                SHAKE_COMPLETE: 'camerashakecomplete',
            },
        },
    },
} as const;

/**
 * The gamepad plugin, as a class.
 *
 * Defined at module scope, so every `phaserModuleMock()` call in a worker
 * hands out the SAME class — which is the truth being modelled: a worker has
 * one Phaser. (It used to carry the prototype `patchPhaserGamepadPlugin`
 * patched; Phaser 4 fixed the vendor bug and the patch is gone — its guard,
 * `phaser-gamepad-upstream.spec.ts`, loads the real prototype instead.)
 */
class GamepadPlugin {}

/**
 * The `Phaser.Input` surface the walkers reach for.
 * Key codes are Phaser's own (`Input.Keyboard.KeyCodes`), verbatim.
 */
export const PHASER_INPUT = {
    Events: { UPDATE: 'update' },
    Gamepad: { GamepadPlugin },
    Keyboard: { KeyCodes: { SHIFT: 16, ESC: 27, SPACE: 32, OPEN_BRACKET: 219, CLOSED_BRACKET: 221 } },
} as const;

/**
 * Phaser 4's tint blend modes (`src/renderer/TintModes.js`), verbatim —
 * `setTintFill` is gone; a fill is `setTint(c).setTintMode(TintModes.FILL)`.
 */
export const PHASER_TINT_MODES = {
    MULTIPLY: 0,
    FILL: 1,
    ADD: 2,
    SCREEN: 4,
    OVERLAY: 5,
    HARD_LIGHT: 6,
    MULTIPLY_TWO: 7,
} as const;

/** Phaser's renderer blend constants (`src/renderer/BlendModes.js`), verbatim.
 * Lighting can load through a shared Pokémon-driver chunk before its own spec;
 * these and its lifecycle events must exist in the startup mock, not just in
 * a later spec's local extension.
 */
export const PHASER_BLEND_MODES = { NORMAL: 0, ADD: 1, MULTIPLY: 2 } as const;

/**
 * `Phaser.Geom.Polygon.Earcut`, as a REAL triangulator: three's port of the
 * same mapbox earcut Phaser vendors (`src/geom/polygon/Earcut.js`; Phaser's
 * `exports` keep that path out of reach), same `(data, holeIndices, dim)`
 * contract. `LightMapLayer` cuts a zone's lava around its islands with it.
 *
 * It lives in the startup mock, not in one spec's `extra`, for the reason
 * the blend modes above do: the lighting chunk can be evaluated in a worker
 * by an earlier spec file, against `phaser.setup.ts`'s mock, and then keeps
 * that Phaser for every later file in the worker. `zone-night.spec.ts` once
 * carried its own Earcut spy in a local `vi.mock`; in a full run (2026-11-22,
 * a loaded box, 1 of ~27,750 failing) the layer had bound the startup mock
 * with no Earcut, fell back to `fillPoints`, and the spy saw no call. Real,
 * so a spec asserts the cut by what was drawn, never by a spy on this.
 */
export const PHASER_GEOM = { Polygon: { Earcut: (data: number[], holes?: number[], dim?: number) => Earcut.triangulate(data, holes, dim) } } as const;

/**
 * The stub module returned from `vi.mock('phaser', …)`.
 *
 * Carries both the named and `default` shapes because production code uses
 * both (`import { Events } from 'phaser'`, `import Phaser from 'phaser'`).
 * Pass `extra` to add whatever else one spec's subject reaches for — it is
 * merged into both shapes.
 */
export function phaserModuleMock(extra: Record<string, unknown> = {}): Record<string, unknown> {
    const phaser = {
        Scene: TestScene,
        Events: { EventEmitter: TestEventEmitter },
        Input: PHASER_INPUT,
        TintModes: PHASER_TINT_MODES,
        BlendModes: PHASER_BLEND_MODES,
        Geom: PHASER_GEOM,
        ...PHASER_EVENTS,
        ...extra,
    };
    return { ...phaser, default: phaser };
}
