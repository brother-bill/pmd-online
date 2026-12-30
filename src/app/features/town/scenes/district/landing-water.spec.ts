import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LANDING_STREAKS } from './landing-lights';
import { SEA_RECT, SEA_SHEET, drainSea, isSeaSand, seaMoment, seaNightShader, seaShader } from './landing-water';

/** The Landing's sea as a formula (`landing-water.ts`): its rhythm, its gray and the text of its two shaders. */

describe('seaMoment', () => {
    const { loopMs, steps } = BALANCE.landingSea;

    it('goes once through the loop in whole steps, and starts again', () => {
        const moments = Array.from({ length: loopMs }, (_, ms) => seaMoment(ms));
        expect(new Set(moments).size).toBe(steps);
        expect(moments.every((moment, i) => i === 0 || moment >= moments[i - 1])).toBe(true);
        expect(seaMoment(loopMs)).toBe(0);
        expect(seaMoment(loopMs * 7 + 500)).toBe(seaMoment(500));
        expect(seaMoment(-1)).toBe((steps - 1) / steps);
    });

    it('has a still picture on the sheet at the moment the shader stands on', () => {
        expect(SEA_SHEET.stillFrame / SEA_SHEET.frames).toBeCloseTo(BALANCE.landingSea.stillAt, 5);
        expect(SEA_SHEET.y + SEA_SHEET.frameHeight).toBe(SEA_RECT.y + SEA_RECT.h);
    });
});

describe('drainSea', () => {
    it('takes the color out of the water and foam, keeps its light, and leaves the wet sand alone', () => {
        const water = [24, 212, 240, 255];
        const sand = [240, 232, 184, 255];
        const data = new Uint8ClampedArray([...water, ...sand]);
        drainSea(data);
        const [r, g, b] = data;
        expect(r).toBe(g);
        expect(g).toBe(b);
        expect(r).toBe(Math.round(24 * 0.299 + 212 * 0.587 + 240 * 0.114));
        expect([...data.slice(4)]).toEqual(sand);
    });

    it('knows every color of the sea from the sand', () => {
        for (const { colour } of BALANCE.landingSea.bands) expect(isSeaSand(colour >> 16, colour & 255)).toBe(false);
    });
});

describe("the sea's shaders", () => {
    const shaders = [seaShader(), seaNightShader(LANDING_STREAKS)];

    it('spell every number as a float: WebGL 1 has no other', () => {
        for (const source of shaders) {
            expect(source).not.toMatch(/NaN|undefined|Infinity/);
            for (const [call] of source.matchAll(/vec[234]\([^()]*\)/g)) expect(call).not.toMatch(/[(,]\s*-?\d+\s*[,)]/);
        }
    });

    it('carry every band of the depth, and every reflection', () => {
        for (const { from } of BALANCE.landingSea.bands.slice(1)) expect(shaders[0]).toContain(`q >= ${from}.0`);
        for (const [index, { x }] of LANDING_STREAKS.entries()) {
            expect(shaders[1]).toContain(`uLevels[${index}]`);
            expect(shaders[1]).toContain(`vec2(${x}.0`);
        }
    });

    it('drain only the water: the sand returns before the gray', () => {
        expect(shaders[0].indexOf('return;', shaders[0].indexOf('Sand the last wave'))).toBeLessThan(shaders[0].indexOf('uGray);'));
    });
});
