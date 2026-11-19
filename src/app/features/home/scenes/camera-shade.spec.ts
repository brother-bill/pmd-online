import { describe, expect, it } from 'vitest';

import { cameraShade } from './camera-shade';

/** A Phaser camera effect's run-time fields (`Fade.js`, `Flash.js`). */
function effect(over: Record<string, unknown> = {}): Record<string, unknown> {
    return { isRunning: false, isComplete: false, alpha: 0, red: 0, green: 0, blue: 0, ...over };
}

describe('cameraShade (gap 7 of the 2026-11-18 parity audit: sleep fades in 3D)', () => {
    it('is null while neither the fade nor the flash covers anything: the frame carries nothing', () => {
        expect(cameraShade({ fadeEffect: effect(), flashEffect: effect() })).toBeNull();
        expect(cameraShade(null)).toBeNull();
        expect(cameraShade({})).toBeNull();
        // A fade-in that has finished holds alpha 0.
        expect(cameraShade({ fadeEffect: effect({ isComplete: true, alpha: 0 }) })).toBeNull();
    });

    it("reads sleep's fade to black as it runs, and holds the black once it has finished (Phaser's rule)", () => {
        expect(cameraShade({ fadeEffect: effect({ isRunning: true, alpha: 0.4 }) })).toEqual({ alpha: 0.4, color: 'rgb(0, 0, 0)' });
        expect(cameraShade({ fadeEffect: effect({ isComplete: true, alpha: 1 }) })).toEqual({ alpha: 1, color: 'rgb(0, 0, 0)' });
    });

    it("reads a story's white fade and a flash in their own colour, the flash only while it runs", () => {
        const white = { red: 255, green: 255, blue: 255 };
        expect(cameraShade({ fadeEffect: effect({ isRunning: true, alpha: 0.5, ...white }) })?.color).toBe('rgb(255, 255, 255)');
        expect(cameraShade({ flashEffect: effect({ isRunning: true, alpha: 0.8, ...white }) })).toEqual({ alpha: 0.8, color: 'rgb(255, 255, 255)' });
        expect(cameraShade({ flashEffect: effect({ isComplete: true, alpha: 0.8, ...white }) })).toBeNull();
    });

    it('lets the stronger of the two win, and clamps what it reads', () => {
        const shade = cameraShade({
            fadeEffect: effect({ isRunning: true, alpha: 0.3 }),
            flashEffect: effect({ isRunning: true, alpha: 0.9, red: 300, green: -4, blue: 128.4 }),
        });
        expect(shade).toEqual({ alpha: 0.9, color: 'rgb(255, 0, 128)' });
        expect(cameraShade({ fadeEffect: effect({ isRunning: true, alpha: 7 }) })?.alpha).toBe(1);
        expect(cameraShade({ fadeEffect: effect({ isRunning: true, alpha: Number.NaN }) })).toBeNull();
    });
});
