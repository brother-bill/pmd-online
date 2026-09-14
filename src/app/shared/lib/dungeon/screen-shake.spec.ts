import { describe, expect, it, vi } from 'vitest';
import {
    applyScreenShake,
    shakeSpecFor,
    type ScreenShakePreset,
    type ShakeableCamera,
} from './screen-shake';
import { BALANCE } from '../../config/balance.config';

function fakeCamera() {
    return { shake: vi.fn(), flash: vi.fn() } satisfies ShakeableCamera;
}

const PRESETS = Object.keys(BALANCE.screenShake) as ScreenShakePreset[];

describe('screen shake (doc 30 §1.7)', () => {
    it('has a spec for every preset, with sane bounds', () => {
        for (const preset of PRESETS) {
            const spec = shakeSpecFor(preset, false)!;
            expect(spec.durationMs).toBeGreaterThan(0);
            expect(spec.intensity).toBeGreaterThan(0);
            // The camera shows the whole dungeon at zoom 5 — anything past
            // this stops reading as impact and starts reading as a fault.
            expect(spec.intensity).toBeLessThanOrEqual(0.02);
        }
    });

    it('shakes, and flashes only where the preset asks for one', () => {
        const camera = fakeCamera();
        expect(applyScreenShake(camera, 'crit', false)).toBe(true);
        expect(camera.shake).toHaveBeenCalledWith(
            BALANCE.screenShake.crit.durationMs,
            BALANCE.screenShake.crit.intensity,
        );
        expect(camera.flash).not.toHaveBeenCalled();

        const housed = fakeCamera();
        applyScreenShake(housed, 'monsterHouse', false);
        expect(housed.flash).toHaveBeenCalledWith(
            BALANCE.screenShake.monsterHouse.flashMs,
            255,
            255,
            255,
        );
    });

    describe('reduced motion (WCAG 2.2 SC 2.3.3)', () => {
        it('suppresses every preset outright', () => {
            for (const preset of PRESETS) {
                expect(shakeSpecFor(preset, true)).toBeNull();
            }
        });

        it('touches the camera for neither the shake NOR the flash', () => {
            for (const preset of PRESETS) {
                const camera = fakeCamera();
                expect(applyScreenShake(camera, preset, true)).toBe(false);
                expect(camera.shake).not.toHaveBeenCalled();
                expect(camera.flash).not.toHaveBeenCalled();
            }
        });
    });

    it('degrades to a still screen for an unknown preset or a dead camera', () => {
        expect(shakeSpecFor('nope' as ScreenShakePreset, false)).toBeNull();
        expect(applyScreenShake(null, 'crit', false)).toBe(false);
        expect(applyScreenShake(undefined, 'crit', false)).toBe(false);
    });
});
