import { Injectable, signal } from '@angular/core';

import { normalizeCalibration } from '../../../shared/lib/minigames/rhythm/rhythm-clock';

const STORAGE_KEY = 'pmd:rhythm-calibration';

/**
 * The Stadium's audio-delay calibration (doc 72 §4), per DEVICE: it lives in
 * localStorage, never in the save, because the delay belongs to the speakers
 * or headset in front of the player, not to the player. A phone on Bluetooth
 * and the same account on a desktop want different numbers.
 *
 * Positive = "the music reaches me later than the game thinks": the notes are
 * held back by that much (`heardMs`). Settings → Audio → Rhythm timing.
 */
@Injectable({ providedIn: 'root' })
export class RhythmCalibrationService {
    private readonly _offsetMs = signal(0);
    readonly offsetMs = this._offsetMs.asReadonly();

    constructor() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw !== null) this._offsetMs.set(normalizeCalibration(Number(raw)));
        } catch {
            /* blocked storage: 0, session-only */
        }
    }

    set(value: number): void {
        const next = normalizeCalibration(value);
        this._offsetMs.set(next);
        try {
            if (next === 0) localStorage.removeItem(STORAGE_KEY);
            else localStorage.setItem(STORAGE_KEY, String(next));
        } catch {
            /* storage full/blocked: the value holds for this session */
        }
    }
}
