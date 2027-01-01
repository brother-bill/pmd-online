import { MediaMatcher } from '@angular/cdk/layout';
import { Injectable, InjectionToken, computed, inject, signal } from '@angular/core';

import { UI_PHONE_LAYOUT_QUERY } from '../../../shared/config/ui-scale.config';
import {
    capAutoGraphicsPreset,
    DEFAULT_GRAPHICS_LIMITS,
    detectGraphicsDevice,
    graphicsPreset,
    guessGraphicsPreset,
    isGraphicsMode,
    isGraphicsPreset,
    isIphoneHidingMemory,
    isSoftwareGraphicsDevice,
    parseGraphicsLimits,
    parseGraphicsSettings,
    probeGraphicsPreset,
    SOFTWARE_PRESET,
    stepDownGraphicsPreset,
    withGraphicsControl,
    type GraphicsChoicePreset,
    type GraphicsControl,
    type GraphicsDevice,
    type GraphicsLimits,
    type GraphicsMode,
    type GraphicsNavigator,
    type GraphicsPreset,
    type GraphicsSettings,
} from '../../../shared/lib/graphics/graphics-settings';
import { prefersReducedData } from '../../../shared/lib/three/three-view-capability';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * Whether the browser asks for less data (`prefersReducedData`). A factory,
 * so a spec can say "data saver is on" without stubbing `navigator`.
 */
export const GRAPHICS_REDUCED_DATA = new InjectionToken<() => boolean>('GRAPHICS_REDUCED_DATA', {
    providedIn: 'root',
    factory: () => prefersReducedData,
});

/** Auto's preset while the browser asks for less data: the phone model tier and 512 textures. */
const REDUCED_DATA_PRESET = 'low' satisfies GraphicsPreset;

const STORAGE_KEY = 'pmd:graphics';
/** The two-step setting this one replaces for the camp: its pinned choice seeds a first visit. */
const LEGACY_QUALITY_KEY = 'pmd:3d-quality';
const SETTINGS_VERSION = 1;

interface StoredGraphics {
    readonly v: number;
    readonly mode: GraphicsMode;
    /** The Custom row; kept while a preset is chosen, so going back to Custom finds it. */
    readonly custom?: GraphicsSettings;
    readonly limits: GraphicsLimits;
    /** Auto's verdict on this device: its guess, then its probe's step. */
    readonly auto?: { readonly preset: GraphicsPreset; readonly probed: boolean };
    /** The watchdog's step down has been told to the player (once per device). */
    readonly stepDownTold?: boolean;
    /** Auto's stored Medium was moved to Low on this iPhone (once per device, `moveIphoneToLow`). */
    readonly iphoneMovedToLow?: boolean;
}

/** What `autoStepDown` did: the preset Auto moved to, and whether the player is to be told. */
export interface GraphicsStepDown {
    readonly preset: GraphicsPreset;
    readonly tell: boolean;
}

/**
 * Settings → Video (#3531): THE store every 3D view reads its video
 * settings from. One signal, `settings`, is the row a scene draws at
 * (`Camp3dScene.setGraphics`), and `limits` the caps beside it
 * (`setLimits`); a view applies both live.
 *
 * Per device and never synced: localStorage (`pmd:graphics`), shaped as
 * `UiSettingsService` is — a versioned blob, every value held to its
 * control on read, defaults when storage is corrupt or blocked. It never
 * enters the save.
 *
 * **Auto** is a verdict this device earns once, on its first 3D camp
 * (`GraphicsAutoRun`): a guess from the GPU string, the memory and the
 * screen (`guessGraphicsPreset`), then one step from the slice's fps probe
 * (`probeGraphicsPreset`). Both are kept, so later visits open straight at
 * it. After that the watchdog may step it down (`autoStepDown`), and the
 * player is told the first time. Choosing Auto again, or "Reset to Auto",
 * forgets the verdict, so the next 3D camp measures afresh.
 *
 * Before any verdict, Auto stands at what can be guessed without a GPU
 * string (the memory and the screen), which is Medium on a desktop.
 *
 * **Auto never picks above Medium** (`AUTO_MAX_PRESET`, owner 2026-12-06:
 * High was laggy even on a strong machine). The guess, the probe's step up
 * and a verdict an earlier build stored are all held to it, so High and
 * Ultra are reached only by choosing them (or Custom), and a chosen preset
 * is never capped. The watch still steps down from Medium to Low.
 *
 * **An iPhone whose browser hides its memory** starts at Low (owner,
 * 2026-12-24). One whose Medium verdict Auto stored before that is moved to
 * Low once, as the store is read (`moveIphoneToLow`).
 *
 * **On a software rasteriser** Auto's verdict is the `software` row, below
 * Low (doc 67 §9.2): guessed from the GPU string before the camp is built,
 * never moved by the probe or the watch, and put in place of any verdict an
 * earlier visit stored (`noteSoftwareRenderer`). It is not a choice in
 * Settings → Video: the player there can still pick Low to Ultra, and
 * Auto (or "Reset to Auto") brings the software row back.
 *
 * **When the browser asks for less data** (data saver, `prefers-reduced-data`)
 * Auto stands at Low: the phone model tier and 512 textures, the smallest
 * download that still draws the home room and the camp in 3D (owner,
 * 2026-11-19: save-data no longer sends those views to 2D). Auto neither
 * guesses nor probes then (`autoWanted` is false), so no fps reading can
 * climb above Low, and a device with a stored verdict keeps it for when
 * the browser stops asking. A software rasterizer still gets its row, below
 * Low. A preset or Custom row the player chose is theirs and is not touched.
 */
@Injectable({ providedIn: 'root' })
export class GraphicsSettingsService {
    private readonly media = inject(MediaMatcher);
    /** Read once: the browser's data-saver answer for this session. */
    private readonly reducedData = inject(GRAPHICS_REDUCED_DATA)();

    private readonly _mode = signal<GraphicsMode>('auto');
    private readonly _custom = signal<GraphicsSettings>(graphicsPreset('high'));
    private readonly _limits = signal<GraphicsLimits>(DEFAULT_GRAPHICS_LIMITS);
    private readonly _auto = signal<{ readonly preset: GraphicsPreset; readonly probed: boolean } | null>(null);
    private stepDownTold = false;
    private iphoneMovedToLow = false;
    /**
     * The device the last 3D view's context told (`device(gpu)`), or null
     * before one has. Auto's stand-in reads it, so "Reset to Auto" with the
     * camp up re-guesses from the real GPU instead of standing at the blind
     * guess (Medium on a desktop) until the view's next frame: on a software
     * rasteriser that one frame at High built the desktop model library and
     * blocked the page for minutes.
     */
    private toldDevice: GraphicsDevice | null = null;

    /** What the player chose: Auto, a preset, or Custom. */
    readonly mode = this._mode.asReadonly();
    readonly limits = this._limits.asReadonly();
    private readonly covers = signal(0);
    /** The caps of a view that may stand behind another: next to no frames while one covers the whole screen (`cover`). */
    readonly campLimits = computed<GraphicsLimits>(() => (this.covers() ? { ...this._limits(), fpsCap: 1 } : this._limits()));
    /** Auto's verdict on this device, or null before its first 3D camp. */
    readonly autoVerdict = this._auto.asReadonly();

    /** The preset the settings are now: Auto's, or the chosen one; null for Custom. */
    readonly preset = computed<GraphicsPreset | null>(() => {
        const mode = this._mode();
        if (mode === 'custom') return null;
        if (mode !== 'auto') return mode;
        const verdict = capAutoGraphicsPreset(this._auto()?.preset ?? this.blindGuess());
        if (this.reducedData && verdict !== SOFTWARE_PRESET) return REDUCED_DATA_PRESET;
        return verdict;
    });

    /** The row a 3D view draws at. */
    readonly settings = computed<GraphicsSettings>(() => {
        const preset = this.preset();
        return preset ? graphicsPreset(preset) : this._custom();
    });

    constructor() {
        this.restore();
    }

    /** Auto or a preset. Auto forgets this device's verdict, so the next 3D camp measures again. */
    setMode(mode: GraphicsChoicePreset | 'auto'): void {
        if (mode === 'auto') this._auto.set(null);
        this._mode.set(mode);
        this.save();
    }

    /** One Advanced control: the settings become Custom, from the row in force now. */
    setControl<K extends GraphicsControl>(control: K, value: GraphicsSettings[K]): void {
        this._custom.set(withGraphicsControl(this.settings(), control, value));
        this._mode.set('custom');
        this.save();
    }

    /** One of the caps beside the preset; the preset stays what it is. */
    setLimit<K extends keyof GraphicsLimits>(limit: K, value: GraphicsLimits[K]): void {
        this._limits.set(parseGraphicsLimits({ ...this._limits(), [limit]: value }));
        this.save();
    }

    /** A 3D view takes the whole screen: what is behind it rests until the answer is called. */
    cover(): () => void {
        this.covers.update(count => count + 1);
        let done = false;
        return () => {
            if (!done) this.covers.update(count => count - 1);
            done = true;
        };
    }

    /** "Reset to Auto": Auto, its verdict forgotten, and both caps at their defaults. */
    resetToAuto(): void {
        this._limits.set(DEFAULT_GRAPHICS_LIMITS);
        this.setMode('auto');
    }

    /**
     * Does Auto still want its guess or its probe on this device? Never while
     * the browser asks for less data: Auto stands at Low then, and a probe
     * timed at Low would step a guess it never drew.
     */
    autoWanted(): boolean {
        return this._mode() === 'auto' && !this.reducedData && !this._auto()?.probed;
    }

    /** What Auto reads off this device, given the GPU string a 3D view's context tells. */
    device(gpu: string): GraphicsDevice {
        const device = detectGraphicsDevice(gpu, this.navigator(), this.phoneScreen());
        if (gpu) this.toldDevice = device;
        return device;
    }

    /**
     * The view's context is a software rasteriser: on Auto, the verdict is
     * the `software` row, final, whatever stood before (a verdict stored
     * before the row existed, or one made on the same device with a GPU).
     * Nothing on any other device, or on a chosen preset.
     */
    noteSoftwareRenderer(device: GraphicsDevice): void {
        if (this._mode() !== 'auto' || !isSoftwareGraphicsDevice(device)) return;
        const verdict = this._auto();
        if (verdict?.preset === SOFTWARE_PRESET && verdict.probed) return;
        this._auto.set({ preset: SOFTWARE_PRESET, probed: true });
        this.save();
    }

    /** Auto's guess, made once per verdict: a guess already standing is kept. */
    recordAutoGuess(device: GraphicsDevice): void {
        if (this._mode() !== 'auto' || this.reducedData || this._auto()) return;
        this._auto.set({ preset: guessGraphicsPreset(device), probed: false });
        this.save();
    }

    /** Auto's probe: one step from its guess, and the verdict is final until the watchdog or a reset. */
    recordAutoProbe(fps: number, device: GraphicsDevice): void {
        if (this._mode() !== 'auto' || this.reducedData) return;
        const guess = this._auto()?.preset ?? guessGraphicsPreset(device);
        this._auto.set({ preset: probeGraphicsPreset(guess, fps, device), probed: true });
        this.save();
    }

    /**
     * The watchdog saw the view hold under its threshold: Auto drops one
     * preset. Null when there is nothing to do (not Auto, or Low or
     * `software` already: the watch never steps a GPU to `software`).
     * `tell` is true the first time on this device. `quiet` is for a step
     * with no 3D view on screen, where the notice's words would be wrong: it
     * is never told, and the first real one still is.
     */
    autoStepDown(quiet = false): GraphicsStepDown | null {
        const current = this.preset();
        if (this._mode() !== 'auto' || !current || current === 'low' || current === SOFTWARE_PRESET) return null;
        const preset = stepDownGraphicsPreset(current);
        const tell = !quiet && !this.stepDownTold;
        if (tell) this.stepDownTold = true;
        this._auto.set({ preset, probed: true });
        this.save();
        return { preset, tell };
    }

    /**
     * Auto's stand-in while it has no verdict: the guess from the GPU a 3D
     * view last told, or, before any has, from the memory and the screen.
     */
    private blindGuess(): GraphicsPreset {
        return guessGraphicsPreset(this.toldDevice ?? this.device(''));
    }

    private navigator(): GraphicsNavigator | undefined {
        return typeof navigator === 'undefined' ? undefined : (navigator as GraphicsNavigator);
    }

    private phoneScreen(): boolean {
        try {
            return this.media.matchMedia(UI_PHONE_LAYOUT_QUERY).matches;
        } catch {
            return false;
        }
    }

    private restore(): void {
        let raw: string | null = null;
        let legacy: string | null = null;
        try {
            raw = localStorage.getItem(STORAGE_KEY);
            if (raw === null) legacy = localStorage.getItem(LEGACY_QUALITY_KEY);
        } catch {
            /* Storage blocked: Auto, measured for this session. */
        }
        if (raw === null) {
            // A pinned two-step choice carries over: Light is Low, Full is High.
            if (legacy === 'light') this._mode.set('low');
            else if (legacy === 'full') this._mode.set('high');
            return;
        }
        let stored: unknown;
        try {
            stored = JSON.parse(raw);
        } catch {
            return;
        }
        if (!isRecord(stored)) return;
        if (isGraphicsMode(stored['mode'])) this._mode.set(stored['mode']);
        const custom = parseGraphicsSettings(stored['custom'], graphicsPreset('high'));
        if (custom) this._custom.set(custom);
        this._limits.set(parseGraphicsLimits(stored['limits']));
        const auto = stored['auto'];
        if (isRecord(auto) && isGraphicsPreset(auto['preset'])) {
            // A verdict an earlier build stored above Auto's ceiling comes back at it.
            this._auto.set({ preset: capAutoGraphicsPreset(auto['preset']), probed: auto['probed'] === true });
        }
        this.stepDownTold = stored['stepDownTold'] === true;
        this.iphoneMovedToLow = stored['iphoneMovedToLow'] === true;
        this.moveIphoneToLow(stored['mode']);
    }

    /**
     * An iPhone that hides its memory, whose Medium Auto stored before such a
     * phone started at Low, goes to Low, once per device (owner, 2026-12-24).
     * `storedMode` is the record's own: a Medium the player picked is stored
     * as the mode `medium`, and a record whose mode cannot be read does not
     * say who picked, so only a stored `auto` moves.
     */
    private moveIphoneToLow(storedMode: unknown): void {
        const verdict = this._auto();
        if (this.iphoneMovedToLow || storedMode !== 'auto' || verdict?.preset !== 'medium') return;
        if (!isIphoneHidingMemory(this.navigator())) return;
        this._auto.set({ ...verdict, preset: 'low' });
        this.iphoneMovedToLow = true;
        this.save();
    }

    private save(): void {
        const auto = this._auto();
        const stored: StoredGraphics = {
            v: SETTINGS_VERSION,
            mode: this._mode(),
            custom: this._custom(),
            limits: this._limits(),
            ...(auto ? { auto } : {}),
            ...(this.stepDownTold ? { stepDownTold: true } : {}),
            ...(this.iphoneMovedToLow ? { iphoneMovedToLow: true } : {}),
        };
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
        } catch {
            /* Storage full or blocked: the choice lasts for this session. */
        }
    }
}
