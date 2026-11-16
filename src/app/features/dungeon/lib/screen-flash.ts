import { BALANCE } from '../../../shared/config/balance.config';

export type ScreenFlashPreset = keyof typeof BALANCE.screenFlash;

/** The narrow camera interface lets specs verify the reduced-motion guard. */
export interface FlashableCamera {
    flash(duration?: number, red?: number, green?: number, blue?: number): unknown;
}

/** Full-screen flashes are suppressed when the player requests less motion. */
export function applyScreenFlash(
    camera: FlashableCamera | undefined | null,
    preset: ScreenFlashPreset,
    reducedMotion: boolean,
): boolean {
    const durationMs = BALANCE.screenFlash[preset];
    if (reducedMotion || !durationMs || !camera) return false;
    camera.flash(durationMs, 255, 255, 255);
    return true;
}
