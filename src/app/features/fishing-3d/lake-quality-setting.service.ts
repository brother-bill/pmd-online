import { Injectable, signal } from '@angular/core';
import {
    FISHING_3D,
    LAKE_QUALITY_MODES,
    type LakeQuality,
    type LakeQualityMode,
} from '../../shared/config/fishing-3d.config';

const STORAGE_KEY = 'pmd:lake-quality';

/**
 * Auto's verdict on a bench of the lake's first seconds (D9): Light when the
 * frame rate is under the floor, Full otherwise — and Full when there is no
 * measurement at all, so a lake that closed early decides nothing.
 */
export function autoLakeQuality(bench: { readonly fps: number; readonly frames: number } | null): LakeQuality {
    if (!bench || bench.frames === 0) return 'full';
    return bench.fps < FISHING_3D.autoQuality.minFps ? 'light' : 'full';
}

/**
 * The lake's detail setting (doc 44 D9, F3D-7): Auto measures the device,
 * Full and Light pin it. A device preference like the time-of-day override
 * beside it, and kept the same way — localStorage, never the save.
 *
 * Auto's verdict is remembered for the page's life (`autoPicked`), not
 * stored: a phone that needed Light once should not open the lake at Full
 * and drop a second later on every visit, but a browser update, a charger or
 * a cooler room deserves a fresh look next session.
 */
@Injectable({ providedIn: 'root' })
export class LakeQualitySettingService {
    private readonly _mode = signal<LakeQualityMode>('auto');
    private readonly _autoPicked = signal<LakeQuality | null>(null);

    /** `auto` until the player picks otherwise. */
    readonly mode = this._mode.asReadonly();
    /** What Auto settled on this session; null until it has measured. */
    readonly autoPicked = this._autoPicked.asReadonly();

    constructor() {
        try {
            const stored = localStorage.getItem(STORAGE_KEY);
            if (stored && (LAKE_QUALITY_MODES as readonly string[]).includes(stored)) {
                this._mode.set(stored as LakeQualityMode);
            }
        } catch {
            /* storage blocked — measure */
        }
    }

    setMode(mode: LakeQualityMode): void {
        this._mode.set(mode);
        try {
            localStorage.setItem(STORAGE_KEY, mode);
        } catch {
            /* storage full/blocked — the choice lasts this session */
        }
    }

    recordAuto(quality: LakeQuality): void {
        this._autoPicked.set(quality);
    }
}
