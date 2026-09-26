import { Injectable, signal } from '@angular/core';

/** Presentation detail modes shared by the optional Three.js views. */
export type ThreeQualityMode = 'auto' | 'full' | 'light';
export type ThreeQuality = Exclude<ThreeQualityMode, 'auto'>;

export const THREE_QUALITY_MODES: readonly ThreeQualityMode[] = ['auto', 'full', 'light'];

const STORAGE_KEY = 'pmd:3d-quality';
const LEGACY_LAKE_STORAGE_KEY = 'pmd:lake-quality';
const DEFAULT_MIN_FPS = 30;

export interface ThreeQualityBench {
    readonly fps: number;
    readonly frames: number;
}

/**
 * Automatic detail is deliberately a one-way step for a session: if the
 * device cannot hold the target rate at Full, remove decoration and density
 * before asking the shared kitchen/fishing clocks to do anything different.
 */
export function autoThreeQuality(bench: ThreeQualityBench | null, minFps = DEFAULT_MIN_FPS): ThreeQuality {
    if (!bench || bench.frames === 0) return 'full';
    return bench.fps < minFps ? 'light' : 'full';
}

/**
 * The local presentation preference for all Three.js views. Auto's result is
 * session-only: a new visit measures again, while an explicit Full/Light
 * choice survives in localStorage and never enters game state or the save.
 */
@Injectable({ providedIn: 'root' })
export class ThreeQualitySettingService {
    private readonly _mode = signal<ThreeQualityMode>('auto');
    private readonly _autoPicked = signal<ThreeQuality | null>(null);

    readonly mode = this._mode.asReadonly();
    readonly autoPicked = this._autoPicked.asReadonly();

    constructor() {
        try {
            const stored = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_LAKE_STORAGE_KEY);
            if (stored && (THREE_QUALITY_MODES as readonly string[]).includes(stored)) {
                this._mode.set(stored as ThreeQualityMode);
            }
        } catch {
            /* Storage may be blocked; Auto can still measure this session. */
        }
    }

    setMode(mode: ThreeQualityMode): void {
        this._mode.set(mode);
        if (mode === 'auto') this._autoPicked.set(null);
        try {
            localStorage.setItem(STORAGE_KEY, mode);
        } catch {
            /* Storage full/blocked — the choice lasts for this session. */
        }
    }

    recordAuto(quality: ThreeQuality): void {
        if (this._mode() === 'auto') this._autoPicked.set(quality);
    }
}
