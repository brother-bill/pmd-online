import { describe, expect, it } from 'vitest';
import { gameDayStart, hashString, mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { FLOWER_SPECIES_DEFS, flowerColour } from '../../config/flower-genetics';
import {
    advanceStage,
    asCrop,
    asFlower,
    bloomKey,
    breedingCells,
    crossFlowers,
    crossGenes,
    dayKeyAdd,
    daysBetweenKeys,
    dryDays,
    emptyGardenRecord,
    flowerLook,
    flowersTouch,
    gardenDayKey,
    harvestCrop,
    initialFlowerState,
    laterDayKey,
    ledgerRows,
    plantedFlower,
    rainedOn,
    recordBlooms,
    rollGarden,
    sanitizeFlowerState,
    settleGrowth,
    speciesComplete,
    unlockedWildRows,
} from './garden';
import type { FlowerState } from './garden';
import { HOUR_MS, growMsFor } from './garden-growth';
import type { GardenEvent } from '../../types/records/garden';
import type { PmdGardenRecord } from '../../types/records/garden';
import { slotCap } from '../home-layout/placement';
import type { PlacedItem, RoomLayout } from '../home-layout/placement';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * The garden's rules (design doc 31 §2.1, ticket D4).
 *
 * Five things this file exists to hold, all of which are invisible in play
 * until they are wrong by a whole day or a whole generation:
 *
 *  1. **Punnett.** Mendel is a claim about DISTRIBUTIONS, so it is checked as
 *     one — ten thousand seeded draws against the textbook 25/50/25.
 *  2. **The timeline.** Four stages, three dry days to a wilt, one more to
 *     weeds — walked day by day across real day keys, including the one the
 *     bed advances.
 *  3. **Pollination geometry.** Who can pair with whom, and where a child can
 *     legally land.
 *  4. **The clamp.** What `sanitizePlaced` will and will not carry.
 *  5. **The Ledger.** One entry per species-colour, ever, and the ticket
 *     payout that rides on that being true.
 */

const YARD_W = 8;
const YARD_H = 4;

function yard(placed: PlacedItem[]): RoomLayout {
    return { id: 'yard', w: YARD_W, h: YARD_H, placed };
}

function flower(
    instanceId: string,
    x: number,
    y: number,
    state: Partial<FlowerState> & { genes?: string },
    furnitureId = 'flowers_town_3',
): PlacedItem {
    return {
        instanceId,
        furnitureId,
        x,
        y,
        rot: 0,
        layer: 'floor',
        state: { genes: '111', stage: 'bloom', ...state },
    };
}

/** A stream of the same shape the roll uses, for direct genetics checks. */
const stream = (seed: string) => mulberry32(hashString(seed));

describe('flower genetics — Mendel over 10k seeded draws (doc 31 §2.1)', () => {
    it('splits a heterozygous cross 25 / 50 / 25 at every locus', () => {
        const rng = stream('punnett');
        const counts = [0, 0, 0];
        const DRAWS = 10_000;
        for (let i = 0; i < DRAWS; i++) {
            // Rr × Rr at the red locus; the other two are fixed so the
            // distribution being measured is one locus's and not a mixture.
            const child = crossGenes('100', '100', rng);
            counts[Number(child[0])]++;
        }
        // Textbook 1 : 2 : 1, with a tolerance a binomial at n = 10,000
        // comfortably clears (±2 points is ~5σ on the 25% arms).
        expect(counts[0] / DRAWS).toBeCloseTo(0.25, 1);
        expect(counts[1] / DRAWS).toBeCloseTo(0.5, 1);
        expect(counts[2] / DRAWS).toBeCloseTo(0.25, 1);
        for (const [dose, share] of [[0, 0.25], [1, 0.5], [2, 0.25]] as const) {
            expect(Math.abs(counts[dose] / DRAWS - share), `dose ${dose}`).toBeLessThan(0.02);
        }
    });

    it('never moves a locus where both parents are homozygous', () => {
        const rng = stream('fixed-loci');
        for (let i = 0; i < 2000; i++) {
            // 000 × 000 can only ever give 000; 222 × 222 only 222. If a
            // locus could drift, a bought white bed would sometimes colour
            // and a Wild bed would sometimes stop being a hybrid.
            expect(crossGenes('000', '000', rng)).toBe('000');
            expect(crossGenes('222', '222', rng)).toBe('222');
        }
    });

    it('gives a homozygous × homozygous-opposite cross the heterozygote, always', () => {
        const rng = stream('aa-x-AA');
        for (let i = 0; i < 2000; i++) {
            expect(crossGenes('000', '222', rng)).toBe('111');
        }
    });

    it('can reach the hybrid genotype, but only from two carriers', () => {
        // The collection goal: `222` is the hybrid slot in four of the five
        // tables, and this is the proof it is reachable at all — a table
        // whose hybrid no cross could produce would be a set nobody finishes.
        const rng = stream('hybrid-reach');
        let reached = 0;
        for (let i = 0; i < 10_000; i++) {
            if (crossGenes('111', '111', rng) === '222') reached++;
        }
        // (1/4)³ = 1/64 of crosses between full heterozygotes.
        expect(reached / 10_000).toBeCloseTo(1 / 64, 2);

        // …and NOT from a parent missing a dominant allele anywhere.
        const rng2 = stream('hybrid-unreachable');
        for (let i = 0; i < 2000; i++) {
            expect(crossGenes('011', '111', rng2)).not.toBe('222');
        }
    });

    it('consumes exactly six draws per cross, in locus order', () => {
        // Determinism contract: a spec that counts draws has to be able to,
        // and a seventh draw slipped in later would re-roll every garden.
        let draws = 0;
        const counting = () => {
            draws++;
            return 0.4;
        };
        crossGenes('000', '222', counting);
        expect(draws).toBe(6);
    });

    it('gives a gold rose from two black roses, and from nothing else', () => {
        const rng = stream('gold-rose');
        const share = (a: string, b: string): number => {
            let gold = 0;
            for (let i = 0; i < 4000; i++) {
                const child = crossFlowers('rose', a, b, rng);
                if (flowerColour('rose', child) === 'gold') gold++;
            }
            return gold / 4000;
        };
        expect(flowerColour('rose', '202')).toBe('black');
        expect(share('202', '202')).toBeCloseTo(BALANCE.gardenV2.specialCrossChance, 1);
        // A gold one carries the same genes, so it is as good a parent.
        expect(share('202*', '202')).toBeCloseTo(BALANCE.gardenV2.specialCrossChance, 1);
        for (const other of ['201', '212', '221', '222', '111']) expect(share('202', other), other).toBe(0);
        // The mark means nothing on another species or on another rose.
        expect(flowerColour('daisy', '202*')).toBe(flowerColour('daisy', '202'));
        expect(flowerColour('rose', '222*')).toBe('blue');
    });

    it('breeds a black rose from the shop bed that carries red', () => {
        const rng = stream('black-rose');
        const bed = FLOWER_SPECIES_DEFS.rose.beds['flowers_rose_2'].genes;
        const seen = new Set(Array.from({ length: 500 }, () => flowerColour('rose', crossFlowers('rose', bed, bed, rng))));
        expect(seen.has('black')).toBe(true);
        expect(seen.has('gold')).toBe(false);
    });

    it('keeps a gold rose through a save, and takes no extra draw for other pairs', () => {
        const kept = sanitizeFlowerState({ genes: '202*', stage: 'bloom' }, 'flowers_rose_1');
        expect(kept?.genes).toBe('202*');
        let draws = 0;
        crossFlowers('rose', '201', '202', () => { draws++; return 0.4; });
        expect(draws).toBe(6);
    });

    it('colours a genotype the same way every time it is asked', () => {
        for (const def of Object.values(FLOWER_SPECIES_DEFS)) {
            for (const genotype of Object.keys(def.table)) {
                expect(flowerColour(def.id, genotype)).toBe(def.table[genotype]);
            }
        }
        // Garbage in reads as white rather than throwing — this is called
        // from the renderer with a value that came off the wire.
        expect(flowerColour('daisy', 'nope')).toBe('white');
    });
});

describe('day keys (doc 24: pacing is the LOCAL day)', () => {
    it('adds and subtracts calendar days across a month boundary', () => {
        expect(dayKeyAdd('2026-09-30', 1)).toBe('2026-10-01');
        expect(dayKeyAdd('2026-03-01', -1)).toBe('2026-02-28');
        expect(daysBetweenKeys('2026-09-14', '2026-09-17')).toBe(3);
        expect(daysBetweenKeys('2026-09-17', '2026-09-14')).toBe(-3);
    });

    it('treats an unparseable key as no time passing', () => {
        expect(daysBetweenKeys('not-a-day', '2026-09-15')).toBe(0);
        expect(dayKeyAdd('nope', 3)).toBe('nope');
    });

    it('rejects an impossible calendar date instead of rolling it over', () => {
        // 2026-02-31 used to parse as 2026-03-03 — the contracts parseDayKey
        // round-trips, so it is as bad as any other key.
        expect(dayKeyAdd('2026-02-31', 1)).toBe('2026-02-31');
        expect(daysBetweenKeys('2026-02-31', '2026-03-03')).toBe(0);
        expect(daysBetweenKeys('2026-03-01', '2026-13-01')).toBe(0);
        expect(dayKeyAdd('2026-9-15', 1)).toBe('2026-9-15');
        expect(laterDayKey('2026-09-15', '2026-02-31')).toBe('2026-09-15');
        // A real leap day still counts.
        expect(dayKeyAdd('2028-02-28', 1)).toBe('2028-02-29');
    });

    it('keeps the garden pointer ahead of the calendar after a nap', () => {
        // Sleeping is the one in-home day advance (doc 31 §2.3), so the
        // pointer can lead the clock — and watering must stamp the pointer.
        const rec: PmdGardenRecord = { ...emptyGardenRecord(), rolledDay: '2026-09-16' };
        expect(gardenDayKey(rec, '2026-09-15')).toBe('2026-09-16');
        // …and never lags it once the calendar catches up and passes.
        expect(gardenDayKey(rec, '2026-09-20')).toBe('2026-09-20');
        expect(laterDayKey('2026-09-15', '2026-09-16')).toBe('2026-09-16');
    });
});

describe('the placement-state clamp (doc 31 §2.1: "never trusted from a peer")', () => {
    it('keeps a well-formed flower state', () => {
        const state = sanitizeFlowerState(
            { genes: '012', stage: 'bud', wateredDay: '2026-09-15', birthDay: '2026-09-12' },
            'flowers_town_1',
        );
        expect(state).toEqual({
            genes: '012',
            stage: 'bud',
            wateredDay: '2026-09-15',
            birthDay: '2026-09-12',
        });
    });

    it('drops a genotype that could not index a table row', () => {
        for (const genes of ['', '3', '333', '1234', '1a1', '-11', '1.1']) {
            expect(sanitizeFlowerState({ genes, stage: 'bloom' }, 'flowers_town_1'), genes).toBeNull();
        }
    });

    it('falls back to seed — never bloom — for an unknown stage', () => {
        // The harmless end of the ladder. Falling back to `bloom` would let a
        // sender hand us a free Ledger entry, and the hybrid tickets with it.
        const state = sanitizeFlowerState({ genes: '111', stage: 'FLOWERING' }, 'flowers_town_1');
        expect(state?.stage).toBe('seed');
    });

    it('drops day keys that are not dates, rather than truncating them', () => {
        const state = sanitizeFlowerState(
            { genes: '111', stage: 'bloom', wateredDay: '2026-9-1', birthDay: 42 },
            'flowers_town_1',
        );
        expect(state?.wateredDay).toBeUndefined();
        expect(state?.birthDay).toBeUndefined();
    });

    it('refuses state on anything that is not a flower', () => {
        // A sofa carrying a genotype is a payload, not a sofa.
        expect(sanitizeFlowerState({ genes: '111', stage: 'bloom' }, 'chest')).toBeNull();
        expect(sanitizeFlowerState({ genes: '111', stage: 'bloom' }, 'no_such_row')).toBeNull();
    });

    it('refuses anything that is not an object at all', () => {
        for (const value of [null, undefined, 4, 'x', [], true]) {
            expect(sanitizeFlowerState(value, 'flowers_town_1')).toBeNull();
        }
    });

    it('keeps plantedAt and boostMs as the contract bounds them, and a future plantedAt near now (#4607)', () => {
        const now = Date.UTC(2026, 10, 22, 12);
        expect(sanitizeFlowerState({ genes: '111', stage: 'seed', plantedAt: now, boostMs: 6 * HOUR_MS }, 'flowers_town_3'))
            .toEqual({ genes: '111', stage: 'seed', plantedAt: now, boostMs: 6 * HOUR_MS });
        for (const bad of [-1, 'soon', Number.NaN, 9e15, null]) {
            expect(sanitizeFlowerState({ genes: '111', stage: 'seed', plantedAt: bad }, 'flowers_town_3')?.plantedAt, String(bad)).toBeUndefined();
        }
        // A boost alone never carries growth past bloom: at most the whole growing time.
        expect(sanitizeFlowerState({ genes: '111', stage: 'seed', boostMs: 1e12 }, 'flowers_town_3')?.boostMs).toBe(24 * HOUR_MS);
        expect(sanitizeFlowerState({ genes: '111', stage: 'seed', boostMs: -5 }, 'flowers_town_3')?.boostMs).toBeUndefined();
        // With `now` (a peer's layout), "next year" is pulled back to a few minutes ahead.
        const ahead = sanitizeFlowerState({ genes: '111', stage: 'seed', plantedAt: now + 365 * 24 * HOUR_MS }, 'flowers_town_3', now);
        expect(ahead?.plantedAt).toBe(now + BALANCE.gardenGrowth.plantedAtSlackMs);
    });

    it('plants a bought bed in bloom, and only a flower', () => {
        const state = initialFlowerState('flowers_town_2', '2026-09-15');
        expect(state).toEqual({
            genes: '101',
            stage: 'bloom',
            birthDay: '2026-09-15',
            wateredDay: '2026-09-15',
        });
        expect(initialFlowerState('chest', '2026-09-15')).toBeUndefined();
    });
});

describe('stages, thirst and the day roll (doc 31 §2.1)', () => {
    const SEED = 1234;
    /** A plot seed whose sky is DRY on the days these specs walk through. */
    const dry = (from: string, days: number): number => {
        for (let seed = 1; seed < 5000; seed++) {
            let ok = true;
            for (let day = 0; day <= days; day++) {
                if (rainedOn(seed, dayKeyAdd(from, day))) ok = false;
            }
            if (ok) return seed;
        }
        throw new Error('no dry seed found');
    };

    it('climbs one rung per watered day and stops at bloom', () => {
        expect(advanceStage('seed')).toBe('sprout');
        expect(advanceStage('sprout')).toBe('bud');
        expect(advanceStage('bud')).toBe('bloom');
        expect(advanceStage('bloom')).toBe('bloom');
        // A watered wilt comes back as the bloom it never stopped being.
        expect(advanceStage('wilted')).toBe('bloom');
    });

    it('grows a timed seed to bloom by the boundary its hours reach, watered or not (#4607)', () => {
        const plotSeed = dry('2026-09-15', 6);
        // Planted the instant 2026-09-15 began: the next boundary is 24 hours on.
        const plantedAt = gameDayStart('2026-09-15')!.getTime();
        const room = yard([flower('a', 1, 1, { genes: '111', stage: 'seed', birthDay: '2026-09-15', plantedAt })]);
        const result = rollGarden({ room, tier: 4, plotSeed, from: '2026-09-15', to: '2026-09-16' });
        expect(asFlower(result.room.placed[0])!.state.stage).toBe('bloom');
        expect(result.events.map(event => event.kind)).toEqual(['bloomed']);

        // With no `plantedAt` the roll grows nothing: only a trusted settle
        // anchors it, so a bed planted on a device clock never grows.
        const idle = rollGarden({
            room: yard([flower('b', 1, 1, { stage: 'seed', birthDay: '2026-09-15' })]),
            tier: 4,
            plotSeed,
            from: '2026-09-15',
            to: '2026-09-18',
        });
        expect(asFlower(idle.room.placed[0])!.state.stage).toBe('seed');
    });

    it('wilts a bloom on the third dry day and weeds it on the fourth', () => {
        const from = '2026-09-15';
        const plotSeed = dry(from, 6);
        const start = yard([flower('a', 1, 1, { stage: 'bloom', wateredDay: from })]);

        const wilt = rollGarden({
            room: start,
            tier: 4,
            plotSeed,
            from,
            to: dayKeyAdd(from, BALANCE.flowerWiltDays),
        });
        expect(asFlower(wilt.room.placed[0])!.state.stage).toBe('wilted');
        expect(wilt.events.map(e => e.kind)).toContain('wilted');

        const death = rollGarden({
            room: wilt.room,
            tier: 4,
            plotSeed,
            from: dayKeyAdd(from, BALANCE.flowerWiltDays),
            to: dayKeyAdd(from, BALANCE.flowerDeathDays),
        });
        // Doc 31 §2.1: it dies TO A PROP, so the placement survives and the
        // slot stays yours — what stands in it is weeds.
        expect(death.room.placed[0].furnitureId).toBe('weeds');
        expect(death.room.placed[0].state).toBeUndefined();
        expect(death.events.map(e => e.kind)).toContain('died');
    });

    it('brings a wilted bloom back when it is watered on its last day', () => {
        const from = '2026-09-15';
        const plotSeed = dry(from, 6);
        const wiltDay = dayKeyAdd(from, BALANCE.flowerWiltDays);
        // The grace the doc's "one MORE day" buys: watering a wilt saves it.
        const watered = yard([
            flower('a', 1, 1, { stage: 'wilted', wateredDay: wiltDay, birthDay: from }),
        ]);
        const result = rollGarden({
            room: watered,
            tier: 4,
            plotSeed,
            from: wiltDay,
            to: dayKeyAdd(wiltDay, 1),
        });
        expect(result.room.placed[0].furnitureId).not.toBe('weeds');
        expect(asFlower(result.room.placed[0])!.state.stage).toBe('bloom');
    });

    it('does not age a garden when the pointer has not moved', () => {
        const room = yard([flower('a', 1, 1, { stage: 'bud' })]);
        const result = rollGarden({
            room,
            tier: 4,
            plotSeed: SEED,
            from: '2026-09-15',
            to: '2026-09-15',
        });
        // Same OBJECT back, so the caller can skip the write, the sync and
        // the visitor notify on the overwhelmingly common no-op path.
        expect(result.room).toBe(room);
        expect(result.events).toEqual([]);
    });

    it('measures thirst against the real day even after a long absence', () => {
        const from = '2026-09-01';
        const plotSeed = dry(from, 2);
        // Ninety days away still includes the original watered night.
        const result = rollGarden({
            room: yard([flower('a', 1, 1, { stage: 'bloom', wateredDay: from })]),
            tier: 4,
            plotSeed,
            from,
            to: '2026-12-01',
        });
        expect(result.room.placed[0].furnitureId).toBe('weeds');
        expect(result.dayKey).toBe('2026-12-01');
    });

    it('counts rain as watering', () => {
        // Find a seed whose sky IS rain on the day being rolled through.
        const from = '2026-09-15';
        let plotSeed = 0;
        for (let seed = 1; seed < 5000; seed++) {
            if (rainedOn(seed, from)) {
                plotSeed = seed;
                break;
            }
        }
        expect(plotSeed, 'no rainy seed found').toBeGreaterThan(0);

        // Planted an hour before the boundary, never watered by hand: the sky
        // is the only thing that can have boosted it.
        const boundary = gameDayStart(dayKeyAdd(from, 1))!.getTime();
        const result = rollGarden({
            room: yard([flower('a', 1, 1, { stage: 'seed', birthDay: from, plantedAt: boundary - HOUR_MS })]),
            tier: 4,
            plotSeed,
            from,
            to: dayKeyAdd(from, 1),
        });
        expect(result.rainDays).toEqual([from]);
        // 1 h grown + the watered boost's 6 h: still short of the sprout's 8 h.
        expect(asFlower(result.room.placed[0])!.state).toMatchObject({
            stage: 'seed',
            boostMs: BALANCE.gardenGrowth.wateredBoostHours * HOUR_MS,
        });
        // Rain stamps the watering too, or the flower would read as three
        // days dry the morning after a storm.
        expect(asFlower(result.room.placed[0])!.state.wateredDay).toBe(from);
    });

    it('rolls the same garden twice from the same seed and day (no reroll)', () => {
        // The reason none of this uses `gameplayRng` (doc 31 §2.1): walking
        // onto the plot re-runs the roll, and a reload must not be a reroll.
        const room = yard([
            flower('a', 1, 1, { genes: '111', stage: 'bloom', wateredDay: '2026-09-15' }),
            flower('b', 2, 1, { genes: '111', stage: 'bloom', wateredDay: '2026-09-15' }),
        ]);
        const options = { room, tier: 4, plotSeed: 99, from: '2026-09-15', to: '2026-09-16' };
        const first = rollGarden(options);
        const second = rollGarden(options);
        expect(JSON.stringify(second.room)).toBe(JSON.stringify(first.room));
        expect(second.events).toEqual(first.events);
    });

    it('draws a seed small, a bloom full, and a wilt grey and still', () => {
        const seedling = flowerLook(flower('a', 1, 1, { stage: 'seed' }))!;
        const bloom = flowerLook(flower('b', 2, 1, { stage: 'bloom' }))!;
        const wilted = flowerLook(flower('c', 3, 1, { stage: 'wilted' }))!;
        expect(seedling.scale).toBeLessThan(bloom.scale);
        expect(bloom.scale).toBe(1);
        expect(seedling.still).toBe(true);
        expect(wilted.still).toBe(true);
        // Desaturated: the wilt's tint is closer to grey than the bloom's.
        expect(wilted.tint).not.toBe(bloom.tint);
        expect(flowerLook({ ...flower('d', 4, 1, {}), furnitureId: 'chest' })).toBeNull();
    });

    it('lights the glint only on a bloom watered on the garden\'s own day', () => {
        const today = '2026-09-15';
        expect(flowerLook(flower('a', 1, 1, { stage: 'bloom', wateredDay: today }), today)!.glint)
            .toBe(true);
        // Yesterday's watering, today's pointer: the glint is out.
        expect(flowerLook(flower('b', 2, 1, { stage: 'bloom', wateredDay: '2026-09-14' }), today)!.glint)
            .toBe(false);
        // A watered BUD does not glint — the cue means "this one is done".
        expect(flowerLook(flower('c', 3, 1, { stage: 'bud', wateredDay: today }), today)!.glint)
            .toBe(false);
        // And with no pointer read yet, nothing glints rather than everything.
        expect(flowerLook(flower('d', 4, 1, { stage: 'bloom', wateredDay: today }))!.glint)
            .toBe(false);
    });

    it('marks any stage damp on the day it drank, glint or no glint', () => {
        const today = '2026-09-15';
        // The wider cue: every stage the can can reach reads as watered.
        for (const stage of ['seed', 'sprout', 'bud', 'bloom', 'wilted'] as const) {
            expect(flowerLook(flower('a', 1, 1, { stage, wateredDay: today }), today)!.damp)
                .toBe(true);
        }
        // Yesterday's water, today's pointer: dry again, and the day roll has
        // already consumed it — this is what stops a bed reading watered
        // forever.
        expect(flowerLook(flower('b', 2, 1, { stage: 'bud', wateredDay: '2026-09-14' }), today)!.damp)
            .toBe(false);
        // No pointer read yet: nothing is damp rather than everything.
        expect(flowerLook(flower('c', 3, 1, { stage: 'bud', wateredDay: today }))!.damp)
            .toBe(false);
        // And damp is WIDER than glint, never narrower — the bloom's cue is a
        // subset, so a glinting flower is always a damp one.
        const bloom = flowerLook(flower('d', 4, 1, { stage: 'bloom', wateredDay: today }), today)!;
        expect(bloom.glint && bloom.damp).toBe(true);
    });

    it('stamps a camp-seeded bed so it is a flower at all, once', () => {
        // `seedYardPlacements` mints these with NO state; without the stamp
        // `asFlower` refuses them and the water verb answers "nothing here".
        const bare: PlacedItem = {
            instanceId: 'flowers_town_1-camp-2-3',
            furnitureId: 'flowers_town_1',
            x: 2,
            y: 3,
            rot: 0,
            layer: 'floor',
        };
        expect(asFlower(bare)).toBeUndefined();
        const planted = plantedFlower(bare, '2026-09-15');
        const grown = asFlower(planted)!;
        expect(grown.state.stage).toBe('bloom');
        expect(grown.state.wateredDay).toBe('2026-09-15');
        // Idempotent: a second pass must not reset a bed somebody has been
        // watering (seeding is stamped per terrain, but callers repeat).
        const watered = { ...planted, state: { ...grown.state, wateredDay: '2026-09-20' } };
        expect(plantedFlower(watered, '2026-09-15')).toBe(watered);
        // Not a flower row: handed back untouched rather than given state.
        const chest: PlacedItem = { ...bare, instanceId: 'chest-1', furnitureId: 'chest' };
        expect(plantedFlower(chest, '2026-09-15')).toBe(chest);
    });

    it('measures dryness from the watering, then the birth, then not at all', () => {
        expect(dryDays({ genes: '111', stage: 'bloom', wateredDay: '2026-09-12' }, '2026-09-15'))
            .toBe(3);
        expect(dryDays({ genes: '111', stage: 'seed', birthDay: '2026-09-14' }, '2026-09-15'))
            .toBe(1);
        expect(dryDays({ genes: '111', stage: 'seed' }, '2026-09-15')).toBe(0);
    });
});

describe('pollination geometry (doc 31 §2.1)', () => {
    it('pairs only what touches, diagonals included', () => {
        const a = flower('a', 2, 1, {});
        expect(flowersTouch(a, flower('b', 3, 1, {}))).toBe(true); // orthogonal
        expect(flowersTouch(a, flower('c', 3, 2, {}))).toBe(true); // diagonal
        expect(flowersTouch(a, flower('d', 4, 1, {}))).toBe(false); // a gap
        // A 2×2 bed reaches further, because its FOOTPRINT does.
        const bed = flower('e', 0, 0, {}, 'flowers_town_1');
        expect(flowersTouch(bed, flower('f', 2, 2, {}))).toBe(true);
        expect(flowersTouch(bed, flower('g', 3, 3, {}))).toBe(false);
    });

    it('offers only empty, in-bounds floor cells, sorted for determinism', () => {
        const a = flower('a', 2, 1, {});
        const b = flower('b', 4, 1, {});
        const room = yard([a, b, flower('c', 3, 1, {})]);
        const cells = breedingCells(room, room.placed, a, b);
        const keys = cells.map(c => `${c.x},${c.y}`);

        // The cell between them is taken by `c`, so it is not on offer…
        expect(keys).not.toContain('3,1');
        // …but the ones above and below the pair are.
        expect(keys).toContain('3,0');
        expect(keys).toContain('3,2');
        // Sorted by row then column, so a seeded pick lands on the same cell
        // on every client.
        expect(keys).toEqual([...keys].sort((p, q) => {
            const [px, py] = p.split(',').map(Number);
            const [qx, qy] = q.split(',').map(Number);
            return py - qy || px - qx;
        }));
        // Nothing outside the yard, ever.
        for (const cell of cells) {
            expect(cell.x).toBeGreaterThanOrEqual(0);
            expect(cell.y).toBeGreaterThanOrEqual(0);
            expect(cell.x).toBeLessThan(YARD_W);
            expect(cell.y).toBeLessThan(YARD_H);
        }
    });

    it('prefers the cells BETWEEN the pair when there are any', () => {
        const a = flower('a', 2, 1, {});
        const b = flower('b', 4, 1, {});
        const room = yard([a, b]);
        const cells = breedingCells(room, room.placed, a, b);
        // Every candidate touches both parents — the seedling appears in the
        // gap they are leaning over, not off to one side.
        for (const cell of cells) {
            expect(Math.abs(cell.x - 3)).toBeLessThanOrEqual(0);
        }
    });

    it('never offers a cell a walker could not stand on', () => {
        const a = flower('a', 2, 1, {});
        const b = flower('b', 4, 1, {});
        // A chest is not walkable, so `roomBlocked` has its cell.
        const chest: PlacedItem = {
            instanceId: 'chest-1', furnitureId: 'chest', x: 3, y: 1, rot: 0, layer: 'object',
        };
        const room = yard([a, b, chest]);
        const keys = breedingCells(room, room.placed, a, b).map(c => `${c.x},${c.y}`);
        expect(keys).not.toContain('3,1');
    });

    it('keeps seedlings off the back wall indoors', () => {
        const a = flower('a', 2, 1, {});
        const b = flower('b', 4, 1, {});
        const room: RoomLayout = { id: 'main', w: 8, h: 6, placed: [a, b] };
        const keys = breedingCells(room, room.placed, a, b).map(c => `${c.x},${c.y}`);
        // Row 0 IS the wall (doc 22 §5.1): nothing stands there, and a flower
        // that bred onto it would be a piece the editor can never pick up.
        expect(keys.some(key => key.endsWith(',0'))).toBe(false);
    });

    it('breeds a seed of the pair\'s own species, next to them', () => {
        // Two watered tulips standing shoulder to shoulder. The breed chance
        // is a roll, so this walks seeds until one takes — what is asserted
        // is WHAT is produced, not how often.
        let bred: PlacedItem | undefined;
        for (let plotSeed = 1; plotSeed < 200 && !bred; plotSeed++) {
            const room = yard([
                flower('a', 2, 1, { genes: '011', stage: 'bloom', wateredDay: '2026-09-15' }),
                flower('b', 3, 1, { genes: '101', stage: 'bloom', wateredDay: '2026-09-15' }),
            ]);
            const result = rollGarden({
                room, tier: 4, plotSeed, from: '2026-09-15', to: '2026-09-16',
            });
            bred = result.room.placed.find(item => item.instanceId.includes('-seed-'));
            if (bred) {
                expect(result.events.some(event => event.kind === 'seeded')).toBe(true);
            }
        }
        expect(bred, 'no pair bred in 200 seeds').toBeDefined();
        expect(bred!.furnitureId).toBe('flowers_town_3'); // the tulip row
        expect(bred!.layer).toBe('floor');
        expect(bred!.state?.stage).toBe('seed');
        expect(bred!.state?.birthDay).toBe('2026-09-16');
        // A child of 011 × 101 carries one allele per locus from each parent.
        expect(bred!.state!.genes).toMatch(/^[0-2]{3}$/);
        // It lands in a cell touching BOTH parents — the gap they are leaning
        // over — never off on its own somewhere in the yard.
        expect([2, 3]).toContain(bred!.x);
        expect([0, 2]).toContain(bred!.y);
    });

    it('will not cross two different species, however close they stand', () => {
        for (let plotSeed = 1; plotSeed < 200; plotSeed++) {
            const room = yard([
                // A tulip and a daisy, touching.
                flower('a', 2, 1, { stage: 'bloom', wateredDay: '2026-09-15' }, 'flowers_town_3'),
                flower('b', 3, 1, { stage: 'bloom', wateredDay: '2026-09-15' }, 'flowers_town_4'),
            ]);
            const result = rollGarden({
                room, tier: 4, plotSeed, from: '2026-09-15', to: '2026-09-16',
            });
            // Incompatible neighbours can each clone, but cannot mix genes.
            for (const child of result.room.placed.slice(2)) {
                expect(child.state?.genes).toBe('111');
                expect(['flowers_town_3', 'flowers_town_4']).toContain(child.furnitureId);
            }
        }
    });

    it('will not breed from an unwatered pair, or from buds', () => {
        for (let plotSeed = 1; plotSeed < 100; plotSeed++) {
            if (rainedOn(plotSeed, '2026-09-15')) continue; // rain waters them
            const thirsty = rollGarden({
                room: yard([
                    flower('a', 2, 1, { stage: 'bloom', wateredDay: '2026-09-14' }),
                    flower('b', 3, 1, { stage: 'bloom', wateredDay: '2026-09-14' }),
                ]),
                tier: 4, plotSeed, from: '2026-09-15', to: '2026-09-16',
            });
            expect(thirsty.room.placed.length).toBe(2);

            const unripe = rollGarden({
                room: yard([
                    flower('a', 2, 1, { stage: 'bud', wateredDay: '2026-09-15' }),
                    flower('b', 3, 1, { stage: 'bud', wateredDay: '2026-09-15' }),
                ]),
                tier: 4, plotSeed, from: '2026-09-15', to: '2026-09-16',
            });
            expect(unripe.room.placed.length).toBe(2);
        }
    });

    it('never pushes a room past its slot cap', () => {
        // Tier 0's yard cap is four. Four watered blooms in a row would pair
        // three ways; none of them may add a fifth piece.
        for (let plotSeed = 1; plotSeed < 60; plotSeed++) {
            const room = yard([
                flower('a', 0, 1, { stage: 'bloom', wateredDay: '2026-09-15' }),
                flower('b', 1, 1, { stage: 'bloom', wateredDay: '2026-09-15' }),
                flower('c', 2, 1, { stage: 'bloom', wateredDay: '2026-09-15' }),
                flower('d', 3, 1, { stage: 'bloom', wateredDay: '2026-09-15' }),
            ]);
            const result = rollGarden({
                room, tier: 0, plotSeed, from: '2026-09-15', to: '2026-09-16',
            });
            expect(result.room.placed.length).toBeLessThanOrEqual(
                BALANCE.homeExteriorSlotsByTier[0],
            );
        }
    });
});

describe('the Garden Ledger (doc 31 §2.1)', () => {
    it('writes one entry per species-colour and never rewrites it', () => {
        const first = recordBlooms(emptyGardenRecord(), [{ species: 'daisy', colour: 'red' }], '2026-09-15');
        expect(first.firstBlooms).toHaveLength(1);
        expect(first.rec.firstBloom[bloomKey('daisy', 'red')]).toBe('2026-09-15');

        const again = recordBlooms(first.rec, [{ species: 'daisy', colour: 'red' }], '2026-09-16');
        expect(again.firstBlooms).toHaveLength(0);
        // Declines the write entirely — the same record object back, which is
        // what `mutateGarden` reads as "nothing to save".
        expect(again.rec).toBe(first.rec);
        expect(again.rec.firstBloom[bloomKey('daisy', 'red')]).toBe('2026-09-15');
    });

    it('pays hybrid tickets once, ever', () => {
        // The idempotence above IS the payout guard: a re-run roll (which a
        // reload causes) finds the entry and pays nothing.
        const first = recordBlooms(emptyGardenRecord(), [{ species: 'lily', colour: 'black' }], '2026-09-15');
        expect(first.tickets).toBe(BALANCE.flowerHybridTickets);
        const again = recordBlooms(first.rec, [{ species: 'lily', colour: 'black' }], '2026-09-16');
        expect(again.tickets).toBe(0);
        // An ordinary colour pays nothing at all.
        const plain = recordBlooms(emptyGardenRecord(), [{ species: 'lily', colour: 'red' }], '2026-09-15');
        expect(plain.tickets).toBe(0);
    });

    it('unlocks the Wild row exactly when the last colour of a set lands', () => {
        const def = FLOWER_SPECIES_DEFS.hibiscus;
        let rec = emptyGardenRecord();
        for (const colour of def.colours.slice(0, -1)) {
            rec = recordBlooms(rec, [{ species: 'hibiscus', colour }], '2026-09-15').rec;
            expect(speciesComplete(rec, 'hibiscus')).toBe(false);
            expect(rec.wild).not.toContain('hibiscus');
        }
        const last = recordBlooms(
            rec,
            [{ species: 'hibiscus', colour: def.colours[def.colours.length - 1] }],
            '2026-09-16',
        );
        expect(last.completed).toEqual(['hibiscus']);
        expect(last.rec.wild).toContain('hibiscus');
        expect(unlockedWildRows(last.rec)).toEqual(['flowers_hibiscus_wild']);

        // …and the completion fires exactly once, not on every later bloom.
        const after = recordBlooms(last.rec, [{ species: 'daisy', colour: 'red' }], '2026-09-17');
        expect(after.completed).toEqual([]);
    });

    it('lists every species-colour, found or not', () => {
        const rows = ledgerRows(emptyGardenRecord());
        const total = Object.values(FLOWER_SPECIES_DEFS)
            .filter(def => !def.retired)
            .reduce((sum, def) => sum + def.colours.length, 0);
        expect(rows).toHaveLength(total);
        expect(rows.some(row => row.species === 'gracidea')).toBe(false);
        expect(rows.every(row => row.day === undefined)).toBe(true);
        // One hybrid a species, bar the hibiscus and the gracidea.
        const hybrids = Object.values(FLOWER_SPECIES_DEFS).filter(def => def.hybrids.length > 0);
        expect(hybrids).toHaveLength(15);
        // …and the rose's gold, which two black roses give.
        expect(rows.filter(row => row.hybrid)).toHaveLength(hybrids.length + 1);
    });

    it('keeps a retired species for the garden that grew one, and never sells its Wild bed', () => {
        const grown = recordBlooms(
            emptyGardenRecord(),
            FLOWER_SPECIES_DEFS.gracidea.colours.map(colour => ({ species: 'gracidea' as const, colour })),
            '2026-12-01',
        );
        expect(ledgerRows(grown.rec).filter(row => row.species === 'gracidea').every(row => row.day === '2026-12-01')).toBe(true);
        expect(unlockedWildRows(grown.rec)).toEqual([]);
    });

    it('ignores a species it does not know when listing Wild rows', () => {
        // A save written by a later build, read by this one.
        const rec: PmdGardenRecord = { ...emptyGardenRecord(), wild: ['bramble', 'lily'] };
        expect(unlockedWildRows(rec)).toEqual(['flowers_lily_wild']);
    });
});

describe('the plot sky (doc 31 §2.1: rain counts as watering)', () => {
    it('is the same answer for the same plot and day, forever', () => {
        for (const day of ['2026-09-15', '2026-12-31', '2027-01-01']) {
            expect(rainedOn(7, day)).toBe(rainedOn(7, day));
        }
    });

    it('rains about as often as the balance knob says', () => {
        let wet = 0;
        const DAYS = 2000;
        for (let index = 0; index < DAYS; index++) {
            if (rainedOn(31, dayKeyAdd('2026-01-01', index))) wet++;
        }
        expect(Math.abs(wet / DAYS - BALANCE.plotRainChance)).toBeLessThan(0.05);
    });

    it('gives two different plots different weather', () => {
        const days = Array.from({ length: 60 }, (_, i) => dayKeyAdd('2026-01-01', i));
        const a = days.map(day => rainedOn(11, day)).join('');
        const b = days.map(day => rainedOn(12, day)).join('');
        expect(a).not.toBe(b);
    });
});


describe('daily flower spread', () => {
    const from = '2026-09-15';
    const to = '2026-09-16';

    it('duplicates an isolated watered bloom without changing its genes', () => {
        let children = 0;
        for (let plotSeed = 1; plotSeed <= 100; plotSeed++) {
            const parent = flower('single', 2, 1, { genes: '012', wateredDay: from });
            const result = rollGarden({ room: yard([parent]), tier: 4, plotSeed, from, to });
            expect(result.room.placed.length).toBeLessThanOrEqual(2);
            for (const child of result.room.placed.slice(1)) {
                children++;
                // #4607: planted the instant its birth day began.
                expect(child.state).toEqual({ genes: '012', stage: 'seed', birthDay: to, plantedAt: gameDayStart(to)!.getTime() });
                expect(child.furnitureId).toBe(parent.furnitureId);
                expect(flowersTouch(child, parent)).toBe(true);
            }
        }
        expect(children).toBeGreaterThan(0);
        expect(children).toBeLessThan(100);
    });

    it('limits spread and uses each parent at most once', () => {
        let maximum = 0;
        for (let plotSeed = 1; plotSeed <= 100; plotSeed++) {
            const room = yard(Array.from({ length: 6 }, (_, x) =>
                flower(`p${x}`, x + 1, 1, { wateredDay: from })));
            const result = rollGarden({ room, tier: 4, plotSeed, from, to });
            const children = result.room.placed.slice(6);
            maximum = Math.max(maximum, children.length);
            expect(children.length).toBeLessThanOrEqual(BALANCE.flowerSpreadLimit);
            expect(new Set(result.room.placed.map(p => `${p.x},${p.y}`)).size)
                .toBe(result.room.placed.length);
        }
        expect(maximum).toBe(BALANCE.flowerSpreadLimit);
    });

    it('cannot seed on blocked ground even when every adjacent tile is free of furniture', () => {
        const room = yard([flower('single', 2, 1, { wateredDay: from })]);
        const blockedGround = new Set(Array.from({ length: YARD_W * YARD_H }, (_, i) =>
            `${i % YARD_W},${Math.floor(i / YARD_W)}`));
        for (let plotSeed = 1; plotSeed <= 100; plotSeed++) {
            const result = rollGarden({ room, tier: 4, plotSeed, from, to, blockedGround });
            expect(result.room.placed).toHaveLength(1);
        }
    });

    it.each([3, 12, 90])('replays %i missed days identically to daily visits', days => {
        for (let plotSeed = 1; plotSeed <= 20; plotSeed++) {
            const room = yard([
                flower('a', 2, 1, { wateredDay: from }),
                flower('b', 3, 1, { wateredDay: from }),
            ]);
            let live = room;
            const events = [];
            for (let day = 0; day < days; day++) {
                const result = rollGarden({ room: live, tier: 4, plotSeed,
                    from: dayKeyAdd(from, day), to: dayKeyAdd(from, day + 1) });
                live = JSON.parse(JSON.stringify(result.room));
                events.push(...result.events);
            }
            const offline = rollGarden({ room, tier: 4, plotSeed, from, to: dayKeyAdd(from, days) });
            expect(offline.room).toEqual(live);
            expect(offline.events).toEqual(events);
        }
    });

    it('persists rain on a bloom even when nothing grows or breeds', () => {
        const plotSeed = Array.from({ length: 100 }, (_, i) => i + 1).find(seed => rainedOn(seed, from))!;
        const room = yard([flower('single', 2, 1, { wateredDay: '2026-09-13' })]);
        const blockedGround = new Set(breedingCells(room, room.placed, room.placed[0], room.placed[0])
            .map(cell => `${cell.x},${cell.y}`));
        const result = rollGarden({ room, tier: 4, plotSeed, from, to, blockedGround });
        expect(result.events).toEqual([]);
        expect(result.room.placed[0].state?.wateredDay).toBe(from);
        expect(result.room).not.toBe(room);
    });
});

describe('crop beds (doc 58 §4.2, item 4)', () => {
    const BED = 'crop_bed_reviver';
    const START = '2026-10-01';

    function crop(instanceId: string, x: number, y: number, state: Partial<FlowerState> = {}): PlacedItem {
        return {
            instanceId,
            furnitureId: BED,
            x,
            y,
            rot: 0,
            layer: 'floor',
            state: { genes: '000', stage: 'seed', birthDay: START, ...state },
        };
    }

    /** A plot seed whose sky is dry (or wet) on every day of the walk. */
    const sky = (wet: boolean, days: number): number => {
        for (let seed = 1; seed < 50_000; seed++) {
            let ok = true;
            for (let day = 0; day < days && ok; day++) {
                if (rainedOn(seed, dayKeyAdd(START, day)) !== wet) ok = false;
            }
            if (ok) return seed;
        }
        throw new Error('no such sky');
    };

    /** Stamp every plant in the room as watered today. */
    const water = (room: RoomLayout, day: string): RoomLayout => ({
        ...room,
        placed: room.placed.map(item => (item.state ? { ...item, state: { ...item.state, wateredDay: day } } : item)),
    });

    /** Roll one night at a time for `days` nights, watering first when asked. */
    function walk(room: RoomLayout, plotSeed: number, days: number, watered: boolean) {
        let day = START;
        const events: GardenEvent[] = [];
        const rainDays: string[] = [];
        for (let night = 0; night < days; night++) {
            const next = dayKeyAdd(day, 1);
            const result = rollGarden({ room: watered ? water(room, day) : room, tier: 4, plotSeed, from: day, to: next });
            room = result.room;
            events.push(...result.events);
            rainDays.push(...result.rainDays);
            day = next;
        }
        return { room, events, rainDays };
    }

    it('plants a placed bed as an unwatered seed with no genotype', () => {
        expect(initialFlowerState(BED, START)).toEqual({ genes: '000', stage: 'seed', birthDay: START });
        const planted = plantedFlower({ instanceId: 'c', furnitureId: BED, x: 0, y: 0, rot: 0, layer: 'floor' }, START);
        expect(asCrop(planted)?.state.stage).toBe('seed');
        expect(asCrop(planted)?.crop).toBe('reviver');
        expect(asFlower(planted)).toBeUndefined();
    });

    it('clamps a crop state: genes are always 000, and a crop cannot be wilted', () => {
        expect(sanitizeFlowerState({ genes: '222', stage: 'bud' }, BED)).toEqual({ genes: '000', stage: 'bud' });
        expect(sanitizeFlowerState({ stage: 'wilted' }, BED)?.stage).toBe('seed');
        expect(sanitizeFlowerState({ stage: 'RIPE' }, BED)?.stage).toBe('seed');
        for (const value of [null, undefined, 4, 'x', [], true]) {
            expect(sanitizeFlowerState(value, BED)).toBeNull();
        }
    });

    it('is ripe after its growHours of server time, two days for a Reviver bed (#4607)', () => {
        expect(growMsFor(BED)).toBe(48 * HOUR_MS);
        const t = gameDayStart(START)!.getTime();
        const at = (hours: number) => asCrop(settleGrowth(yard([crop('c', 1, 1, { plantedAt: t })]), t + hours * HOUR_MS).room.placed[0])!.state.stage;
        expect([0, 16, 32, 47.9, 48].map(at)).toEqual(['seed', 'sprout', 'bud', 'bud', 'bloom']);
        // …and on the roll, by the second boundary, with nobody watering it.
        const plotSeed = sky(false, 3);
        const rolled = rollGarden({ room: yard([crop('c', 1, 1, { plantedAt: t })]), tier: 4, plotSeed, from: START, to: dayKeyAdd(START, 2) });
        expect(asCrop(rolled.room.placed[0])!.state.stage).toBe('bloom');
        expect(rolled.events).toEqual([]);
    });

    it('waits when dry — no growth, no wilt, no weeds — however long it is left', () => {
        const plotSeed = sky(false, 12);
        const seedRoom = yard([crop('c', 1, 1)]);
        const dry = walk(seedRoom, plotSeed, 12, false);
        expect(dry.room).toBe(seedRoom);
        expect(dry.events).toEqual([]);

        const ripeRoom = yard([crop('c', 1, 1, { stage: 'bloom', wateredDay: START })]);
        const left = walk(ripeRoom, plotSeed, 12, false).room;
        expect(left.placed[0].furnitureId).toBe(BED);
        expect(asCrop(left.placed[0])!.state.stage).toBe('bloom');
    });

    it('counts rain as watering, and stamps it', () => {
        const plotSeed = sky(true, 1);
        const next = dayKeyAdd(START, 1);
        const plantedAt = gameDayStart(START)!.getTime();
        const result = rollGarden({ room: yard([crop('c', 1, 1, { plantedAt })]), tier: 4, plotSeed, from: START, to: next });
        expect(result.rainDays).toEqual([START]);
        // 24 h grown + the rain's 6 h is 30 of 48: past the sprout's 16, short of the bud's 32.
        expect(asCrop(result.room.placed[0])!.state).toMatchObject({
            stage: 'sprout',
            wateredDay: START,
            boostMs: BALANCE.gardenGrowth.wateredBoostHours * HOUR_MS,
        });
    });

    it('does not grow on a night before it was planted', () => {
        const plotSeed = sky(true, 1);
        const room = yard([crop('c', 1, 1, { birthDay: dayKeyAdd(START, 1) })]);
        const result = rollGarden({ room, tier: 4, plotSeed, from: START, to: dayKeyAdd(START, 1) });
        expect(result.room).toBe(room);
    });

    it('never pollinates, never seeds and raises no garden event', () => {
        // Six ripe beds shoulder to shoulder, watered every day for a week:
        // a flower bed like that would be breeding by the second morning.
        const beds = [0, 1, 2].flatMap(x => [crop(`a${x}`, x + 1, 1, { stage: 'bloom' }), crop(`b${x}`, x + 1, 2, { stage: 'bloom' })]);
        const room = yard(beds);
        const result = walk(room, 99, 7, true);
        expect(result.events).toEqual([]);
        expect(result.room.placed.map(item => item.instanceId)).toEqual(beds.map(item => item.instanceId));
        expect(result.room.placed.every(item => item.furnitureId === BED)).toBe(true);
    });

    it('harvests a ripe bed for one Reviver Seed and replants it as a seed', () => {
        const ripe = crop('c', 1, 1, { stage: 'bloom', wateredDay: '2026-10-03' });
        const other = flower('f', 4, 1, { stage: 'bud' });
        const room = yard([other, ripe]);

        const harvest = harvestCrop(room, 'c')!;
        expect(harvest.itemId).toBe('reviver_seed');
        expect(harvest.qty).toBe(BALANCE.homeCrops.reviverYield);
        expect(harvest.room.placed[0]).toBe(other);
        expect(harvest.room.placed[1].state).toEqual({ genes: '000', stage: 'seed', birthDay: START });
        // #4607: replanted at the trusted instant it is handed, as a mound again.
        const now = Date.UTC(2026, 9, 3, 12);
        expect(harvestCrop(room, 'c', now)!.room.placed[1].state).toEqual({ genes: '000', stage: 'seed', birthDay: START, plantedAt: now });
        // The input is not mutated.
        expect(room.placed[1]).toBe(ripe);
        expect(asCrop(ripe)!.state.stage).toBe('bloom');
    });

    it('harvests nothing that is not a ripe crop', () => {
        const room = yard([crop('c', 1, 1, { stage: 'bud' }), flower('f', 4, 1, { stage: 'bloom' })]);
        expect(harvestCrop(room, 'c')).toBeNull();
        expect(harvestCrop(room, 'f')).toBeNull();
        expect(harvestCrop(room, 'nope')).toBeNull();
    });

    it('leaves every flower byte-identical beside a crop', () => {
        // The same garden, watered every day for four days, with and without
        // crop beds — one at the FRONT of `placed`, so every index moves.
        // Kept under the yard's slot cap: a crop bed takes a slot like any
        // other piece, so a full yard seeds one fewer flower, by design.
        const flowers = [
            flower('t1', 1, 1, { genes: '111', stage: 'bloom', birthDay: START }),
            flower('t2', 2, 1, { genes: '021', stage: 'bloom', birthDay: START }),
            flower('t3', 1, 3, { genes: '112', stage: 'bud', birthDay: START }),
            flower('d1', 4, 2, { genes: '101', stage: 'bloom', birthDay: START }, 'flowers_town_1'),
        ];
        const wide = (placed: PlacedItem[]): RoomLayout => ({ id: 'yard', w: 40, h: 12, placed });
        for (const plotSeed of [3, 17, 4242]) {
            const plain = walk(wide(flowers), plotSeed, 4, true);
            const mixed = walk(wide([crop('c0', 38, 10), ...flowers, crop('c1', 39, 11)]), plotSeed, 4, true);
            expect(mixed.room.placed.length).toBeLessThan(slotCap(4, true));
            expect(plain.events.some(event => event.kind === 'seeded'), 'the walk must breed').toBe(true);
            const notCrop = (item: PlacedItem) => item.furnitureId !== BED;
            expect(JSON.stringify(mixed.room.placed.filter(notCrop)), `seed ${plotSeed}`)
                .toBe(JSON.stringify(plain.room.placed));
            expect(JSON.stringify(mixed.events)).toBe(JSON.stringify(plain.events));
            expect(mixed.rainDays).toEqual(plain.rainDays);
        }
    });
});
