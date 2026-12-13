import { CALC_OWN_POWER, calculatePMDDamage, explainPMDDamage } from './pmd-damage';
import { moveRankRule, moveRankStep, rankedPower, type MoveRank } from './move-ranks';
import { pmdGenerations } from './pmd-generations';
import type { PMDDamageContext } from './pmd-types';

/**
 * Move ranks in the damage path (doc 87 §3.1, MR-3): `PMDDamageContext.
 * moveRank` scales the power this use resolved to before the calc sees it,
 * and rank 1, an absent rank and a move that does not rank change nothing.
 */

/** Everything a variable or fixed move can ask for, so any move resolves. */
const CONTEXT: Partial<PMDDamageContext> = {
    attackerLevel: 30,
    defenderLevel: 30,
    attackerHp: 50,
    defenderHp: 50,
    magnitudeLevel: 7,
    stockpileCount: 1,
    presentPower: 40,
    psywaveRatio: 128,
    movePpFraction: 1,
    attackerIq: 0,
    dungeonId: 'tiny-woods',
};

function powerAt(moveName: string, rank: MoveRank | undefined, extra: Partial<PMDDamageContext> = {}): number | undefined {
    return explainPMDDamage('Snorlax', 'Snorlax', moveName, { ...CONTEXT, ...extra, moveRank: rank }).trace.power;
}

describe('move ranks in the damage path (doc 87 §3.1)', () => {
    it('scales the power by the rank, rounded to the nearest whole number', () => {
        expect([1, 2, 3, 4, 5].map(r => powerAt('Tackle', r as MoveRank))).toEqual([40, 41, 42, 43, 44]);
        expect([1, 2, 3, 4, 5].map(r => powerAt('Thunderbolt', r as MoveRank))).toEqual([90, 92, 95, 97, 99]);
        expect([1, 2, 3, 4, 5].map(r => powerAt('Hydro Pump', r as MoveRank))).toEqual([110, 113, 116, 118, 121]);
    });

    it('scales each hit of a multi-hit move', () => {
        expect([1, 2, 3, 4, 5].map(r => powerAt('Fury Attack', r as MoveRank, { hitsOverride: 1 }))).toEqual([15, 15, 16, 16, 17]);
    });

    it("scales a variable move's power and keeps its rule", () => {
        // Flail at a quarter HP: the rule's ×scalar stays, on the ranked power.
        const low = { attackerHpFraction: 0.2 };
        const r1 = explainPMDDamage('Snorlax', 'Snorlax', 'Flail', { ...CONTEXT, ...low });
        const r5 = explainPMDDamage('Snorlax', 'Snorlax', 'Flail', { ...CONTEXT, ...low, moveRank: 5 });
        expect(r1.trace.power).toBe(40);
        expect(r5.trace.power).toBe(44);
        const rule = (t: typeof r1.trace) => t.modifiers.find(m => m.id === 'move-rule')?.factor;
        expect(rule(r5.trace)).toBe(rule(r1.trace));
    });

    it("keeps a floor's retype beside a ranked power (Ion Deluge)", () => {
        const r5 = explainPMDDamage('Snorlax', 'Snorlax', 'Tackle', { ...CONTEXT, moveType: 'Electric', moveRank: 5 });
        expect(r5.trace.power).toBe(44);
        expect(r5.trace.moveType).toBe('Electric');
    });

    it('hits harder at rank 5 than at rank 1', () => {
        const r1 = calculatePMDDamage('Snorlax', 'Snorlax', 'Body Slam', CONTEXT);
        const r5 = calculatePMDDamage('Snorlax', 'Snorlax', 'Body Slam', { ...CONTEXT, moveRank: 5 });
        expect(r5.damage[0]).toBeGreaterThan(r1.damage[0]);
        expect(r5.damage[1]).toBeGreaterThan(r1.damage[1]);
    });

    it('changes nothing at rank 1, with no rank, or for a move that does not rank', () => {
        for (const name of ['Tackle', 'Flail', 'Fury Attack', 'Stored Power']) {
            const none = explainPMDDamage('Snorlax', 'Snorlax', name, CONTEXT);
            expect(explainPMDDamage('Snorlax', 'Snorlax', name, { ...CONTEXT, moveRank: 1 })).toEqual(none);
        }
        // Fixed damage, a one-hit KO and a status move (doc 87 §3.5).
        for (const name of ['Seismic Toss', 'Night Shade', 'Dragon Rage', 'Fissure']) {
            expect(moveRankRule(name).eligible).toBe(false);
            const none = explainPMDDamage('Snorlax', 'Snorlax', name, CONTEXT);
            expect(explainPMDDamage('Snorlax', 'Snorlax', name, { ...CONTEXT, moveRank: 5 })).toEqual(none);
        }
    });

    it('holds a rank off the wire to 1..5', () => {
        const top = explainPMDDamage('Snorlax', 'Snorlax', 'Tackle', { ...CONTEXT, moveRank: 5 });
        expect(explainPMDDamage('Snorlax', 'Snorlax', 'Tackle', { ...CONTEXT, moveRank: 99 })).toEqual(top);
        const none = explainPMDDamage('Snorlax', 'Snorlax', 'Tackle', CONTEXT);
        expect(explainPMDDamage('Snorlax', 'Snorlax', 'Tackle', { ...CONTEXT, moveRank: -3 })).toEqual(none);
        expect(explainPMDDamage('Snorlax', 'Snorlax', 'Tackle', { ...CONTEXT, moveRank: Number.NaN })).toEqual(none);
    });

    it("scales the damage of a move whose power the calc works out by name", () => {
        // A strong user on a frail target, so a tenth more shows in whole HP.
        const strong = { ...CONTEXT, attackerLevel: 60, defenderLevel: 10 };
        const r1 = explainPMDDamage('Mewtwo', 'Caterpie', 'Stored Power', strong);
        const r5 = explainPMDDamage('Mewtwo', 'Caterpie', 'Stored Power', { ...strong, moveRank: 5 });
        expect(r5.trace.power).toBe(r1.trace.power);
        expect(r5.trace.modifiers).toContainEqual(
            expect.objectContaining({ id: 'move-rank', factor: moveRankStep('storedpower', 5).powerScale }),
        );
        expect(r5.result.damage[1]).toBeGreaterThan(r1.result.damage[1]);
    });

    it('reaches every rankable move: through its power, or through CALC_OWN_POWER', () => {
        const unreached: string[] = [];
        const listedNeedlessly: string[] = [];
        for (const move of pmdGenerations.get(9).moves) {
            // Z-moves and Max moves: no learnset teaches one, and the calc
            // gives them no power of their own outside a Z or Max turn.
            if (!moveRankRule(move.id).eligible || move.isZ || move.isMax) continue;
            const r1 = powerAt(move.name, 1);
            const r5 = powerAt(move.name, 5);
            if (r1 === undefined || r5 === undefined) {
                unreached.push(`${move.name}: no power`);
                continue;
            }
            if (CALC_OWN_POWER.has(move.id)) {
                if (r5 !== r1) listedNeedlessly.push(move.name);
                continue;
            }
            // Within one of the ranked power: the calc's own multiplier on
            // top (Collision Course's ×1.33) rounds after the rank does.
            const want = rankedPower(r1, moveRankStep(move.id, 5));
            if (r5 === r1 || Math.abs(r5 - want) > 1) unreached.push(`${move.name}: ${r1} -> ${r5}, want ${want}`);
        }
        expect(unreached).toEqual([]);
        expect(listedNeedlessly).toEqual([]);
    });
});
