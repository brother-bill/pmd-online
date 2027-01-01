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

/** One `TestShader`: what it is called, the uniforms of its last draw, and whether it was let go. */
export interface TestShaderRow {
    readonly key: string;
    readonly uniforms: Record<string, unknown>;
    destroyed: boolean;
}

/** `Phaser.GameObjects.Shader` drawn to a texture: it tells its scene's `testShaders`, when a spec gives one, what it was handed. */
export class TestShader {
    private readonly row: TestShaderRow;
    constructor(
        scene: { testShaders?: TestShaderRow[] },
        private readonly config: { name: string; setupUniforms?: (set: (name: string, value: unknown) => void) => void },
    ) {
        this.row = { key: config.name, uniforms: {}, destroyed: false };
        scene.testShaders?.push(this.row);
    }
    setRenderToTexture(): this {
        return this;
    }
    renderImmediate(): void {
        this.config.setupUniforms?.((name, value) => (this.row.uniforms[name] = value));
    }
    destroy(): void {
        this.row.destroyed = true;
    }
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
    GameObjects: { Events: { DESTROY: 'destroy' }, Shader: TestShader },
    // FilterMode: Phaser's texture filter constants (src/textures/const.js).
    Textures: { Events: { REMOVE: 'removetexture' }, FilterMode: { LINEAR: 0, NEAREST: 1 } },
    Loader: {
        Events: { COMPLETE: 'complete', FILE_LOAD_ERROR: 'loaderror' },
        // Phaser.Loader lifecycle states (src/loader/const.js), available before any spec extends the mock.
        LOADER_SHUTDOWN: 4,
        LOADER_DESTROYED: 5,
        // …and a file's own states, verbatim: a quiet limit reads which files are still on their way.
        FILE_PENDING: 10,
        FILE_LOADING: 11,
        FILE_LOADED: 12,
        FILE_PROCESSING: 14,
        FILE_ERRORED: 16,
        FILE_COMPLETE: 17,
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

/** `Phaser.Input.Keyboard.JustDown` (`keys/JustDown.js`): true once a press, and reading it spends it. */
function justDown(key: { _justDown: boolean }): boolean {
    const down = key._justDown;
    key._justDown = false;
    return down;
}

/**
 * The `Phaser.Input` surface the walkers reach for.
 * Key codes are Phaser's own (`Input.Keyboard.KeyCodes`), verbatim.
 */
export const PHASER_INPUT = {
    Events: { UPDATE: 'update' },
    Gamepad: { GamepadPlugin },
    Keyboard: { JustDown: justDown, KeyCodes: { SHIFT: 16, ESC: 27, SPACE: 32, OPEN_BRACKET: 219, CLOSED_BRACKET: 221 } },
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
 * `Phaser.Math.RandomDataGenerator`, as a REAL port of Phaser's own
 * (`src/math/random-data-generator/RandomDataGenerator.js`, Alea-style,
 * seeded by an array of strings; Phaser's `exports` keep the source out of
 * reach). The dungeon renderer's variant pick (`DungeonDataManager`) seeds
 * one per cell from its position, so the same position draws the same tile
 * on every peer. Real, so a spec sees the variants production picks.
 * Only the drawing surface is ported (`state()` string seeds are not).
 */
export class TestRandomDataGenerator {
    private c = 1;
    private s0 = 0;
    private s1 = 0;
    private s2 = 0;
    private n = 0;

    constructor(seeds: readonly unknown[] = [String(Date.now() * Math.random())]) {
        this.sow(seeds);
    }

    sow(seeds: readonly unknown[] | null | undefined): void {
        this.n = 0xefc8249d;
        this.s0 = this.hash(' ');
        this.s1 = this.hash(' ');
        this.s2 = this.hash(' ');
        this.c = 1;
        if (!seeds) return;
        for (let i = 0; i < seeds.length && seeds[i] != null; i++) {
            const seed = seeds[i];
            this.s0 -= this.hash(seed);
            this.s0 += ~~(this.s0 < 0);
            this.s1 -= this.hash(seed);
            this.s1 += ~~(this.s1 < 0);
            this.s2 -= this.hash(seed);
            this.s2 += ~~(this.s2 < 0);
        }
    }

    integer(): number {
        return this.rnd() * 0x100000000; // 2^32
    }

    frac(): number {
        return this.rnd() + ((this.rnd() * 0x200000) | 0) * 1.1102230246251565e-16; // 2^-53
    }

    realInRange(min: number, max: number): number {
        return this.frac() * (max - min) + min;
    }

    integerInRange(min: number, max: number): number {
        return Math.floor(this.realInRange(0, max - min + 1) + min);
    }

    between(min: number, max: number): number {
        return this.integerInRange(min, max);
    }

    pick<T>(array: readonly T[]): T {
        return array[this.integerInRange(0, array.length - 1)];
    }

    private rnd(): number {
        const t = 2091639 * this.s0 + this.c * 2.3283064365386963e-10; // 2^-32
        this.c = t | 0;
        this.s0 = this.s1;
        this.s1 = this.s2;
        this.s2 = t - this.c;
        return this.s2;
    }

    private hash(data: unknown): number {
        let n = this.n;
        const text = String(data);
        for (let i = 0; i < text.length; i++) {
            n += text.charCodeAt(i);
            let h = 0.02519603282416938 * n;
            n = h >>> 0;
            h -= n;
            h *= n;
            n = h >>> 0;
            h -= n;
            n += h * 0x100000000; // 2^32
        }
        this.n = n;
        return (n >>> 0) * 2.3283064365386963e-10; // 2^-32
    }
}

/** The `Phaser.Math` surface specs reach, real where it is ported. */
export const PHASER_MATH = { RandomDataGenerator: TestRandomDataGenerator } as const;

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
        Math: PHASER_MATH,
        ...PHASER_EVENTS,
        ...extra,
    };
    return { ...phaser, default: phaser };
}
