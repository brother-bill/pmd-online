import { Injectable, signal } from '@angular/core';
import {
    UI_SCALE_PREF_DEFAULT,
    UI_SCALE_PREF_STEPS,
    clampUiScalePref,
} from '../../../shared/config/ui-scale.config';
import { setReducedMotionOverride, systemPrefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { type GameLanguage, isGameLanguage } from '../../../shared/config/language.config';

const STORAGE_KEY = 'pmd:ui-settings';
const SETTINGS_VERSION = 1;

interface StoredSettings {
    v?: number;
    scale: number;
    /** Absent until the player touches the toggle — see `reduceMotion`. */
    reduceMotion?: boolean;
    alwaysDaytime?: boolean;
    /** Absent until the player picks one — see `language`. */
    language?: GameLanguage;
}

/**
 * User-facing interface settings (Settings → Interface), persisted in
 * localStorage alongside `AudioSettingsService` and shaped the same way:
 * a signal per setting, a versioned blob, a clamp on read and on write, and
 * a try/catch that keeps defaults rather than a broken UI when storage is
 * corrupt or blocked.
 *
 * `alwaysDaytime` keeps outdoor maps in neutral daylight. `reduceMotion`
 * suppresses flashes and lighting modulation, defaulted from the OS.
 * `language` is the pack the NEXT boot starts in (`provideGameLanguage`).
 *
 * The other is `scale` — the player's magnification
 * preference (WCAG 2.2 SC 1.4.4). It is NOT a second scaling model:
 * `BaseUiOverlayComponent` hands it to `computeUiScaleVars()`, which folds
 * it into `--ui-magnification` before the custom properties are published,
 * so the HUD, the dialogs and the menus all move together through the one
 * number they already shared. Read `shared/config/ui-scale.config.ts`
 * before touching the range or the floor.
 */
@Injectable({ providedIn: 'root' })
export class UiSettingsService {
    private readonly _scale = signal(UI_SCALE_PREF_DEFAULT);
    private readonly _reduceMotion = signal(systemPrefersReducedMotion());
    private readonly _alwaysDaytime = signal(false);
    private readonly _language = signal<GameLanguage | undefined>(undefined);
    /** Whether the stored blob carried an explicit choice (persist it back). */
    private motionChosen = false;

    /** The player's magnification multiplier, always on the step grid. */
    readonly scale = this._scale.asReadonly();

    /**
     * Suppress full-screen impact flashes (WCAG 2.2 SC 2.3.3).
     *
     * Defaults to the OS preference and only stops following it once the
     * player answers the in-game toggle — the browser-level answer is a
     * real answer, so honouring it needs no interaction, and a player who
     * wants flashes back in an OS-reduced environment (or gone without
     * changing their OS) can still say so here.
     */
    readonly reduceMotion = this._reduceMotion.asReadonly();

    /** Outdoor lighting only; does not change the gameplay clock. */
    readonly alwaysDaytime = this._alwaysDaytime.asReadonly();

    /**
     * The language the player picked in Settings, or undefined while they
     * never have — in which case a boot follows the browser
     * (`resolveStartLanguage`). Like `reduceMotion`, it is only written once
     * chosen, so an untouched install keeps following the browser.
     *
     * Setting it does NOT switch the running game: a boot applies it
     * (Settings offers a restart). The ~180 component `t()` wrappers read
     * `instant()`, which does not repaint under OnPush, and Phaser text is
     * drawn once — a live switch would leave half the screen in the old pack.
     */
    readonly language = this._language.asReadonly();

    /** The selectable values, low to high — the control renders these. */
    readonly scaleSteps = UI_SCALE_PREF_STEPS;

    constructor() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                const stored = JSON.parse(raw) as Partial<StoredSettings>;
                if (typeof stored.scale === 'number') {
                    this._scale.set(clampUiScalePref(stored.scale));
                }
                if (typeof stored.reduceMotion === 'boolean') {
                    this._reduceMotion.set(stored.reduceMotion);
                    this.motionChosen = true;
                }
                if (typeof stored.alwaysDaytime === 'boolean') {
                    this._alwaysDaytime.set(stored.alwaysDaytime);
                }
                if (isGameLanguage(stored.language)) {
                    this._language.set(stored.language);
                }
            }
        } catch {
            /* corrupted storage — keep defaults */
        }
        setReducedMotionOverride(this.motionChosen ? this._reduceMotion() : undefined);
    }

    setScale(value: number): void {
        this._scale.set(clampUiScalePref(value));
        this.persist();
    }

    setReduceMotion(value: boolean): void {
        this._reduceMotion.set(value);
        this.motionChosen = true;
        setReducedMotionOverride(value);
        this.persist();
    }

    setAlwaysDaytime(value: boolean): void {
        this._alwaysDaytime.set(value);
        this.persist();
    }

    setLanguage(value: GameLanguage): void {
        if (!isGameLanguage(value)) return;
        this._language.set(value);
        this.persist();
    }

    /** Back to the marked default — the setting's escape hatch. */
    resetScale(): void {
        this.setScale(UI_SCALE_PREF_DEFAULT);
    }

    private persist(): void {
        try {
            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify({
                    v: SETTINGS_VERSION,
                    scale: this._scale(),
                    alwaysDaytime: this._alwaysDaytime(),
                    // Written only once chosen, so an untouched install keeps
                    // tracking the OS preference across sessions instead of
                    // freezing today's answer into storage.
                    ...(this.motionChosen ? { reduceMotion: this._reduceMotion() } : {}),
                    ...(this._language() ? { language: this._language() } : {}),
                } satisfies StoredSettings),
            );
        } catch {
            /* storage full/blocked — settings stay session-only */
        }
    }
}
