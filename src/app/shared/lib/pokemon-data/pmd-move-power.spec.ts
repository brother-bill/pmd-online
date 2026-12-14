import { describe, expect, it, vi } from 'vitest';

import { pmdGenerations } from './pmd-generations';
import { getPMDMove } from './pmd-move-adapter';
import { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';
import { assertMovePower, moveDamageRule, resolveMovePower, rollMagnitude, rollPsywave } from './pmd-move-power';
import { calculatePMDDamage } from './pmd-damage';
import { DEFAULT_PMD_STAT_STAGES } from './pmd-types';
import { seedGameplayRng, setGameplayRng } from '../util/rng';

// Audit the entire available dex, a superset of level-up/TM/enemy moves.
// Walk EVERY generation getPMDMove can reach, including old versions of
// moves that gained a fixed base power later (Hidden Power in particular).
const zeroPowerMoves = [...new Set(Array.from({ length: 7 }, (_, i) => i + 3)
    .flatMap(gen => [...pmdGenerations.get(gen).moves]
        .filter(move => move.category !== 'Status' && move.basePower === 0)
        .map(move => move.id)))].sort();

describe('zero-power damaging move audit', () => {
    it('every data-derived zero-power move has an explicit rule', () => {
        expect(zeroPowerMoves.length).toBeGreaterThan(40);
        expect(zeroPowerMoves.filter(id => !PMD_MOVE_OVERRIDES[id]?.damageRule)).toEqual([]);
        for (const id of zeroPowerMoves) expect(() => assertMovePower(getPMDMove(id))).not.toThrow();
    });

    it('no damaging move hands its power to the calc\'s own variable formula', () => {
        // Each zero-power move names this game's rule; none is a bare delegation (doc 83 §3.2).
        for (const id of zeroPowerMoves) {
            expect(PMD_MOVE_OVERRIDES[id]?.damageRule, id).toBeDefined();
        }
    });

    it('rejects and diagnoses a new damaging zero-power move', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            expect(() => assertMovePower({ id: 'newmove', basePower: 0, category: 'Physical' }))
                .toThrow(/no positive power or damage rule/);
            expect(log).toHaveBeenCalledWith(expect.stringContaining('newmove'));
            expect(() => assertMovePower({ id: 'newstatus', basePower: 0, category: 'Status' }))
                .not.toThrow();
        } finally { log.mockRestore(); }
    });

    it.each(zeroPowerMoves.filter(id => PMD_MOVE_OVERRIDES[id]?.damageRule === 'resolver'))(
        '%s belongs to the turn system, never the zero-power formula', id => {
            const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            try {
                expect(() => calculatePMDDamage('Geodude', 'Squirtle', id)).toThrow(/turn-system effect/);
            } finally { log.mockRestore(); }
        },
    );
});

describe('the fixed, one-hit-KO and variable families', () => {
    const real = {
        attackerLevel: 20, defenderLevel: 20, attackerHp: 30, defenderHp: 50,
        psywaveRatio: 256, presentPower: 80, dungeonId: 'tiny-woods',
    };

    it.each(zeroPowerMoves.filter(id =>
        ['fixed', 'ohko', 'present', 'hidden-power', 'natural-gift']
            .includes(PMD_MOVE_OVERRIDES[id]?.damageRule ?? '')))(
        '%s resolves from the real bodies it is handed', id => {
            // Geodude into Squirtle: no 0x match-up for any of these types.
            expect(calculatePMDDamage('Geodude', 'Squirtle', id, real).damage[1]).toBeGreaterThan(0);
        },
    );

    it('fixed damage carries no variance and no multiplier, and reads no type at all (EoS, #5647)', () => {
        const toss = calculatePMDDamage('Machop', 'Geodude', 'Seismic Toss', real);
        expect(toss.damageRolls.every(roll => roll === 20)).toBe(true);
        expect(toss.typeEffectiveness).toBe(1);
        // A main-series immunity does not stop it: Seismic Toss and Sonic
        // Boom hit a Ghost in full, Night Shade a Normal type.
        const ghost = calculatePMDDamage('Machop', 'Gastly', 'Seismic Toss', real);
        expect(ghost.damage).toEqual([20, 20]);
        expect(ghost.typeEffectiveness).toBe(1);
        expect(calculatePMDDamage('Voltorb', 'Gastly', 'Sonic Boom', real).damage).toEqual([20, 20]);
        expect(calculatePMDDamage('Gastly', 'Rattata', 'Night Shade', real).damage).toEqual([20, 20]);
        expect(calculatePMDDamage('Eevee', 'Gastly', 'Return', { ...real, attackerIq: 0 }).typeEffectiveness).toBe(1);
    });

    it('a one-hit KO still fails on a main-series immune matchup (EoS DoMoveOhko), unlike a damaging move', () => {
        const drill = calculatePMDDamage('Rhyhorn', 'Gastly', 'Horn Drill', { ...real, defenderHp: 30 });
        expect(drill.damage).toEqual([0, 0]);
        expect(drill.typeEffectiveness).toBe(0);
        expect(calculatePMDDamage('Diglett', 'Pidgey', 'Fissure', { ...real, defenderHp: 30 }).damage).toEqual([0, 0]);
        expect(calculatePMDDamage('Krabby', 'Rattata', 'Guillotine', { ...real, defenderHp: 30 }).damage).toEqual([30, 30]);
    });

    it('refuses to guess the real HP', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            expect(() => calculatePMDDamage('Rattata', 'Squirtle', 'Super Fang', { attackerLevel: 5 }))
                .toThrow(/defenderHp/);
            expect(() => calculatePMDDamage('Diglett', 'Squirtle', 'Fissure')).toThrow(/defenderHp/);
        } finally { log.mockRestore(); }
    });

    it('Hidden Power and Natural Gift reach the calc with their own type', () => {
        // Natural Gift with a Cheri Berry is Fire: super effective on Bulbasaur.
        expect(calculatePMDDamage('Snorlax', 'Bulbasaur', 'Natural Gift', {
            ...real, naturalGiftItem: 'Cheri Berry',
        }).typeEffectiveness).toBeGreaterThan(1);
        expect(calculatePMDDamage('Snorlax', 'Bulbasaur', 'Natural Gift', real).typeEffectiveness).toBe(1);
    });
});

describe('EoS variable damage', () => {
    it.each(['Flail', 'Reversal'])('%s uses HP tiers, including their boundaries', name => {
        const move = getPMDMove(name);
        expect(move.basePower).toBe(40);
        expect([1, 0.5001, 0.5, 0.2501, 0.25, 0.01].map(attackerHpFraction =>
            resolveMovePower(move, { attackerHpFraction }, 10).scalar)).toEqual([1, 1, 1.5, 1.5, 2, 2]);
    });

    it.each(['Crush Grip', 'Wring Out'])('%s gets weaker with target HP', name => {
        expect([1, 0.75, 0.5, 0.25].map(defenderHpFraction =>
            resolveMovePower(getPMDMove(name), { defenderHpFraction }, 10).scalar))
            .toEqual([1, 0.5, 51 / 256, 25 / 256]);
    });

    it.each(['Low Kick', 'Grass Knot'])('%s uses EoS weight class boundaries', name => {
        expect([19.9, 20, 29.9, 30, 50, 80, 199.9, 200].map(weight =>
            resolveMovePower(getPMDMove(name), {}, weight).scalar))
            .toEqual([153 / 256, 179 / 256, 179 / 256, 204 / 256, 1, 332 / 256, 332 / 256, 358 / 256]);
    });

    it('Gyro Ball doubles for Half Speed, not a species speed ratio', () => {
        const plain = calculatePMDDamage('Geodude', 'Squirtle', 'Gyro Ball');
        const slow = calculatePMDDamage('Geodude', 'Squirtle', 'Gyro Ball', {
            attackerHalfSpeed: true,
        });
        expect(slow.damage[1]).toBeGreaterThanOrEqual(plain.damage[1] * 2 - 1);
    });

    it('Flail applies EoS multipliers once, without Smogon replacing the power', () => {
        const plain = calculatePMDDamage('Magikarp', 'Squirtle', 'Flail');
        const low = calculatePMDDamage('Magikarp', 'Squirtle', 'Flail', { attackerHpFraction: 0.2 });
        expect(low.damage[1]).toBeGreaterThanOrEqual(plain.damage[1] * 2 - 1);
        expect(low.damage[1]).toBeLessThanOrEqual(plain.damage[1] * 2 + 1);
    });

    it('Magnitude consumes one seeded draw per use, none per target calculation', () => {
        seedGameplayRng(123);
        const first = rollMagnitude();
        seedGameplayRng(123);
        expect(rollMagnitude()).toBe(first);
        const rng = vi.fn(() => 0.5);
        setGameplayRng(rng);
        const magnitudeLevel = rollMagnitude();
        expect(magnitudeLevel).toBe(7);
        const a = calculatePMDDamage('Geodude', 'Squirtle', 'Magnitude', { magnitudeLevel });
        const b = calculatePMDDamage('Geodude', 'Squirtle', 'Magnitude', { magnitudeLevel, isCritical: true });
        expect(a.damage).toEqual([37, 37]);
        expect(b.damage).toEqual(a.damage);
        expect(rng).toHaveBeenCalledTimes(1);
        expect(calculatePMDDamage('Geodude', 'Squirtle', 'Magnitude', {
            magnitudeLevel, defenderHiddenIn: 'underground',
        }).damage).toEqual([75, 75]);
    });

    it('requires the host result instead of rerolling Magnitude per target', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            expect(() => calculatePMDDamage('Geodude', 'Squirtle', 'Magnitude'))
                .toThrow(/magnitudeLevel/);
        } finally { log.mockRestore(); }
    });

    it('Return and Frustration read IQ and bypass damage variance', () => {
        expect(calculatePMDDamage('Eevee', 'Squirtle', 'Return', { attackerIq: 0 }).damage).toEqual([5, 5]);
        expect(calculatePMDDamage('Eevee', 'Squirtle', 'Return', { attackerIq: 700 }).damage).toEqual([45, 45]);
        expect(calculatePMDDamage('Eevee', 'Squirtle', 'Frustration', { attackerIq: 0 }).damage).toEqual([45, 45]);
    });

    it('Punishment counts positive stages, caps them, and ignores boosted Defense', () => {
        const defenderStatStages = { ...DEFAULT_PMD_STAT_STAGES, atk: 14, def: 18, spAtk: 1 };
        expect(resolveMovePower(getPMDMove('Punishment'), { defenderStatStages }, 1))
            .toMatchObject({ power: 60, attackStageBonus: 10, ignoreDefenseBoosts: true });
        const normal = calculatePMDDamage('Sableye', 'Squirtle', 'Punishment');
        const boosted = calculatePMDDamage('Sableye', 'Squirtle', 'Punishment', { defenderStatStages });
        expect(boosted.damage[1]).toBeGreaterThan(normal.damage[1]);
    });

    it('Trump Card uses PP fractions and Spit Up uses stock count', () => {
        expect([1, 0.7, 0.5, 0.2].map(movePpFraction =>
            resolveMovePower(getPMDMove('Trump Card'), { movePpFraction }, 1).scalar))
            .toEqual([1, 1.5, 2, 2.5]);
        expect(resolveMovePower(getPMDMove('Spit Up'), { stockpileCount: 3 }, 1).power).toBe(60);
    });
});

/**
 * Each variable power on @smogon/calc's scale (doc 83 §6(a)), never an EoS
 * power bar: the main series' power at the point where EoS's multiplier is
 * ×1. The bars (Flail 2, Wring Out 1, Low Kick 7) fed to this formula dealt
 * 1 to 3 damage.
 */
describe('the power each EoS tier multiplies', () => {
    it.each([
        ['Flail', 40], ['Reversal', 40], ['Crush Grip', 120], ['Wring Out', 120],
        ['Low Kick', 80], ['Grass Knot', 80], ['Gyro Ball', 26], ['Trump Card', 40],
        ['Punishment', 60], ['Eruption', 150], ['Water Spout', 150],
    ])('%s multiplies %s power', (name, power) => {
        expect(getPMDMove(name).basePower).toBe(power);
    });

    it('a ×1 Flail now hits as hard as a Tackle', () => {
        const tackle = calculatePMDDamage('Magikarp', 'Squirtle', 'Tackle').damage;
        expect(calculatePMDDamage('Magikarp', 'Squirtle', 'Flail').damage).toEqual(tackle);
    });
});

describe('the EoS fixed and HP rules (Bulbapedia, each move\'s Explorers row)', () => {
    const real = { attackerLevel: 30, defenderLevel: 30, attackerHp: 40, defenderHp: 40 };

    it.each(['Eruption', 'Water Spout'])('%s falls off with the user\'s HP on EoS tiers, not 150 × HP ÷ max HP', name => {
        expect([1, 0.7501, 0.75, 0.5001, 0.5, 0.2501, 0.25, 0.01].map(attackerHpFraction =>
            resolveMovePower(getPMDMove(name), { attackerHpFraction }, 10)))
            .toEqual([1, 1, 0.5, 0.5, 51 / 256, 51 / 256, 25 / 256, 25 / 256].map(scalar => ({ power: 150, scalar })));
    });

    it('Psywave is 128/256 to 383/256 of the level, one draw of 256', () => {
        seedGameplayRng(9);
        const rng = vi.fn(() => 0);
        setGameplayRng(rng);
        expect(rollPsywave()).toBe(128);
        expect(rng).toHaveBeenCalledTimes(1);
        setGameplayRng(() => 0.9999);
        expect(rollPsywave()).toBe(383);
        const at = (psywaveRatio: number) => resolveMovePower(getPMDMove('Psywave'), { ...real, psywaveRatio }, 10);
        expect(at(128)).toMatchObject({ fixedDamage: 15, fixedTypeModifiers: true });
        expect(at(383).fixedDamage).toBe(44);
        expect(at(128).fixedImmunityOnly).toBeUndefined();
        expect(at(128).fixedIgnoresType).toBeUndefined();
        expect(resolveMovePower(getPMDMove('Psywave'), { ...real, attackerLevel: 1, psywaveRatio: 128 }, 10).fixedDamage)
            .toBe(1);
    });

    it('Psywave takes type matchup and STAB, as in EoS', () => {
        const neutral = calculatePMDDamage('Drowzee', 'Rattata', 'Psywave', { ...real, psywaveRatio: 256 });
        expect(neutral.damage).toEqual([45, 45]); // 30, Psychic STAB
        expect(neutral.isSTAB).toBe(true);
        const strong = calculatePMDDamage('Drowzee', 'Machop', 'Psywave', { ...real, psywaveRatio: 256 });
        expect(strong.damage[0]).toBeGreaterThan(45);
    });

    it('Super Fang halves the real HP rounded down, so 1 HP is a failure (0), never a knockout', () => {
        const fang = (defenderHp: number) =>
            resolveMovePower(getPMDMove('Super Fang'), { ...real, defenderHp }, 10).fixedDamage;
        expect([1, 2, 3, 41].map(fang)).toEqual([0, 1, 1, 20]);
    });

    it('Endeavor and the flat and level rules are already EoS\'s', () => {
        const fixed = (name: string, extra = {}) =>
            resolveMovePower(getPMDMove(name), { ...real, ...extra }, 10).fixedDamage;
        expect(fixed('Sonic Boom')).toBe(20);
        expect(fixed('Dragon Rage')).toBe(30);
        expect(fixed('Seismic Toss')).toBe(30);
        expect(fixed('Night Shade')).toBe(30);
        expect(fixed('Endeavor', { attackerHp: 10, defenderHp: 40 })).toBe(30);
        expect(fixed('Endeavor', { attackerHp: 40, defenderHp: 40 })).toBe(0);
    });

    it.each(['Fissure', 'Guillotine', 'Sheer Cold', 'Horn Drill'])('%s carries EoS\'s 20%% accuracy', name => {
        expect(getPMDMove(name).accuracy).toBe(20);
    });
});

/**
 * Doc 83's rule for the moves EoS never had: the nearest EoS sibling's rule,
 * each move's own main-series power at the sibling's ×1 point, and the later
 * Mystery Dungeon games' reading where they have the move.
 */
describe('the moves EoS never had, on their EoS sibling\'s rule', () => {
    const real = { attackerLevel: 30, defenderLevel: 30, attackerHp: 40, defenderHp: 40 };

    it.each([
        ['Electro Ball', 'faster-user'], ['Venoshock', 'poisoned-target'], ['Heavy Slam', 'weight-ratio'], ['Heat Crash', 'weight-ratio'],
        ['Hard Press', 'target-hp'], ['Nature\'s Madness', 'fixed'], ['Ruination', 'fixed'],
        ['Guardian of Alola', 'fixed'], ['Final Gambit', 'fixed'], ['Acrobatics', 'empty-hand'],
    ])('%s is on the %s rule', (name, rule) => {
        expect(moveDamageRule(getPMDMove(name).id)).toBe(rule);
    });

    it('Electro Ball: 60 power, ×1.5 when the user\'s travel speed is above the target\'s (Gyro Ball turned round)', () => {
        const move = getPMDMove('Electro Ball');
        expect(resolveMovePower(move, {}, 10)).toEqual({ power: 60, scalar: 1 });
        expect(resolveMovePower(move, { attackerFaster: true }, 10)).toEqual({ power: 60, scalar: 1.5 });
    });

    it('Acrobatics: the dex\'s 55, ×2 only when the user holds no item (Super Mystery Dungeon)', () => {
        const move = getPMDMove('Acrobatics');
        expect(resolveMovePower(move, { attackerHoldsItem: false }, 10)).toEqual({ power: 55, scalar: 2 });
        expect(resolveMovePower(move, { attackerHoldsItem: true }, 10)).toEqual({ power: 55, scalar: 1 });
        // A caller that names an item and says nothing else holds one; one that names none is an empty hand.
        expect(resolveMovePower(move, { attackerItem: 'Leftovers' }, 10).scalar).toBe(1);
        expect(resolveMovePower(move, {}, 10).scalar).toBe(2);
    });

    it('Acrobatics: the calc doubles an empty hand once, and a holder not at all', () => {
        const base = {
            attackerLevel: 30, defenderLevel: 30,
            attackerStatStages: DEFAULT_PMD_STAT_STAGES, defenderStatStages: DEFAULT_PMD_STAT_STAGES,
        };
        const empty = calculatePMDDamage('Fletchling', 'Rattata', 'Acrobatics', { ...base, attackerHoldsItem: false });
        const holder = calculatePMDDamage('Fletchling', 'Rattata', 'Acrobatics', { ...base, attackerHoldsItem: true });
        const named = calculatePMDDamage('Fletchling', 'Rattata', 'Acrobatics', { ...base, attackerItem: 'Leftovers' });
        expect(named.damageRolls).toEqual(holder.damageRolls);
        // Doubled once: not the calc's own ×2 under the rule's.
        holder.damageRolls.forEach((roll, i) =>
            expect(Math.abs(empty.damageRolls[i] - 2 * roll)).toBeLessThanOrEqual(1));
    });

    it('Venoshock: the dex\'s 65 power, ×2 on a poisoned or badly poisoned target (GtI, SMD)', () => {
        const move = getPMDMove('Venoshock');
        expect(resolveMovePower(move, {}, 10)).toEqual({ power: 65, scalar: 1 });
        expect(resolveMovePower(move, { defenderHasStatus: true }, 10)).toEqual({ power: 65, scalar: 1 });
        expect(resolveMovePower(move, { defenderPoisoned: true }, 10)).toEqual({ power: 65, scalar: 2 });
    });

    it.each(['Heavy Slam', 'Heat Crash'])('%s: 40 power over the main series\' weight-ratio classes', name => {
        const move = getPMDMove(name);
        // [target kg, user kg] → the multiplier on 40: 40 / 60 / 80 / 100 / 120 power.
        expect([[51, 100], [50, 100], [34, 100], [33, 100], [26, 100], [25, 100], [21, 100], [20, 100], [1, 100]]
            .map(([target, user]) => resolveMovePower(move, {}, target, user).scalar))
            .toEqual([1, 1.5, 1.5, 2, 2, 2.5, 2.5, 3, 3]);
        expect(resolveMovePower(move, {}, 10, 100).power).toBe(40);
    });

    it('Heavy Slam needs the user\'s weight, as the other rules need their context', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            expect(() => resolveMovePower(getPMDMove('Heavy Slam'), {}, 10)).toThrow(/weight/);
        } finally { log.mockRestore(); }
    });

    it('Hard Press: Wring Out\'s EoS tiers on 100 power', () => {
        expect([1, 0.75, 0.5, 0.25].map(defenderHpFraction =>
            resolveMovePower(getPMDMove('Hard Press'), { defenderHpFraction }, 10)))
            .toEqual([1, 0.5, 51 / 256, 25 / 256].map(scalar => ({ power: 100, scalar })));
    });

    it('Nature\'s Madness, Ruination and Guardian of Alola take Super Fang\'s rule: never a knockout', () => {
        const at = (name: string, defenderHp: number) =>
            resolveMovePower(getPMDMove(name), { ...real, defenderHp }, 10).fixedDamage;
        for (const name of ['Nature\'s Madness', 'Ruination', 'Guardian of Alola']) {
            expect(at(name, 1), name).toBe(0);
            for (const hp of [2, 3, 7, 100]) expect(at(name, hp)!, `${name} on ${hp}`).toBeLessThan(hp);
        }
        expect(at('Guardian of Alola', 40)).toBe(30);
    });

    it('Final Gambit spends the user\'s real HP (the faint is the self-KO rule\'s)', () => {
        expect(resolveMovePower(getPMDMove('Final Gambit'), { ...real, attackerHp: 17 }, 10).fixedDamage).toBe(17);
    });
});
