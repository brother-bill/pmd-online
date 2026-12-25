import { BALANCE } from '../../../shared/config/balance.config';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import {
    CROWD_ANIMATED_SHARE,
    CROWD_FANS,
    CROWD_LEGENDS,
    CROWD_SPECIES,
    cheerHop,
    crowdCast,
    crowdSeats,
    crowdSeed,
    crowdSheetKey,
    crowdTraits,
    liftShape,
    rippleDelayMs,
    type CrowdSeat,
} from './colosseum-crowd-plan';
import { arenaLayout, crowdSlots } from './colosseum-layout';

const spacing = BALANCE.colosseumPresenter.crowdSpacingPx;
/** The opener's pit and the Finale's. */
const opener = arenaLayout(BALANCE.colosseum.ladder[0]!.pit[0], BALANCE.colosseum.ladder[0]!.pit[1]);
const finale = arenaLayout(34, 20);
const stands = ['north', 'south', 'west', 'east'] as const;

describe('crowdSeats: half the bowl, the front tiers first', () => {
    for (const [name, layout] of [['opener', opener], ['Finale', finale]] as const) {
        it(`fills half of every stand of the ${name} bowl`, () => {
            const seats = crowdSeats(layout, spacing);
            for (const stand of stands) {
                const packed = layout.strips.filter(s => s.stand === stand).reduce((n, s) => n + crowdSlots(s, spacing).length, 0);
                const here = seats.filter(s => s.stand === stand).length;
                expect(Math.abs(here - packed / 2), stand).toBeLessThanOrEqual(1);
            }
        });

        it(`keeps the ${name}'s front tiers packed and thins out toward the back`, () => {
            const seats = crowdSeats(layout, spacing);
            for (const stand of stands) {
                const fill = layout.strips
                    .filter(s => s.stand === stand)
                    .sort((a, b) => a.row - b.row)
                    .map(strip => seats.filter(s => s.stand === stand && s.row === strip.row).length / Math.max(1, crowdSlots(strip, spacing).length));
                expect(fill[0], `${stand} front tier`).toBe(1);
                expect(fill[1], `${stand} second tier`).toBe(1);
                for (let i = 1; i < fill.length; i++) expect(fill[i]!).toBeLessThanOrEqual(fill[i - 1]!);
            }
        });
    }

    it('seats only places crowdSlots packs, back to front, the same every build', () => {
        const seats = crowdSeats(finale, spacing);
        const packed = new Set(finale.strips.flatMap(strip => crowdSlots(strip, spacing).map(s => `${s.x},${s.y},${s.pick}`)));
        for (const s of seats) expect(packed.has(`${s.x},${s.y},${s.pick}`)).toBe(true);
        for (let i = 1; i < seats.length; i++) expect(seats[i]!.y).toBeGreaterThanOrEqual(seats[i - 1]!.y);
        expect(crowdSeats(finale, spacing)).toEqual(seats);
    });

    it('halves the Finale bowl from well over a thousand to six or seven hundred', () => {
        const n = crowdSeats(finale, spacing).length;
        expect(n).toBeGreaterThan(550);
        expect(n).toBeLessThan(750);
    });
});

describe('crowdTraits: a still frame and a smooth bob for most', () => {
    const traits = Array.from({ length: 4000 }, (_, i) => crowdTraits(i));
    const share = (f: (t: (typeof traits)[number]) => boolean) => traits.filter(f).length / traits.length;

    it('mostly bobs or hops, a few breathe, stand tall or sit low', () => {
        expect(share(t => t.temper === 'bob')).toBeGreaterThan(0.44);
        expect(share(t => t.temper === 'hop')).toBeGreaterThan(0.17);
        expect(share(t => t.temper === 'breathe')).toBeGreaterThan(0.1);
        expect(share(t => t.temper === 'stand')).toBeGreaterThan(0.05);
        expect(share(t => t.temper === 'sit')).toBeGreaterThan(0.03);
    });

    it('plays a real Idle loop on a small share only', () => {
        expect(Math.abs(share(t => t.animated) - CROWD_ANIMATED_SHARE)).toBeLessThan(0.02);
    });

    it('gives no two neighbours the same pace or phase', () => {
        expect(new Set(traits.slice(0, 50).map(t => Math.round(t.periodMs))).size).toBeGreaterThan(40);
        expect(new Set(traits.slice(0, 50).map(t => t.phase.toFixed(3))).size).toBeGreaterThan(45);
        for (const t of traits) {
            expect(t.amp).toBeGreaterThanOrEqual(0);
            expect(t.amp).toBeLessThanOrEqual(3);
            expect(t.periodMs).toBeGreaterThanOrEqual(500);
            expect(t.frameMs).toBeGreaterThanOrEqual(120);
        }
        expect(crowdTraits(77)).toEqual(crowdTraits(77));
    });

    it('rises and falls smoothly: on the seat at the ends, at the top half way', () => {
        for (const temper of ['bob', 'hop'] as const) {
            expect(liftShape(temper, 0)).toBeCloseTo(0);
            expect(liftShape(temper, 0.5)).toBeCloseTo(1);
            expect(liftShape(temper, 1)).toBeCloseTo(0);
            // No step bigger than a sixtieth of a period's worth of motion allows.
            for (let i = 0; i < 60; i++) expect(Math.abs(liftShape(temper, (i + 1) / 60) - liftShape(temper, i / 60))).toBeLessThan(0.07);
        }
    });
});

describe('cheerHop: a ripple from the action, a bigger hop for a bigger moment', () => {
    const t = crowdTraits(5);

    it('reaches a body later the farther it is, either way', () => {
        expect(rippleDelayMs(0)).toBe(0);
        expect(rippleDelayMs(90)).toBe(rippleDelayMs(-90));
        expect(cheerHop(t, 400, 'north', 0.5, 100).delayMs).toBeGreaterThan(cheerHop(t, 200, 'north', 0.5, 100).delayMs);
    });

    it('hops higher than any resting bob, and higher still for a big moment', () => {
        const small = cheerHop(t, 0, 'north', 0.3).amp;
        const big = cheerHop(t, 0, 'north', 1).amp;
        expect(big).toBeGreaterThan(small);
        for (let i = 0; i < 200; i++) expect(cheerHop(crowdTraits(i), 0, 'south', 0.6).amp).toBeGreaterThanOrEqual(1.5);
        expect(cheerHop(t, 0, 'north', 1).amp).toBeGreaterThan(Math.max(...Array.from({ length: 200 }, (_, i) => crowdTraits(i).amp)));
    });
});

describe('crowdCast: shinies and legends, seeded per bout', () => {
    const seats = crowdSeats(finale, spacing);
    const casts = Array.from({ length: 200 }, (_, i) => crowdCast(seats, crowdSeed(`bout-${i}`, finale.pit)));

    it('is the same crowd for the same bout, and a different one for another', () => {
        expect(crowdCast(seats, 1234)).toEqual(crowdCast(seats, 1234));
        const guests = (seed: number) => crowdCast(seats, seed).bodies.filter(b => b.shiny || b.legend).map(b => `${b.pick}:${b.species}`);
        expect(guests(1)).not.toEqual(guests(2));
    });

    it('keeps every seat\'s common species from bout to bout (the stands do not reshuffle)', () => {
        const a = new Map(casts[0]!.bodies.filter(b => !b.legend).map(b => [b.pick, b.species]));
        for (const b of casts[1]!.bodies) if (!b.legend && a.has(b.pick)) expect(b.species).toBe(a.get(b.pick));
    });

    it('dresses an occasional body in its shiny coat', () => {
        const shiny = casts.reduce((n, c) => n + c.bodies.filter(b => b.shiny).length, 0) / casts.reduce((n, c) => n + c.bodies.length, 0);
        expect(shiny).toBeGreaterThan(0.01);
        expect(shiny).toBeLessThan(0.06);
        expect(casts.every(c => c.bodies.some(b => b.shiny))).toBe(true);
    });

    it('seats a legend or two in most bouts, a front seat of the north stand (never under the scoreboard), its elbows clear', () => {
        const counts = casts.map(c => c.bodies.filter(b => b.legend).length);
        const mean = counts.reduce((a, b) => a + b, 0) / counts.length;
        expect(mean).toBeGreaterThan(0.8);
        expect(mean).toBeLessThan(1.5);
        expect(Math.max(...counts)).toBeLessThanOrEqual(2);
        for (const c of casts) {
            for (const l of c.bodies.filter(b => b.legend)) {
                expect(CROWD_LEGENDS as readonly string[]).toContain(l.species);
                expect(l.row).toBeLessThan(2);
                expect(l.stand).toBe('north');
                expect(l.traits.animated).toBe(true);
                const elbow = c.bodies.filter(b => b !== l && b.stand === l.stand && b.row === l.row && Math.abs(b.x - l.x) <= 15);
                expect(elbow).toEqual([]);
            }
        }
    });

    it('brings one more legend to the Finale', () => {
        const legends = (finale: boolean) =>
            casts.reduce((n, _, i) => n + crowdCast(seats, i * 7919, { finale }).bodies.filter(b => b.legend).length, 0);
        expect(legends(true) - legends(false)).toBeGreaterThan(casts.length * 0.8);
    });

    it('lists every sheet its bodies wear, the commons first', () => {
        for (const c of casts.slice(0, 20)) {
            const keys = new Set(c.sheets.map(crowdSheetKey));
            for (const b of c.bodies) expect(keys.has(crowdSheetKey(b))).toBe(true);
            expect(c.sheets.slice(0, CROWD_SPECIES.length).map(n => n.species)).toEqual([...CROWD_SPECIES]);
        }
    });

    it('casts from a bowl of any size, even an empty one', () => {
        expect(crowdCast([], 9).bodies).toEqual([]);
        const few: CrowdSeat[] = seats.slice(0, 3);
        expect(crowdCast(few, 9).bodies.length).toBeLessThanOrEqual(3);
    });
});

describe('crowdCast: the starter\'s fans', () => {
    const fans = { species: 'Riolu' };
    for (const [name, layout, final] of [['opener', opener, false], ['Finale', finale, true]] as const) {
        const seats = crowdSeats(layout, spacing);
        const pairs = Array.from({ length: 60 }, (_, i) => {
            const seed = crowdSeed(`bout-${i}`, layout.pit);
            return { plain: crowdCast(seats, seed, { finale: final }), cast: crowdCast(seats, seed, { finale: final, fans }) };
        });

        it(`seats a block of them in the ${name}'s north front tier`, () => {
            for (const { cast } of pairs) {
                const block = cast.bodies.filter(b => b.species === 'Riolu').sort((a, b) => a.x - b.x);
                expect(block).toHaveLength(CROWD_FANS);
                for (const b of block) expect(b).toMatchObject({ stand: 'north', row: 0, shiny: false, legend: false });
                for (let i = 1; i < block.length; i++) expect(block[i]!.x - block[i - 1]!.x).toBeLessThanOrEqual(20);
            }
        });

        it(`leaves everybody else in the ${name} who they were, legends and their elbow room too`, () => {
            for (const { plain, cast } of pairs) {
                expect(cast.bodies).toHaveLength(plain.bodies.length);
                cast.bodies.forEach((b, i) => {
                    const was = plain.bodies[i]!;
                    if (b.species === 'Riolu') expect(b).toEqual({ ...was, ...fans, shiny: false, legend: false });
                    else expect(b).toEqual(was);
                    if (was.legend) expect(b).toEqual(was);
                });
            }
        });
    }

    it('is exactly the plain cast with no fans', () => {
        const seats = crowdSeats(finale, spacing);
        expect(crowdCast(seats, 1234, { fans: null })).toEqual(crowdCast(seats, 1234));
        expect(crowdCast(seats, 1234).key).toBe(`1234:${seats.length}:${crowdCast(seats, 1234).bodies.length}`);
    });

    it('loads their sheet and changes the key with who they are and their coat (the 3D stands rebuild on it)', () => {
        const seats = crowdSeats(opener, spacing);
        const plans = [null, fans, { ...fans, shiny: true }, { species: 'Gible' }].map(f => crowdCast(seats, 7, { fans: f }));
        expect(new Set(plans.map(p => p.key)).size).toBe(4);
        expect(plans[1]!.sheets.map(crowdSheetKey)).toContain('Riolu');
        expect(plans[2]!.sheets.map(crowdSheetKey)).toContain('Riolu:shiny');
        expect(plans[2]!.bodies.filter(b => b.species === 'Riolu' && b.shiny)).toHaveLength(CROWD_FANS);
    });

    it('takes what seats there are in a tiny bowl', () => {
        const front = crowdSeats(opener, spacing).filter(s => s.stand === 'north' && s.row === 0).slice(0, 3);
        expect(crowdCast([], 9, { fans }).bodies).toEqual([]);
        expect(crowdCast(front, 9, { fans }).bodies.filter(b => !b.legend).every(b => b.species === 'Riolu')).toBe(true);
    });
});

describe('the crowd\'s species', () => {
    it('all have a real sprite (a legend in the stands is never the placeholder)', () => {
        for (const species of [...CROWD_SPECIES, ...CROWD_LEGENDS]) expect(getPMDSpriteInfo(species).hasSprite, species).toBe(true);
    });
});
