import { wheelReachesCamera } from './wheel-target';

/**
 * The wheel vs camera rule (owner, playtest 2026-11-03): scrolling the log or
 * Quick Chat must never earn "Your eyes won't pull that far". Only a wheel
 * over the canvas is the camera's.
 */
describe('wheelReachesCamera', () => {
    const canvas = document.createElement('canvas');

    it('a wheel over the canvas is the camera’s (zoom, or the locked refusal)', () => {
        expect(wheelReachesCamera({ target: canvas }, canvas)).toBe(true);
    });

    it('a wheel over the log, Quick Chat or any other DOM surface is not', () => {
        const log = document.createElement('div');
        log.setAttribute('role', 'log');
        expect(wheelReachesCamera({ target: log }, canvas)).toBe(false);
        expect(wheelReachesCamera({ target: document.body }, canvas)).toBe(false);
    });

    it('a wheel with no DOM event behind it keeps the old behaviour', () => {
        expect(wheelReachesCamera(undefined, canvas)).toBe(true);
        expect(wheelReachesCamera({ target: canvas }, null)).toBe(true);
    });
});
