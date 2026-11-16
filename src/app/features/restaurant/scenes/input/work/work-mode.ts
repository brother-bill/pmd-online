/**
 * The *Work* assist (doc 45 §6.4, §16.2): how the Work button chops.
 *
 * - `alternate` (default): Work grips the knife, then every ↑ / ↓ — or every
 *   further Work press, which alternates by itself — is one stroke.
 * - `hold`: hold Work to chop at R1's rate, exactly as before strokes.
 * - `toggle`: one press starts, the next stops (a switch user's hold).
 *
 * Washing and mopping are always a hold (`toggle` toggles them too). Assists
 * never reduce pay, and alternating's best case is only 1.25× the hold rate,
 * so no choice here is a trap.
 *
 * A device preference, not a save field: it lives in `localStorage` like
 * `pmd:ui-settings`. R8's assists panel writes it with `writeWorkMode`; the
 * input reads it at the start of every service.
 */

export type WorkMode = 'alternate' | 'hold' | 'toggle';

export const WORK_MODES: readonly WorkMode[] = ['alternate', 'hold', 'toggle'];

export const WORK_MODE_STORAGE_KEY = 'pmd:restaurant-work-mode';

function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

/** The player's Work assist; `alternate` when unset or unreadable. */
export function readWorkMode(): WorkMode {
    const raw = storage()?.getItem(WORK_MODE_STORAGE_KEY);
    return (WORK_MODES as readonly string[]).includes(raw ?? '') ? (raw as WorkMode) : 'alternate';
}

export function writeWorkMode(mode: WorkMode): void {
    try {
        storage()?.setItem(WORK_MODE_STORAGE_KEY, mode);
    } catch {
        // A full or blocked store keeps the default; the setting is a convenience.
    }
}
