import { NAPE_SPOT, SPOT_BASES, SPOT_SEED_MAX, SPOT_STEP, isSpotSeed, mirrorSpots, spotsOf } from './spot-pattern';

const norm = (v: readonly number[]) => Math.hypot(v[0], v[1], v[2]);
const lonOf = (c: readonly number[]) => Math.atan2(c[0], c[2]);
const latOf = (c: readonly number[]) => Math.asin(c[1]);

describe('spot-pattern', () => {
    it('takes the seeds 1..0xFFFFFFFF and nothing else', () => {
        for (const seed of [1, 2, 0x7fffffff, SPOT_SEED_MAX]) expect(isSpotSeed(seed)).toBe(true);
        for (const seed of [0, -1, 1.5, SPOT_SEED_MAX + 1, Number.NaN, Infinity]) expect(isSpotSeed(seed)).toBe(false);
    });

    it('gives no spots for a seed that is not one (0 is the stock art)', () => {
        expect(spotsOf(0)).toEqual([]);
        expect(spotsOf(-3)).toEqual([]);
    });

    it('gives five spots on the unit sphere, the same for the same seed', () => {
        const spots = spotsOf(0x2c5e91a7);
        expect(spots).toHaveLength(SPOT_BASES.length + 1);
        for (const s of spots) {
            expect(norm(s.c)).toBeCloseTo(1, 12);
            expect(norm(s.e1)).toBeCloseTo(1, 12);
            expect(norm(s.e2)).toBeCloseTo(1, 12);
            expect(s.wobble).toHaveLength(6);
        }
        expect(spotsOf(0x2c5e91a7)).toEqual(spots);
    });

    it("places face spot i from byte i: low nibble across, high nibble down (Gen III's rule)", () => {
        // Byte 0 = 0x00 and 0x0f: spot 0 moves 15 steps across; 0x00 and 0xf0: 15 steps down.
        const base = spotsOf(0x01010100)[0].c;
        const across = spotsOf(0x0101010f)[0].c;
        const down = spotsOf(0x010101f0)[0].c;
        expect(lonOf(across) - lonOf(base)).toBeCloseTo(15 * SPOT_STEP.lon, 9);
        expect(latOf(base) - latOf(down)).toBeCloseTo(15 * SPOT_STEP.lat, 9);
        expect(lonOf(base)).toBeCloseTo(SPOT_BASES[0].lon - 7.5 * SPOT_STEP.lon, 9);
    });

    it('puts the fifth spot on the back of the head', () => {
        for (const seed of [1, 0x12345678, SPOT_SEED_MAX]) {
            const nape = spotsOf(seed)[4];
            expect(nape.c[2]).toBeLessThan(0);
            expect(Math.abs(Math.abs(lonOf(nape.c)) - Math.PI)).toBeLessThanOrEqual(NAPE_SPOT.spreadLon / 2 + 1e-9);
        }
    });

    it('gives different seeds different patterns', () => {
        const centers = (seed: number) => spotsOf(seed).map(s => s.c.map(v => v.toFixed(6)).join()).join('|');
        const seen = new Set([1, 2, 0x100, 0x77777777, SPOT_SEED_MAX, 0x2c5e91a7].map(centers));
        expect(seen.size).toBe(6);
    });

    it('mirrors a pattern in x, and twice is the pattern again', () => {
        const spots = spotsOf(0x0badf00d);
        const mirrored = mirrorSpots(spots);
        mirrored.forEach((m, k) => {
            expect(m.c[0]).toBeCloseTo(-spots[k].c[0], 12);
            expect(m.c[1]).toBe(spots[k].c[1]);
            expect(m.r).toBe(spots[k].r);
        });
        expect(mirrorSpots(mirrored)).toEqual(spots);
    });
});
