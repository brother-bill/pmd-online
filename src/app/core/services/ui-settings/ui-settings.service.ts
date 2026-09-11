import { Injectable, signal } from '@angular/core';
import {
    UI_SCALE_PREF_DEFAULT,
    UI_SCALE_PREF_STEPS,
    clampUiScalePref,
} from '../../../shared/config/ui-scale.config';

const STORAGE_KEY = 'pmd:ui-settings';
const SETTINGS_VERSION = 1;

interface StoredSettings {
    v?: number;
    scale: number;
}

/**
 * User-facing interface settings (Settings → Interface), persisted in
 * localStorage alongside `AudioSettingsService` and shaped the same way:
 * a signal per setting, a versioned blob, a clamp on read and on write, and
 * a try/catch that keeps defaults rather than a broken UI when storage is
 * corrupt or blocked.
 *
 * Today it owns one setting, `scale` — the player's magnification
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

    /** The player's magnification multiplier, always on the step grid. */
    readonly scale = this._scale.asReadonly();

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
            }
        } catch {
            /* corrupted storage — keep defaults */
        }
    }

    setScale(value: number): void {
        this._scale.set(clampUiScalePref(value));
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
                } satisfies StoredSettings),
            );
        } catch {
            /* storage full/blocked — settings stay session-only */
        }
    }
}
