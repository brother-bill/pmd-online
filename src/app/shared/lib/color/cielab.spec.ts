import { describe, expect, it } from 'vitest';

import { deltaE, hexToRgb, labToLch, labToRgb, rgbToHex, rgbToLab, type Rgb } from './cielab';

describe('cielab', () => {
    it('puts white at L 100 and black at L 0, both neutral', () => {
        const white = rgbToLab([255, 255, 255]);
        expect(white.L).toBeCloseTo(100, 1);
        expect(Math.hypot(white.a, white.b)).toBeLessThan(0.05);
        expect(rgbToLab([0, 0, 0])).toEqual({ L: 0, a: 0, b: 0 });
    });

    it('matches the published Lab of sRGB red, (53.24, 80.09, 67.20)', () => {
        const red = rgbToLab([255, 0, 0]);
        expect(red.L).toBeCloseTo(53.24, 1);
        expect(red.a).toBeCloseTo(80.09, 0);
        expect(red.b).toBeCloseTo(67.2, 0);
    });

    it.each<[Rgb]>([[[0, 0, 0]], [[255, 255, 255]], [[128, 64, 32]], [[12, 200, 90]], [[99, 99, 99]], [[250, 220, 5]]])(
        'round-trips %j through Lab',
        rgb => {
            expect(labToRgb(rgbToLab(rgb))).toEqual(rgb);
        },
    );

    it('measures CIE76 as the straight line in Lab', () => {
        expect(deltaE({ L: 50, a: 0, b: 0 }, { L: 53, a: 4, b: 0 })).toBeCloseTo(5);
    });

    it('reads hue from +a toward +b, wrapped into 0 to 360', () => {
        expect(labToLch({ L: 50, a: 0, b: 10 }).h).toBeCloseTo(90);
        expect(labToLch({ L: 50, a: 0, b: -10 }).h).toBeCloseTo(270);
        expect(labToLch({ L: 50, a: 3, b: 4 }).C).toBeCloseTo(5);
    });

    it('writes hex in lower case, two digits a channel', () => {
        expect(rgbToHex([255, 10, 0])).toBe('#ff0a00');
    });

    it('reads hex back in either case, and refuses anything that is not #rrggbb', () => {
        expect(hexToRgb('#ff0a00')).toEqual([255, 10, 0]);
        expect(hexToRgb('#A56240')).toEqual([165, 98, 64]);
        expect(rgbToHex(hexToRgb('#513126'))).toBe('#513126');
        for (const bad of ['ff0a00', '#f0a', '#ff0a0g', '#ff0a0000']) expect(() => hexToRgb(bad)).toThrow();
    });
});
