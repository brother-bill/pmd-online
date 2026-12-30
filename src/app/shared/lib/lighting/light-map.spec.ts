import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import {
    colourOf,
    lightFalloff,
    lightLuma,
    lightMapAmbient,
    lightMapAt,
    lightMapIdle,
    lightMapKey,
    lightMapRedrawDue,
    lightMapStructure,
    nightGlowPresence,
    nightLightPresence,
    presentLights,
    quantiseLevel,
    rgbOf,
} from './light-map';
import type { LightSource } from './light-map';
import { lightingAtMinute } from './lighting-clock';
import { composeLightingTint } from './town-lighting';

/**
 * The light map's maths (square v5, owner 2026-10-23): what one texel holds,
 * so "my character getting lit up as I walk near the light" is a number a
 * spec can pin.
 */

const night = lightingAtMinute(23 * 60);
const lamp: LightSource = { id: 'lamp', x: 100.5, y: 100.5, radius: 56, colour: 0xffd27f, level: 1, strength: BALANCE.lightMap.lampStrength };

describe('the ambient', () => {
    it('is the town\'s tint for the hour, its actors\' grade and its painting\'s violet: white by day, the shipped night by night', () => {
        expect(lightMapAmbient(lightingAtMinute(10 * 60))).toBe(0xffffff);
        expect(night.duskMix).toBe(1);
        // What TownLighting multiplied a Pokémon by at this hour, times the
        // violet its dusk bake laid on the painting.
        const actor = rgbOf(composeLightingTint(night.tint, BALANCE.lighting.grade.actorTint));
        const [vr, vg, vb] = BALANCE.lighting.grade.violetMultiply;
        const ambient = rgbOf(lightMapAmbient(night));
        expect(ambient.r).toBeCloseTo(actor.r * vr, 2);
        expect(ambient.g).toBeCloseTo(actor.g * vg, 2);
        expect(ambient.b).toBeCloseTo(actor.b * vb, 2);
        // Night reads blue: blue the strongest channel, and well under half lit.
        expect(ambient.b).toBeGreaterThan(ambient.g);
        expect(lightLuma(ambient)).toBeLessThan(0.4);
    });

    it('always-daytime is a white ambient: the map hides', () => {
        expect(lightMapAmbient(lightingAtMinute(23 * 60, { alwaysDaytime: true }))).toBe(0xffffff);
        expect(lightMapIdle(0xffffff, [{ level: 0 }])).toBe(true);
        expect(lightMapIdle(0xffffff, [{ level: 0.4 }])).toBe(false);
        expect(lightMapIdle(night.tint, [])).toBe(false);
    });
});

describe('lightFalloff', () => {
    it('is 1 at the light, 0 at and past its radius, and never rises with distance', () => {
        expect(lightFalloff(0, 56)).toBe(1);
        expect(lightFalloff(56, 56)).toBe(0);
        expect(lightFalloff(90, 56)).toBe(0);
        let last = 1;
        for (let d = 0; d < 56; d += 0.5) {
            const f = lightFalloff(d, 56);
            expect(f).toBeLessThanOrEqual(last);
            last = f;
        }
    });

    it('fades evenly from the middle when soft: half at half the way, and flat at both ends', () => {
        expect(lightFalloff(0, 100, true)).toBe(1);
        expect(lightFalloff(50, 100, true)).toBeCloseTo(0.5, 5);
        expect(lightFalloff(100, 100, true)).toBe(0);
        expect(lightFalloff(98, 100, true)).toBeLessThan(0.002);
        expect(lightFalloff(2, 100, true)).toBeGreaterThan(0.998);
    });

    it('is smooth: no flat bands, and no step between neighbouring texels a ring could show', () => {
        // The pool used to be eight flat bands (1/8 jumps), which drew rings
        // round every lamp (owner, 2026-10-24). Now every texel outward is
        // darker than the last, by under half a band's step.
        const r = 54;
        let last = lightFalloff(0.5, r);
        let biggest = 0;
        for (let d = 1.5; d < r; d += 1) {
            const f = lightFalloff(d, r);
            expect(f).toBeLessThan(last);
            biggest = Math.max(biggest, last - f);
            last = f;
        }
        expect(biggest).toBeLessThan(1 / 16);
        // …the baked stamp's 8-bit alpha takes a distinct value on nearly
        // every texel out to the rim: one gradient, not a staircase…
        const alphas = new Set<number>();
        for (let d = 0.5; d < r; d += 1) alphas.add(Math.round(lightFalloff(d, r) * BALANCE.lightMap.lampStrength * 255));
        expect(alphas.size).toBeGreaterThan(r * 0.75);
        // …and the rim eases out rather than ending on a last step.
        expect(lightFalloff(r - 1, r)).toBeLessThan(0.01);
    });

    it('lights as much ground as the banded pool did, at the same radius', () => {
        // The area integral of the old eight bands (ceil of the 0.85 power
        // curve) against the smooth curve: within 2%.
        const r = 54;
        const banded = (d: number) => Math.ceil((1 - d / r) ** 0.85 * 8) / 8;
        let old = 0;
        let now = 0;
        for (let d = 0.25; d < r; d += 0.5) {
            old += banded(d) * d;
            now += lightFalloff(d, r) * d;
        }
        expect(Math.abs(now / old - 1)).toBeLessThan(0.02);
        expect(lightFalloff(r, r)).toBe(0);
    });

    it('a zero or broken radius lights nothing', () => {
        expect(lightFalloff(0, 0)).toBe(0);
        expect(lightFalloff(0, Number.NaN)).toBe(0);
    });
});

describe('lightMapAt', () => {
    it('is the ambient where no light reaches', () => {
        expect(colourOf(lightMapAt(400, 400, night.tint, [lamp]))).toBe(night.tint);
    });

    it('under a lamp at night a walker is lit: much brighter than the street, warm, held at the day art', () => {
        const under = lightMapAt(100, 100, night.tint, [lamp]);
        const street = lightMapAt(400, 400, night.tint, [lamp]);
        expect(lightLuma(under)).toBeGreaterThan(lightLuma(street) * 1.4);
        // Warm: the lamp's colour, not the night's blue washed white.
        expect(under.r).toBeGreaterThan(0.9);
        expect(under.r).toBeGreaterThan(under.g);
        expect(under.g).toBeGreaterThan(under.b);
        for (const channel of [under.r, under.g, under.b]) expect(channel).toBeLessThanOrEqual(1);
    });

    it('brightens step by step walking in toward the lamp', () => {
        const lumas = [60, 45, 30, 15, 0].map(d => lightLuma(lightMapAt(100 + d, 100, night.tint, [lamp])));
        for (let i = 1; i < lumas.length; i++) expect(lumas[i]).toBeGreaterThanOrEqual(lumas[i - 1]);
        expect(lumas.at(-1)).toBeGreaterThan(lumas[0]);
    });

    it('a light at level 0 adds nothing; a second light over the first lights more', () => {
        expect(lightMapAt(100, 100, night.tint, [{ ...lamp, level: 0 }])).toEqual(rgbOf(night.tint));
        const one = lightMapAt(130, 100, 0x202020, [lamp]);
        const two = lightMapAt(130, 100, 0x202020, [lamp, { ...lamp, id: 'b', x: 160.5 }]);
        expect(two.g).toBeGreaterThan(one.g);
    });
});

describe('redraws', () => {
    it('a steady light keys the same frame to frame; a changed level or ambient does not', () => {
        const a = lightMapKey(night.tint, [{ level: 1 }, { level: 0.5 }]);
        expect(lightMapKey(night.tint, [{ level: 1.0001 }, { level: 0.5 }])).toBe(a);
        expect(lightMapKey(night.tint, [{ level: 0.8 }, { level: 0.5 }])).not.toBe(a);
        expect(lightMapKey(0xffffff, [{ level: 1 }, { level: 0.5 }])).not.toBe(a);
    });

    it('a breathing radius redraws too (a quarter pixel is a new map), a steady one does not', () => {
        const a = lightMapKey(night.tint, [{ level: 1, radius: 54 }]);
        expect(lightMapKey(night.tint, [{ level: 1, radius: 54.05 }])).toBe(a);
        expect(lightMapKey(night.tint, [{ level: 1, radius: 54.5 }])).not.toBe(a);
    });

    it('a light carried somewhere new redraws; one that stays on its pixel does not', () => {
        const a = lightMapKey(night.tint, [{ level: 1, radius: 76, x: 476, y: 340 }]);
        expect(lightMapKey(night.tint, [{ level: 1, radius: 76, x: 476.2, y: 340 }])).toBe(a);
        expect(lightMapKey(night.tint, [{ level: 1, radius: 76, x: 480, y: 340 }])).not.toBe(a);
    });

    it('the level grid is fine enough for a ±4% flame to move smoothly (dozens of steps, not four)', () => {
        const amount = BALANCE.lampLights.flickerAmount;
        expect((2 * amount) / BALANCE.lightMap.levelStep).toBeGreaterThan(16);
    });

    it('quantises a level to the redraw grid', () => {
        expect(quantiseLevel(0)).toBe(0);
        expect(quantiseLevel(-1)).toBe(0);
        expect(quantiseLevel(Number.NaN)).toBe(0);
        expect(quantiseLevel(0.5)).toBeCloseTo(0.5, 9);
    });

    it('a flame\'s flicker waits out flickerRedrawMs; a lamp coming on, or the ambient moving, never waits', () => {
        const state = (levels: number[], ambient = night.tint) => ({
            key: lightMapKey(ambient, levels.map(level => ({ level }))),
            structure: lightMapStructure(ambient, levels.map(level => ({ level }))),
        });
        const min = BALANCE.lightMap.flickerRedrawMs;
        const last = { ...state([1, 0]), at: 1000 };
        expect(lightMapRedrawDue(null, state([1, 0]), 0)).toBe(true);
        expect(lightMapRedrawDue(last, state([1, 0]), 5000)).toBe(false);
        // flicker: due only once the interval has passed
        expect(lightMapRedrawDue(last, state([0.9, 0]), 1000 + min - 1)).toBe(false);
        expect(lightMapRedrawDue(last, state([0.9, 0]), 1000 + min)).toBe(true);
        // the second lamp lights, or dusk moves the ambient: at once
        expect(lightMapRedrawDue(last, state([1, 0.1]), 1001)).toBe(true);
        expect(lightMapRedrawDue(last, state([1, 0], 0x808080), 1001)).toBe(true);
    });
});

describe('presence: the lights come in with the dark and go with it (owner playtest 2026-11-22)', () => {
    const { fromDusk, toDusk, glowFloor } = BALANCE.lightMap.presence;

    it('lets nothing through by day, everything by night, and rises without a step between', () => {
        expect(nightLightPresence(0)).toBe(0);
        expect(nightLightPresence(fromDusk)).toBe(0);
        expect(nightLightPresence(toDusk)).toBe(1);
        expect(nightLightPresence(1)).toBe(1);
        expect(nightLightPresence(Number.NaN)).toBe(0);
        let last = 0;
        for (let i = 0; i <= 200; i++) {
            const next = nightLightPresence(i / 200);
            expect(next).toBeGreaterThanOrEqual(last);
            // A smooth rise: no hundredth of the dusk moves it by a tenth.
            expect(next - last).toBeLessThan(0.1);
            last = next;
        }
    });

    it('holds a lamp that catches early to a faint pool: the first lamps light at under a third of their pool', () => {
        expect(nightLightPresence(BALANCE.lampLights.onDusk.from)).toBeLessThan(1 / 3);
        // ...and every lamp is lit before the pools are whole.
        expect(BALANCE.lampLights.onDusk.to).toBeLessThan(toDusk);
    });

    it('shows a flame at its floor or more in any twilight', () => {
        expect(nightGlowPresence(0)).toBe(glowFloor);
        expect(nightGlowPresence(1)).toBe(1);
        expect(nightGlowPresence(0.6)).toBeGreaterThan(glowFloor);
    });

    it('scales each light\'s level and nothing else', () => {
        const [half] = presentLights([lamp], (fromDusk + toDusk) / 2);
        expect(half).toEqual({ ...lamp, level: lamp.level * nightLightPresence((fromDusk + toDusk) / 2) });
        expect(presentLights([lamp], 1)[0]).toEqual(lamp);
    });

    it('at night the map is what it was: a lamp\'s texel under full presence is the shipped one', () => {
        const at = night.duskMix;
        expect(at).toBe(1);
        expect(lightMapAt(lamp.x, lamp.y, lightMapAmbient(night), presentLights([lamp], at)))
            .toEqual(lightMapAt(lamp.x, lamp.y, lightMapAmbient(night), [lamp]));
    });
});
