import { BALANCE } from '../../config/balance.config';
import { whiteFlashShape } from './white-flash-curve';
import { playWhiteFlash, type WhiteFlashCamera } from './white-flash';

export type ScreenFlashPreset = keyof typeof BALANCE.screenFlash;

/**
 * The dungeon's impact flash (an explosion, a sprung Monster House): the
 * game's one white flash (`white-flash.ts`) at the preset's nominal length.
 * Under reduced motion it is the faint wash, never the flash.
 */
export function applyScreenFlash(
    camera: WhiteFlashCamera | undefined | null,
    preset: ScreenFlashPreset,
    reducedMotion: boolean,
): boolean {
    const durationMs = BALANCE.screenFlash[preset];
    if (!durationMs || !camera) return false;
    return playWhiteFlash(camera, whiteFlashShape(durationMs, reducedMotion)) > 0;
}
