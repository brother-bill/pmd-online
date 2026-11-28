import { describe, expect, it, vi } from 'vitest';
import { applyScreenFlash, type ScreenFlashPreset } from './screen-flash';
import { BALANCE } from '../../config/balance.config';
import { whiteFlashShape } from './white-flash-curve';
import type { WhiteFlashCamera } from './white-flash';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

const PRESETS = Object.keys(BALANCE.screenFlash) as ScreenFlashPreset[];

/** A camera whose flash starts running when asked (`white-flash.spec.ts` drives Phaser's real one). */
function camera() {
    const flashEffect = { alpha: 1, progress: 0, isRunning: false };
    const listeners = { on: vi.fn(), once: vi.fn(), off: vi.fn() };
    const cam = {
        ...listeners,
        scene: { events: { on: vi.fn(), once: vi.fn(), off: vi.fn() } },
        flashEffect,
        fadeEffect: { alpha: 0, progress: 0, isRunning: false, direction: true },
        flash: vi.fn(() => void (flashEffect.isRunning = true)),
        shake: vi.fn(),
    };
    return cam;
}

describe('screen flashes', () => {
    it('play the game\'s one white flash at the preset\'s length, without moving the camera', () => {
        for (const preset of PRESETS) {
            const cam = camera();
            expect(applyScreenFlash(cam as WhiteFlashCamera, preset, false)).toBe(true);
            const shape = whiteFlashShape(BALANCE.screenFlash[preset], false);
            expect(cam.flash).toHaveBeenCalledWith(shape.totalMs, 255, 255, 255, true);
            // Shaped from its first frame: never Phaser's cut to full white.
            expect(cam.flashEffect.alpha).toBe(0);
            expect(cam.shake).not.toHaveBeenCalled();
        }
    });

    it('are the faint wash under reduced motion, on the same timing', () => {
        for (const preset of PRESETS) {
            const cam = camera();
            expect(applyScreenFlash(cam as WhiteFlashCamera, preset, true)).toBe(true);
            expect(cam.flash).toHaveBeenCalledWith(whiteFlashShape(BALANCE.screenFlash[preset], true).totalMs, 255, 255, 255, true);
        }
    });

    it('ignore an unknown preset or a dead camera', () => {
        const cam = camera();
        expect(applyScreenFlash(cam as WhiteFlashCamera, 'nope' as ScreenFlashPreset, false)).toBe(false);
        expect(cam.flash).not.toHaveBeenCalled();
        expect(applyScreenFlash(null, 'explosion', false)).toBe(false);
        expect(applyScreenFlash(undefined, 'explosion', false)).toBe(false);
    });
});
