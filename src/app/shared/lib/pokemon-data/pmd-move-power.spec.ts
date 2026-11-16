import { describe, expect, it, vi } from 'vitest';

import { pmdGenerations } from './pmd-generations';
import { getPMDMove } from './pmd-move-adapter';
import { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';
import { assertMovePower, resolveMovePower, rollMagnitude } from './pmd-move-power';
import { calculatePMDDamage } from './pmd-damage';
import { DEFAULT_PMD_STAT_STAGES } from './pmd-types';
import { seedGameplayRng, setGameplayRng } from '../../../features/dungeon/lib/rng';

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

    it.each(zeroPowerMoves.filter(id => PMD_MOVE_OVERRIDES[id]?.damageRule === 'mainline'))(
        '%s has a working explicit calculator rule despite zero dex power', id => {
            expect(calculatePMDDamage('Geodude', 'Squirtle', id).damage[1]).toBeGreaterThan(1);
        },
    );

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
        psywavePercent: 100, presentPower: 80, dungeonId: 'tiny-woods',
    };

    it.each(zeroPowerMoves.filter(id =>
        ['fixed', 'ohko', 'present', 'hidden-power', 'natural-gift']
            .includes(PMD_MOVE_OVERRIDES[id]?.damageRule ?? '')))(
        '%s resolves from the real bodies it is handed', id => {
            // Geodude into Squirtle: no 0x match-up for any of these types.
            expect(calculatePMDDamage('Geodude', 'Squirtle', id, real).damage[1]).toBeGreaterThan(0);
        },
    );

    it('fixed damage carries no variance and no multiplier, only the 0x immunity', () => {
        const toss = calculatePMDDamage('Machop', 'Geodude', 'Seismic Toss', real);
        expect(toss.damageRolls.every(roll => roll === 20)).toBe(true);
        expect(toss.typeEffectiveness).toBe(1);
        const ghost = calculatePMDDamage('Machop', 'Gastly', 'Seismic Toss', real);
        expect(ghost.damage).toEqual([0, 0]);
        expect(ghost.typeEffectiveness).toBe(0);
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
        expect(move.basePower).toBe(2);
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
            magnitudeLevel, defenderDigging: true,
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
            .toMatchObject({ power: 1, attackStageBonus: 10, ignoreDefenseBoosts: true });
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
