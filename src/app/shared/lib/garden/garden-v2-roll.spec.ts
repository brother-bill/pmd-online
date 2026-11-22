import { describe, expect, it } from 'vitest';
import { gameDayStart, hashString, mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { WEEDS_CLOVER_FURNITURE_ID, flowerColour, isWeedsRow } from '../../config/flower-genetics';
import {
    asFlower,
    crossGenes,
    emptyGardenRecord,
    flowerLook,
    recordBlooms,
    rollGarden,
    sanitizeFlowerState,
} from './garden';
import type { FlowerState, GardenRollOptions } from './garden';
import { NO_HELPERS, gardenHelpers } from './garden-tend';
import type { GardenTendMark } from '../../types/records/garden';
import type { PlacedItem, RoomLayout } from '../home-layout/placement';

/**
 * The day roll with garden v2 on (doc 31 §2.4). Three promises:
 *
 *  1. **Off is D4.** Without the v2 options the roll is the same draw for
 *     draw, so every D4 spec and every existing garden stays as it was.
 *  2. **Each bonus does what it says**, checked as a rate over many seeded
 *     plots rather than one lucky draw.
 *  3. **The radiant chain is a chain**: no gold can on a hybrid, no radiant.
 */

const SPRING = '2026-04-10';
const SPRING_NEXT = '2026-04-11';
const WINTER = '2026-01-10';
const WINTER_NEXT = '2026-01-11';

function yard(placed: PlacedItem[]): RoomLayout {
    return { id: 'yard', w: 8, h: 4, placed };
}

function bloom(instanceId: string, x: number, y: number, state: Partial<FlowerState> = {}, furnitureId = 'flowers_town_3'): PlacedItem {
    return { instanceId, furnitureId, x, y, rot: 0, layer: 'floor', state: { genes: '111', stage: 'bloom', ...state } };
}

function roll(room: RoomLayout, from: string, to: string, plotSeed: number, extra: Partial<GardenRollOptions> = {}) {
    return rollGarden({ room, tier: 4, plotSeed, from, to, rain: false, ...extra });
}

function rate(seeds: number, trial: (seed: number) => boolean): number {
    let hits = 0;
    for (let seed = 1; seed <= seeds; seed++) if (trial(seed)) hits++;
    return hits / seeds;
}

describe('v2 off is D4, draw for draw', () => {
    it('rolls the same garden with no v2 options as with every one of them neutral', () => {
        for (let seed = 1; seed <= 200; seed++) {
            const room = yard([
                bloom('a', 2, 1, { wateredDay: SPRING }),
                bloom('b', 3, 1, { wateredDay: SPRING }),
                bloom('c', 6, 2, { wateredDay: '2026-04-08' }),
            ]);
            const plain = rollGarden({ room, tier: 4, plotSeed: seed, from: SPRING, to: SPRING_NEXT });
            const neutral = rollGarden({
                room, tier: 4, plotSeed: seed, from: SPRING, to: SPRING_NEXT, tended: {}, helpers: NO_HELPERS,
            });
            expect(neutral).toEqual(plain);
        }
    });
});

describe('friends, cans, residents and seasons raise the breed chance', () => {
    const pair = (marks?: Record<string, GardenTendMark>) => (seed: number) =>
        roll(yard([bloom('a', 2, 1, { wateredDay: SPRING }), bloom('b', 3, 1, { wateredDay: SPRING })]), SPRING, SPRING_NEXT, seed, {
            tended: marks,
        }).events.some(e => e.kind === 'seeded');

    it('breeds at the base rate untended, and more often when friends watered', () => {
        const base = rate(3000, pair());
        expect(base).toBeGreaterThan(BALANCE.flowerBreedChance - 0.04);
        expect(base).toBeLessThan(BALANCE.flowerBreedChance + 0.04);
        const visited = rate(3000, pair({ a: { day: SPRING, visitors: ['x', 'y'] } }));
        const expected = BALANCE.flowerBreedChance + 2 * BALANCE.gardenV2.visitorBreedBonus;
        expect(visited).toBeGreaterThan(expected - 0.04);
        expect(visited).toBeLessThan(expected + 0.04);
    });

    it('reads the better can from either parent, on that night only', () => {
        const can = rate(3000, pair({ b: { day: SPRING, can: 2 } }));
        expect(can).toBeGreaterThan(BALANCE.flowerBreedChance + BALANCE.gardenV2.wateringCans[2].breedBonus - 0.04);
        const stale = rate(3000, pair({ b: { day: '2026-04-09', can: 2 } }));
        expect(stale).toBeCloseTo(rate(3000, pair()), 5);
    });

    it('lets Bug residents and spring help, and winter hold back', () => {
        const bugs = gardenHelpers([{ species: 'Ledyba', types: ['Bug'] }, { species: 'Butterfree', types: ['Bug'] }]);
        const trial = (from: string, to: string, extra: Partial<GardenRollOptions>) => (seed: number) =>
            roll(yard([bloom('a', 2, 1, { wateredDay: from }), bloom('b', 3, 1, { wateredDay: from })]), from, to, seed, extra)
                .events.some(e => e.kind === 'seeded');
        const plain = rate(3000, trial(SPRING, SPRING_NEXT, {}));
        expect(rate(3000, trial(SPRING, SPRING_NEXT, { helpers: bugs }))).toBeGreaterThan(plain + 0.05);
        expect(rate(3000, trial(SPRING, SPRING_NEXT, { seasons: true }))).toBeGreaterThan(plain + 0.02);
        expect(rate(3000, trial(WINTER, WINTER_NEXT, { seasons: true }))).toBeLessThan(rate(3000, trial(WINTER, WINTER_NEXT, {})) - 0.02);
    });

    it('lets a carried Lucky Charm help a little, and only when it is carried', () => {
        // The same seeds draw the same numbers, so the charm's whole effect is
        // the draws that land in its sliver above the base chance.
        const trial = (luckyCharm: boolean) => (seed: number) =>
            roll(yard([bloom('a', 2, 1, { wateredDay: SPRING }), bloom('b', 3, 1, { wateredDay: SPRING })]), SPRING, SPRING_NEXT, seed, {
                luckyCharm,
            }).events.some(e => e.kind === 'seeded');
        const plain = rate(4000, trial(false));
        const charmed = rate(4000, trial(true));
        const lift = BALANCE.gardenV2.luckyCharmBreedBonus;
        expect(charmed - plain).toBeGreaterThan(lift * 0.5);
        expect(charmed - plain).toBeLessThan(lift * 1.5);
        // Off, it is not there at all: the roll is D4's draw for draw.
        const room = yard([bloom('a', 2, 1, { wateredDay: SPRING }), bloom('b', 3, 1, { wateredDay: SPRING })]);
        expect(roll(room, SPRING, SPRING_NEXT, 9, { luckyCharm: false })).toEqual(roll(room, SPRING, SPRING_NEXT, 9));
    });

    it('never stacks past the cap', () => {
        const all = { a: { day: SPRING, can: 2, visitors: ['x', 'y', 'z'] } };
        const bugs = gardenHelpers([{ species: 'Ledyba', types: ['Bug'] }, { species: 'Scyther', types: ['Bug'] }]);
        const capped = rate(4000, seed =>
            roll(yard([bloom('a', 2, 1, { wateredDay: SPRING }), bloom('b', 3, 1, { wateredDay: SPRING })]), SPRING, SPRING_NEXT, seed, {
                tended: all, helpers: bugs, seasons: true, luckyCharm: true,
            }).events.some(e => e.kind === 'seeded'));
        expect(capped).toBeLessThan(BALANCE.gardenV2.breedChanceCap + 0.04);
    });
});

describe('Grass-type residents water a bed a night', () => {
    const grass = gardenHelpers([{ species: 'Oddish', types: ['Grass'] }]);

    it('waters the thirstiest flower that would not drink, and says who did', () => {
        const room = yard([
            bloom('fresh', 1, 1, { wateredDay: '2026-04-09' }),
            bloom('dry', 4, 1, { wateredDay: '2026-04-08' }),
            bloom('drank', 6, 1, { wateredDay: SPRING }),
        ]);
        const result = roll(room, SPRING, SPRING_NEXT, 3, { helpers: grass });
        const helped = result.events.filter(e => e.kind === 'helped');
        expect(helped.map(e => [e.instanceId, e.by])).toEqual([['dry', 'Oddish']]);
        const dry = result.room.placed.find(p => p.instanceId === 'dry')!;
        expect(asFlower(dry)!.state.wateredDay).toBe(SPRING);
    });

    it('stays in on a rainy night, when everything drank anyway', () => {
        const room = yard([bloom('dry', 4, 1, { wateredDay: '2026-04-08' })]);
        expect(rollGarden({ room, tier: 4, plotSeed: 3, from: SPRING, to: SPRING_NEXT, rain: true, helpers: grass })
            .events.filter(e => e.kind === 'helped')).toEqual([]);
    });

    it('saves a wilt from dying', () => {
        // Three dry days already: without help it dies tonight.
        const room = yard([bloom('w', 4, 1, { stage: 'wilted', wateredDay: '2026-04-07' })]);
        expect(roll(room, SPRING, SPRING_NEXT, 3).events.map(e => e.kind)).toContain('died');
        const saved = roll(room, SPRING, SPRING_NEXT, 3, { helpers: grass });
        expect(saved.events.map(e => e.kind)).not.toContain('died');
        expect(asFlower(saved.room.placed[0])!.state.stage).toBe('bloom');
    });
});

describe('the radiant chain', () => {
    const goldCan = BALANCE.gardenV2.wateringCans.findIndex(can => can.radiant);
    const daisies = (genes = '222') => yard([
        bloom('a', 2, 1, { genes, wateredDay: SPRING }, 'flowers_town_1'),
    ]);

    it('gives radiant seeds only from a hybrid watered with the radiant can', () => {
        let radiant = 0;
        let seeded = 0;
        for (let seed = 1; seed <= 4000; seed++) {
            const result = roll(daisies(), SPRING, SPRING_NEXT, seed, { tended: { a: { day: SPRING, can: goldCan } } });
            for (const event of result.events.filter(e => e.kind === 'seeded')) {
                seeded++;
                if (event.radiant) {
                    radiant++;
                    const child = result.room.placed.find(p => p.instanceId === event.instanceId)!;
                    expect(child.state?.genes).toBe('222+');
                }
            }
        }
        expect(seeded).toBeGreaterThan(0);
        expect(radiant / seeded).toBeGreaterThan(BALANCE.gardenV2.radiantChance - 0.05);
        expect(radiant / seeded).toBeLessThan(BALANCE.gardenV2.radiantChance + 0.05);
    });

    it('is never radiant without the can, or from a genotype that is not the hybrid', () => {
        for (let seed = 1; seed <= 1500; seed++) {
            const noCan = roll(daisies(), SPRING, SPRING_NEXT, seed, { tended: { a: { day: SPRING, can: 1 } } });
            const notHybrid = roll(daisies('221'), SPRING, SPRING_NEXT, seed, { tended: { a: { day: SPRING, can: goldCan } } });
            expect([...noCan.events, ...notHybrid.events].some(e => e.radiant)).toBe(false);
        }
    });

    it('keeps the mark on a clone, and names a radiant bloom when it opens', () => {
        let cloned = 0;
        for (let seed = 1; seed <= 400; seed++) {
            const result = roll(daisies('222+'), SPRING, SPRING_NEXT, seed);
            for (const event of result.events.filter(e => e.kind === 'seeded')) {
                cloned++;
                expect(event.radiant).toBe(true);
            }
        }
        expect(cloned).toBeGreaterThan(0);
        // #4607: a bud planted the instant SPRING began opens at the next boundary.
        const plantedAt = gameDayStart(SPRING)!.getTime();
        const bud = yard([bloom('r', 2, 1, { genes: '222+', stage: 'bud', wateredDay: SPRING, plantedAt }, 'flowers_town_1')]);
        const opened = roll(bud, SPRING, SPRING_NEXT, 1).events.find(e => e.kind === 'bloomed');
        expect(opened).toMatchObject({ colour: 'gold', radiant: true });
    });

    it('carries the mark through the clamp and the look, and never into a cross', () => {
        expect(sanitizeFlowerState({ genes: '222+', stage: 'bloom' }, 'flowers_town_1')?.genes).toBe('222+');
        for (const bad of ['222++', '2220', '+222', '22+', '333+']) {
            expect(sanitizeFlowerState({ genes: bad, stage: 'bloom' }, 'flowers_town_1'), bad).toBeNull();
        }
        const look = flowerLook(bloom('r', 2, 1, { genes: '222+' }, 'flowers_town_1'), SPRING);
        expect(look).toMatchObject({ colour: 'gold', radiant: true });
        expect(flowerLook(bloom('p', 2, 1, { genes: '222' }, 'flowers_town_1'), SPRING)?.radiant).toBe(false);
        expect(flowerColour('daisy', '222+')).toBe('gold');
        const rng = mulberry32(hashString('cross'));
        for (let i = 0; i < 50; i++) expect(crossGenes('222+', '222+', rng)).toBe('222');
    });

    it('pays radiant tickets once per species, beside the colour Ledger', () => {
        const first = recordBlooms(emptyGardenRecord(), [{ species: 'daisy', colour: 'gold', radiant: true }], SPRING);
        expect(first.firstRadiant).toEqual(['daisy']);
        expect(first.rec.radiant).toEqual({ daisy: SPRING });
        expect(first.tickets).toBe(BALANCE.gardenV2.radiantTickets + BALANCE.flowerHybridTickets);
        const again = recordBlooms(first.rec, [{ species: 'daisy', colour: 'gold', radiant: true }], SPRING_NEXT);
        expect(again.tickets).toBe(0);
        expect(again.firstRadiant).toEqual([]);
        expect(again.rec).toBe(first.rec);
    });
});

describe('weeds in a neglected bed', () => {
    const neglected = () => yard([bloom('a', 3, 1, { wateredDay: '2026-04-08' })]);

    it('sprout beside a flower left dry, on a free cell, about as often as the knob says', () => {
        const sprouted = rate(3000, seed => {
            const result = roll(neglected(), SPRING, SPRING_NEXT, seed, { weeds: true });
            const weeds = result.room.placed.filter(p => isWeedsRow(p.furnitureId));
            expect(weeds.length).toBeLessThanOrEqual(BALANCE.gardenV2.weeds.perRoomPerDay);
            for (const weed of weeds) {
                expect(Math.abs(weed.x - 3)).toBeLessThanOrEqual(1);
                expect(Math.abs(weed.y - 1)).toBeLessThanOrEqual(1);
                expect(weed.x === 3 && weed.y === 1).toBe(false);
            }
            return weeds.length > 0;
        });
        expect(sprouted).toBeGreaterThan(BALANCE.gardenV2.weeds.chance - 0.04);
        expect(sprouted).toBeLessThan(BALANCE.gardenV2.weeds.chance + 0.04);
    });

    it('never sprout off, in winter, or beside a flower that drank', () => {
        for (let seed = 1; seed <= 500; seed++) {
            expect(roll(neglected(), SPRING, SPRING_NEXT, seed).events.some(e => e.kind === 'weeds')).toBe(false);
            const winter = yard([bloom('a', 3, 1, { wateredDay: '2026-01-08' })]);
            expect(roll(winter, WINTER, WINTER_NEXT, seed, { weeds: true, seasons: true }).events.some(e => e.kind === 'weeds')).toBe(false);
            const tended = yard([bloom('a', 3, 1, { wateredDay: SPRING })]);
            expect(roll(tended, SPRING, SPRING_NEXT, seed, { weeds: true }).events.some(e => e.kind === 'weeds')).toBe(false);
        }
    });

    it('are the same weeds on a replay', () => {
        for (let seed = 1; seed <= 50; seed++) {
            expect(roll(neglected(), SPRING, SPRING_NEXT, seed, { weeds: true }))
                .toEqual(roll(neglected(), SPRING, SPRING_NEXT, seed, { weeds: true }));
        }
    });

    it('come up as a clover patch about as often as the knob says, twice as often in autumn', () => {
        // The clover is decided when the patch comes up and drawn on it, so a
        // player can see which patch is worth pulling.
        const AUTUMN = '2026-10-10';
        const AUTUMN_NEXT = '2026-10-11';
        const clovers = (from: string, to: string, dry: string) => {
            let patches = 0;
            let clover = 0;
            for (let seed = 1; seed <= 12000; seed++) {
                const result = roll(yard([bloom('a', 3, 1, { wateredDay: dry })]), from, to, seed, { weeds: true, seasons: true });
                for (const event of result.events.filter(e => e.kind === 'weeds')) {
                    patches++;
                    const patch = result.room.placed.find(p => p.instanceId === event.instanceId)!;
                    expect(patch.furnitureId === WEEDS_CLOVER_FURNITURE_ID, `seed ${seed}`).toBe(event.clover === true);
                    if (event.clover) clover++;
                }
            }
            return clover / patches;
        };
        const odds = BALANCE.gardenV2.weeds.luckyCloverChance;
        const spring = clovers(SPRING, SPRING_NEXT, '2026-04-08');
        expect(spring).toBeGreaterThan(odds * 0.6);
        expect(spring).toBeLessThan(odds * 1.4);
        const autumn = clovers(AUTUMN, AUTUMN_NEXT, '2026-10-08');
        const autumnOdds = odds * BALANCE.gardenV2.seasons.autumn.cloverFactor;
        expect(autumn).toBeGreaterThan(autumnOdds * 0.7);
        expect(autumn).toBeLessThan(autumnOdds * 1.3);
    });
});

describe('Combee honey', () => {
    const honey = gardenHelpers([{ species: 'Combee', types: ['Bug', 'Flying'] }]);
    const bed = (count: number) => yard(Array.from({ length: count }, (_, i) => bloom(`b${i}`, i, 0, { wateredDay: SPRING })));

    it('is left beside a full bed about as often as the knob says, and never beside a thin one', () => {
        const full = BALANCE.gardenV2.helpers.honeyBlooms;
        const left = rate(2000, seed => roll(bed(full), SPRING, SPRING_NEXT, seed, { helpers: honey }).events.some(e => e.kind === 'honey'));
        expect(left).toBeGreaterThan(BALANCE.gardenV2.helpers.honeyChance - 0.05);
        expect(left).toBeLessThan(BALANCE.gardenV2.helpers.honeyChance + 0.05);
        for (let seed = 1; seed <= 300; seed++) {
            expect(roll(bed(full - 1), SPRING, SPRING_NEXT, seed, { helpers: honey }).events.some(e => e.kind === 'honey')).toBe(false);
        }
        const event = [...Array(50).keys()].map(seed => roll(bed(full), SPRING, SPRING_NEXT, seed + 1, { helpers: honey }).events)
            .flat().find(e => e.kind === 'honey');
        expect(event?.roomId).toBe('yard');
    });
});
