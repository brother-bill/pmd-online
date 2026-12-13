import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../config/balance.config';
import {
    MOVE_RANK_MAX,
    MOVE_RANK_POINTS_CAP,
    type MoveRank,
    addMoveRankPoints,
    moveRankOf,
    moveRankPointsOf,
    moveRanksFromPoints,
    moveRankRule,
    moveRankStep,
    rankedPower,
} from './move-ranks';
import { pmdGenerations } from './pmd-generations';
import { getPMDMove } from './pmd-move-adapter';
import { getMoveMechanics } from './pmd-move-mechanics';
import { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';

const RANKS: readonly MoveRank[] = [1, 2, 3, 4, 5];

describe('move rank points as the save holds them (doc 87 §5)', () => {
    it('reads a stored record tolerantly: dex ids, whole numbers, capped, junk dropped', () => {
        expect(moveRankPointsOf({ Thunderbolt: 12.7, tackle: 0, ember: -1, growl: 'x', surf: 999 })).toEqual({
            thunderbolt: 12,
            surf: MOVE_RANK_POINTS_CAP,
        });
        expect(moveRankPointsOf(undefined)).toEqual({});
        expect(moveRankPointsOf([3])).toEqual({});
        // Two keys naming one move add up, still capped
        expect(moveRankPointsOf({ 'Fire Blast': 200, fireblast: 100 })).toEqual({ fireblast: MOVE_RANK_POINTS_CAP });
    });

    it('adds earned points move by move, each held to rank 5\'s threshold, changing neither side', () => {
        const banked = { tackle: 240, ember: 3 };
        const earned = { tackle: 20, surf: 1 };
        expect(addMoveRankPoints(banked, earned)).toEqual({ tackle: MOVE_RANK_POINTS_CAP, ember: 3, surf: 1 });
        expect(banked).toEqual({ tackle: 240, ember: 3 });
        expect(earned).toEqual({ tackle: 20, surf: 1 });
        expect(addMoveRankPoints(undefined, { tackle: 2 })).toEqual({ tackle: 2 });
    });

    it('names only the moves at rank 2 or above for a body', () => {
        const [, rank2, rank3, , rank5] = BALANCE.moveRanks.thresholds;
        expect(moveRanksFromPoints({ tackle: rank2 - 1, ember: rank2, surf: rank3, thunder: rank5 })).toEqual({
            ember: 2,
            surf: 3,
            thunder: 5,
        });
    });
});

/** A move's power at each rank, rank 1 first. */
function powers(moveId: string): number[] {
    const power = getPMDMove(moveId).basePower;
    return RANKS.map(rank => rankedPower(power, moveRankStep(moveId, rank)));
}

/** A move's accuracy at each rank, rank 1 first. */
function accuracies(moveId: string): number[] {
    const accuracy = getPMDMove(moveId).accuracy;
    return RANKS.map(rank => accuracy + moveRankStep(moveId, rank).accuracyBonus);
}

describe('BALANCE.moveRanks (doc 87 §3, the owner’s table of 2026-12-12)', () => {
    it('holds the approved table exactly', () => {
        expect(BALANCE.moveRanks).toEqual({
            thresholds: [0, 15, 50, 120, 250],
            powerPercent: [0, 2.5, 5, 7.5, 10],
            accuracyBonus: [0, 1, 2, 3, 4],
            accuracyBase: { min: 70, max: 95 },
            accuracyCeiling: 95,
            ppBonus: [0, 0, 1, 1, 2],
            pointsPerDamagingUse: 1,
            maxPointsPerMovePerFloor: 10,
        });
    });

    it('gives one row per rank in every per-rank table', () => {
        const { thresholds, powerPercent, accuracyBonus, ppBonus } = BALANCE.moveRanks;
        for (const table of [thresholds, powerPercent, accuracyBonus, ppBonus]) expect(table).toHaveLength(MOVE_RANK_MAX);
    });

    it('stops points at rank 5’s threshold', () => {
        expect(MOVE_RANK_POINTS_CAP).toBe(250);
    });
});

describe('moveRankOf', () => {
    it('reaches each rank exactly at its threshold', () => {
        expect([0, 14, 15, 49, 50, 119, 120, 249, 250].map(moveRankOf)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5]);
    });

    it('holds rank 5 past the cap and rank 1 below zero or for a non-number', () => {
        expect(moveRankOf(10_000)).toBe(5);
        expect(moveRankOf(Number.POSITIVE_INFINITY)).toBe(5);
        expect(moveRankOf(-3)).toBe(1);
        expect(moveRankOf(Number.NaN)).toBe(1);
    });
});

describe('moveRankRule: power (§3.1)', () => {
    it('scales Tackle 40 to 41, 42, 43, 44', () => {
        expect(powers('tackle')).toEqual([40, 41, 42, 43, 44]);
    });

    it('scales Thunderbolt 90 to 92, 95, 97, 99 (a half rounds up)', () => {
        expect(powers('thunderbolt')).toEqual([90, 92, 95, 97, 99]);
    });

    it('scales Hydro Pump 110 to 113, 116, 118, 121', () => {
        expect(powers('hydropump')).toEqual([110, 113, 116, 118, 121]);
    });

    it('scales each hit of a multi-hit move: Fury Attack 15 to 15, 16, 16, 17', () => {
        expect(powers('furyattack')).toEqual([15, 15, 16, 16, 17]);
    });

    it('scales whatever power a variable move resolved to for this use', () => {
        const step = moveRankStep('flail', 5);
        expect(moveRankRule('flail').eligible).toBe(true);
        expect([20, 40, 80, 200].map(power => rankedPower(power, step))).toEqual([22, 44, 88, 220]);
    });

    it('reports the percent and the multiplier from the table', () => {
        expect(RANKS.map(rank => moveRankStep('tackle', rank).powerPercent)).toEqual([0, 2.5, 5, 7.5, 10]);
        expect(RANKS.map(rank => moveRankStep('tackle', rank).powerScale)).toEqual([1, 1.025, 1.05, 1.075, 1.1]);
    });
});

describe('moveRankRule: accuracy (§3.2)', () => {
    it('raises Stone Edge 80 to 84 at rank 5, one a rank', () => {
        expect(getPMDMove('stoneedge').accuracy).toBe(80);
        expect(accuracies('stoneedge')).toEqual([80, 81, 82, 83, 84]);
    });

    it('raises the doc’s other examples by 4 at rank 5', () => {
        for (const id of ['fireblast', 'thunder', 'blizzard', 'furyattack']) {
            expect(moveRankRule(id).gainsAccuracy, id).toBe(true);
            expect(moveRankStep(id, 5).accuracyBonus, id).toBe(4);
        }
    });

    it('raises nothing at 100', () => {
        for (const id of ['tackle', 'thunderbolt']) {
            expect(getPMDMove(id).accuracy, id).toBe(100);
            expect(moveRankRule(id).gainsAccuracy, id).toBe(false);
            expect(accuracies(id), id).toEqual([100, 100, 100, 100, 100]);
        }
    });

    it('raises nothing below 70, but the move still ranks for power and PP', () => {
        const rule = moveRankRule('zapcannon');
        expect(getPMDMove('zapcannon').accuracy).toBeLessThan(70);
        expect(rule.eligible).toBe(true);
        expect(rule.gainsAccuracy).toBe(false);
        expect(rule.steps.map(step => step.accuracyBonus)).toEqual([0, 0, 0, 0, 0]);
        expect(rule.steps[4].powerPercent).toBe(10);
        expect(rule.steps[4].ppBonus).toBe(2);
    });

    it('never lifts an accuracy above 95', () => {
        // Cut is 95: in the band, so it would gain, but the ceiling leaves it nothing.
        expect(getPMDMove('cut').accuracy).toBe(95);
        expect(accuracies('cut')).toEqual([95, 95, 95, 95, 95]);
    });

    it('raises nothing on a move whose secondary always lands, whatever its accuracy', () => {
        // Icy Wind and Rock Tomb are 95 with a sure Speed drop; Zap Cannon,
        // Dynamic Punch and Inferno are below 70 today and are caught by this
        // rule too, should an override ever lift them into the band.
        for (const id of ['icywind', 'rocktomb', 'zapcannon', 'dynamicpunch', 'inferno']) {
            expect(getMoveMechanics(id).effects.some(effect => effect.chance >= 1), id).toBe(true);
            expect(moveRankRule(id).gainsAccuracy, id).toBe(false);
        }
    });

    it('gives accuracy to exactly the eligible moves in the band whose secondaries can miss', () => {
        const { min, max } = BALANCE.moveRanks.accuracyBase;
        for (const id of allDexMoveIds()) {
            const rule = moveRankRule(id);
            if (!rule.eligible) {
                expect(rule.gainsAccuracy, id).toBe(false);
                continue;
            }
            const accuracy = getPMDMove(id).accuracy;
            const sureRider = getMoveMechanics(id).effects.some(effect => effect.chance >= 1);
            expect(rule.gainsAccuracy, id).toBe(accuracy >= min && accuracy <= max && !sureRider);
            for (const step of rule.steps) {
                expect(accuracy + step.accuracyBonus, id).toBeLessThanOrEqual(Math.max(accuracy, 95));
            }
        }
    });
});

describe('moveRankRule: max PP (§3.3)', () => {
    it('adds 1 at ranks 3 and 4 and 2 at rank 5, flat', () => {
        expect(moveRankRule('tackle').steps.map(step => step.ppBonus)).toEqual([0, 0, 1, 1, 2]);
        expect(moveRankRule('focusblast').steps.map(step => step.ppBonus)).toEqual([0, 0, 1, 1, 2]);
    });
});

describe('moveRankRule: which moves rank (§3.5)', () => {
    const NEUTRAL = { powerPercent: 0, powerScale: 1, accuracyBonus: 0, ppBonus: 0 };

    function expectExcluded(id: string, exclusion: string): void {
        const rule = moveRankRule(id);
        expect(rule.eligible, id).toBe(false);
        expect(rule.exclusion, id).toBe(exclusion);
        expect(rule.gainsAccuracy, id).toBe(false);
        for (const step of rule.steps) expect(step, id).toMatchObject(NEUTRAL);
    }

    it('excludes status moves, Beat Up and Fling (EoS’s "Other") among them', () => {
        for (const id of ['growl', 'swordsdance', 'toxic', 'beatup', 'fling']) expectExcluded(id, 'status');
    });

    it('excludes the fixed-damage moves the doc names', () => {
        for (const id of [
            'sonicboom', 'dragonrage', 'seismictoss', 'nightshade', 'psywave', 'superfang', 'naturesmadness',
            'ruination', 'guardianofalola', 'endeavor', 'finalgambit', 'explosion', 'selfdestruct', 'mistyexplosion',
        ]) {
            expectExcluded(id, 'fixed');
        }
    });

    it('excludes the one-hit KOs', () => {
        for (const id of ['fissure', 'guillotine', 'sheercold', 'horndrill']) expectExcluded(id, 'ohko');
    });

    it('excludes the moves that deal a number of their own: Magnitude, Return, Frustration', () => {
        expectExcluded('magnitude', 'magnitude');
        expectExcluded('return', 'iq');
        expectExcluded('frustration', 'iq');
    });

    it('excludes the counter family', () => {
        for (const id of ['counter', 'mirrorcoat', 'metalburst', 'bide', 'comeuppance', 'payback', 'revenge', 'avalanche']) {
            expectExcluded(id, 'resolver');
        }
    });

    it('excludes Struggle and an id no dex knows', () => {
        expectExcluded('struggle', 'not-a-move');
        expectExcluded('nosuchmove', 'not-a-move');
    });

    it('derives the exclusions from the data: every powerless override row, every Status move', () => {
        for (const [id, row] of Object.entries(PMD_MOVE_OVERRIDES)) {
            if (!row.damageRule || !POWERLESS.has(row.damageRule)) continue;
            expect(moveRankRule(id).eligible, id).toBe(false);
        }
        for (const id of allDexMoveIds()) {
            const rule = moveRankRule(id);
            if (id === 'struggle') continue;
            const category = categoryOf(id);
            if (category === 'Status') expect(rule.exclusion, id).toBe('status');
            const damageRule = PMD_MOVE_OVERRIDES[id]?.damageRule;
            const powerless = !!damageRule && POWERLESS.has(damageRule);
            if (category !== null && category !== 'Status' && !powerless) expect(rule.eligible, id).toBe(true);
        }
    });

    it('accepts a display name as well as a dex id', () => {
        expect(moveRankRule('Seismic Toss')).toBe(moveRankRule('seismictoss'));
        expect(moveRankRule('Thunderbolt').eligible).toBe(true);
    });
});

/** The damage rules that resolve to no power (doc 87 §3.5): fixed damage, one-hit KO, the counter family, Magnitude, IQ. */
const POWERLESS: ReadonlySet<string> = new Set(['fixed', 'ohko', 'resolver', 'magnitude', 'iq']);

/** Every move id any generation the adapter walks knows. */
function allDexMoveIds(): string[] {
    const ids = new Set<string>();
    for (let gen = 3; gen <= 9; gen++) {
        for (const move of pmdGenerations.get(gen as 3 | 4 | 5 | 6 | 7 | 8 | 9).moves) ids.add(move.id);
    }
    return [...ids];
}

/** The adapter's category, or null for a move it refuses (a damaging move with no power and no rule). */
function categoryOf(id: string): string | null {
    try {
        return getPMDMove(id).category;
    } catch {
        return null;
    }
}
