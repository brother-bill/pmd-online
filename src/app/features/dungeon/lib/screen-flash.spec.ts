import { describe, expect, it, vi } from 'vitest';
import { applyScreenFlash, type ScreenFlashPreset } from './screen-flash';
import { BALANCE } from '../../../shared/config/balance.config';

const PRESETS = Object.keys(BALANCE.screenFlash) as ScreenFlashPreset[];

describe('screen flashes', () => {
    it('preserves impact flashes without moving the camera', () => {
        for (const preset of PRESETS) {
            const camera = { flash: vi.fn(), shake: vi.fn() };
            expect(applyScreenFlash(camera, preset, false)).toBe(true);
            expect(camera.flash).toHaveBeenCalledWith(BALANCE.screenFlash[preset], 255, 255, 255);
            expect(camera.shake).not.toHaveBeenCalled();
        }
    });

    it('suppresses every flash under reduced motion', () => {
        for (const preset of PRESETS) {
            const camera = { flash: vi.fn() };
            expect(applyScreenFlash(camera, preset, true)).toBe(false);
            expect(camera.flash).not.toHaveBeenCalled();
        }
    });

    it('ignores an unknown preset or a dead camera', () => {
        const camera = { flash: vi.fn() };
        expect(applyScreenFlash(camera, 'nope' as ScreenFlashPreset, false)).toBe(false);
        expect(camera.flash).not.toHaveBeenCalled();
        expect(applyScreenFlash(null, 'explosion', false)).toBe(false);
        expect(applyScreenFlash(undefined, 'explosion', false)).toBe(false);
    });
});
