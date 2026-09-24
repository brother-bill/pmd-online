import { Injectable, signal } from '@angular/core';
import { LAKE_TIME_MODES, type LakeTimeMode } from '../../shared/config/fishing-3d.config';

const STORAGE_KEY = 'pmd:lake-time';

/**
 * The lake's time-of-day override (doc 44 D3): follow the device clock, or
 * pin day or night. A device preference like `UiSettingsService`'s, kept in
 * localStorage beside it rather than in the save — it has no gameplay effect
 * and a night-shift player on a second device may well want the other one.
 *
 * Three-free, so the Settings dialog and the pond can both read it without
 * dragging the renderer out of its lazy chunk.
 */
@Injectable({ providedIn: 'root' })
export class LakeTimeSettingService {
    private readonly _mode = signal<LakeTimeMode>('clock');

    /** `clock` until the player picks otherwise. */
    readonly mode = this._mode.asReadonly();

    constructor() {
        try {
            const stored = localStorage.getItem(STORAGE_KEY);
            if (stored && (LAKE_TIME_MODES as readonly string[]).includes(stored)) {
                this._mode.set(stored as LakeTimeMode);
            }
        } catch {
            /* storage blocked — follow the clock */
        }
    }

    setMode(mode: LakeTimeMode): void {
        this._mode.set(mode);
        try {
            localStorage.setItem(STORAGE_KEY, mode);
        } catch {
            /* storage full/blocked — the choice lasts this session */
        }
    }
}
