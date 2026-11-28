import { describe, expect, it } from 'vitest';

import {
    BLOOM_FINITE_MAX, BLOOM_HIGH_PASS_FRAGMENT, BLOOM_HIGH_PASS_UNIFORMS, BLOOM_MAX_UNIFORM, BLOOM_PREFILTER_GLSL, bloomPrefilterColor, type BloomRgb,
} from './bloom-prefilter';

/**
 * What the stage sets' bloom reads, made safe (owner capture 2026-11-27: a
 * white orb for one frame, up to 600 px wide, wherever one pixel of the
 * half-float target was far too bright). Free of three.js: the arithmetic
 * on the CPU, and the shader's source held to the same three steps.
 */

const MAX = 4;
const luma = ([r, g, b]: BloomRgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

describe('bloomPrefilterColor', () => {
    it('leaves every color at or under the cap exactly as it is: the fire, the glitter, a lit wall', () => {
        const colors: BloomRgb[] = [[0, 0, 0], [0.2, 0.5, 0.1], [1.25, 0.625, 0.1], [2, 0.9, 0.16], [2.4, 2.4, 2.4], [4, 4, 4]];
        for (const color of colors) expect(bloomPrefilterColor(color, MAX)).toEqual([...color]);
    });

    it('holds a pixel over the cap to the cap, its hue kept', () => {
        for (const color of [[900, 1400, 300], [40, 2, 0.5], [0, 0, 60], [BLOOM_FINITE_MAX, BLOOM_FINITE_MAX, BLOOM_FINITE_MAX]] as BloomRgb[]) {
            const out = bloomPrefilterColor(color, MAX);
            expect(luma(out)).toBeCloseTo(MAX, 6);
            // The channels keep their ratios: the same hue, dimmer.
            const k = out[2] / color[2];
            expect(out[0]).toBeCloseTo(color[0] * k, 6);
            expect(out[1]).toBeCloseTo(color[1] * k, 6);
        }
    });

    it('blooms nothing from a texel that is not a finite color: a NaN, an Inf, or past a half float', () => {
        const broken: BloomRgb[] = [
            [NaN, 0.5, 0.5], [0.5, NaN, 0.5], [0.5, 0.5, NaN], [NaN, NaN, NaN],
            [Infinity, 1, 1], [1, 1, -Infinity], [Infinity, NaN, 0],
            [BLOOM_FINITE_MAX * 2, 0, 0], [0, -BLOOM_FINITE_MAX * 2, 0],
        ];
        for (const color of broken) expect(bloomPrefilterColor(color, MAX)).toEqual([0, 0, 0]);
    });

    it('reads no negative light: a channel under 0 is 0, and the rest is kept', () => {
        expect(bloomPrefilterColor([-300, 0.5, 0.25], MAX)).toEqual([0, 0.5, 0.25]);
        expect(bloomPrefilterColor([-1, -1, -1], MAX)).toEqual([0, 0, 0]);
        // Held at 0 BEFORE the luminance is taken: a negative channel never hides a hot one from the cap.
        const out = bloomPrefilterColor([-5000, 50, 0], MAX);
        expect(out[0]).toBe(0);
        expect(luma(out)).toBeCloseTo(MAX, 6);
    });

    it('never returns more than the cap, whatever it is handed', () => {
        const values = [-Infinity, -1e9, -70000, -1, -0, 0, 1e-9, 0.92, 1, 3.99, 4, 4.01, 100, 65504, 65505, 1e9, Infinity, NaN];
        for (const r of values) {
            for (const g of values) {
                for (const b of values) {
                    const out = bloomPrefilterColor([r, g, b], MAX);
                    expect(out.every(channel => Number.isFinite(channel) && channel >= 0)).toBe(true);
                    expect(luma(out)).toBeLessThanOrEqual(MAX + 1e-9);
                }
            }
        }
    });
});

describe('the bloom\'s high pass', () => {
    it('makes the texel safe before it takes its luminance or its threshold', () => {
        const main = BLOOM_HIGH_PASS_FRAGMENT.slice(BLOOM_HIGH_PASS_FRAGMENT.indexOf('void main()'));
        const read = main.indexOf('texture2D(tDiffuse, vUv)');
        const safe = main.indexOf('texel.rgb = pmdBloomSafe(texel.rgb);');
        const lum = main.indexOf('pmdBloomLuma(texel.rgb)');
        const step = main.indexOf('smoothstep(luminosityThreshold, luminosityThreshold + smoothWidth, v)');
        expect(read).toBeGreaterThan(-1);
        expect(safe).toBeGreaterThan(read);
        expect(lum).toBeGreaterThan(safe);
        expect(step).toBeGreaterThan(lum);
        // What reaches the blur is the safe texel, never the raw sample again.
        expect(main.match(/texture2D\(/g)).toHaveLength(1);
        expect(main).toContain('gl_FragColor = mix(outputColor, texel, alpha);');
    });

    it('rejects a NaN and an Inf both ways, drops negative light, then holds the luminance to the cap', () => {
        const body = BLOOM_PREFILTER_GLSL.slice(BLOOM_PREFILTER_GLSL.indexOf('vec3 pmdBloomSafe'));
        const steps = [
            'if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);',
            `if (!(size.r <= ${BLOOM_FINITE_MAX}.0 && size.g <= ${BLOOM_FINITE_MAX}.0 && size.b <= ${BLOOM_FINITE_MAX}.0)) return vec3(0.0);`,
            'c = max(c, vec3(0.0));',
            'float l = pmdBloomLuma(c);',
            `return l > ${BLOOM_MAX_UNIFORM} ? c * (${BLOOM_MAX_UNIFORM} / l) : c;`,
        ];
        let from = 0;
        for (const step of steps) {
            const at = body.indexOf(step, from);
            expect(at, step).toBeGreaterThanOrEqual(from);
            from = at + step.length;
        }
        expect(BLOOM_PREFILTER_GLSL).toContain(`uniform float ${BLOOM_MAX_UNIFORM};`);
        expect(BLOOM_PREFILTER_GLSL).toContain('dot(c, vec3(0.2126, 0.7152, 0.0722))');
    });

    it('declares every uniform of three\'s high pass it still reads, and its own', () => {
        for (const name of [...BLOOM_HIGH_PASS_UNIFORMS, BLOOM_MAX_UNIFORM]) {
            expect(BLOOM_HIGH_PASS_FRAGMENT, name).toMatch(new RegExp(`uniform \\w+ ${name};`));
        }
        expect(BLOOM_HIGH_PASS_FRAGMENT).toContain('varying vec2 vUv;');
    });
});
