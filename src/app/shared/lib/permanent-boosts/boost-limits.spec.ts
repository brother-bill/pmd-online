import { SPECIES_CATALOG } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { pmdGenerations } from '../pokemon-data';
import {
    boostCopiesThatCount,
    boostLimit,
    boostRoom,
    countedBoost,
    heldToMaxHp,
    ownStat,
} from './boost-limits';

const COMBAT = ['atk', 'def', 'spAtk', 'spDef'] as const;

describe('the limit on permanent boosts (owner, 2026-12-29)', () => {
    it('leaves every species at least 50 of room in each combat stat', () => {
        const tight: string[] = [];
        for (const { name } of SPECIES_CATALOG) {
            if (!pmdGenerations.get(9).species.get(name)) continue;
            for (const stat of COMBAT) if (boostLimit(name, stat) < 50) tight.push(`${name} ${stat}`);
        }
        expect(tight).toEqual([]);
    });

    it('is the same total for a weak and a strong species', () => {
        for (const name of ['Magikarp', 'Kartana', 'Shuckle', 'Mewtwo']) {
            expect(ownStat(name, 'atk', 100)! + boostLimit(name, 'atk')).toBe(BALANCE.boostLimits.attack);
            expect(ownStat(name, 'spDef', 100)! + boostLimit(name, 'spDef')).toBe(BALANCE.boostLimits.defense);
            expect(ownStat(name, 'maxHp', 100)! + boostLimit(name, 'maxHp')).toBe(BALANCE.boostLimits.maxHp);
        }
        // The two the owner measured from: the highest Attack and Defense there are.
        expect(ownStat('Kartana', 'atk', 100)).toBe(382);
        expect(ownStat('Shuckle', 'def', 100)).toBe(480);
    });

    it('is never above 0 for Speed', () => {
        for (const name of ['Magikarp', 'Ninjask', 'Shuckle']) expect(boostLimit(name, 'speed')).toBe(0);
        expect(countedBoost('Ninjask', 'speed', 40)).toBe(0);
    });

    it('measures a battle form on its base species, and a regional form as itself', () => {
        expect(boostLimit('Aggron-Mega', 'def')).toBe(boostLimit('Aggron', 'def'));
        expect(boostLimit('Eternatus-Eternamax', 'def')).toBe(boostLimit('Eternatus', 'def'));
        expect(boostLimit('Groudon-Primal', 'atk')).toBe(boostLimit('Groudon', 'atk'));
        expect(boostLimit('Raichu-Alola', 'spAtk')).toBe(450 - ownStat('Raichu-Alola', 'spAtk', 100)!);
        expect(boostLimit('Raichu-Alola', 'spAtk')).not.toBe(boostLimit('Raichu', 'spAtk'));
    });

    it('counts a boost up to the limit, and nothing that is no boost', () => {
        const limit = boostLimit('Pikachu', 'atk');
        expect(countedBoost('Pikachu', 'atk', limit - 1)).toBe(limit - 1);
        expect(countedBoost('Pikachu', 'atk', limit + 1)).toBe(limit);
        for (const odd of [undefined, Number.NaN, Infinity, -4]) expect(countedBoost('Pikachu', 'atk', odd)).toBe(0);
        expect(countedBoost('No Such Species', 'atk', 5)).toBe(5);
        expect(countedBoost('No Such Species', 'atk', 9999)).toBeLessThan(450);
    });

    it('takes a Life Seed while any of it would count', () => {
        const limit = boostLimit('Chansey', 'maxHp');
        expect(limit % BALANCE.lifeSeedMaxHp).toBeGreaterThan(0);
        const eaten = limit - 2;
        expect(boostRoom('Chansey', 'maxHp', eaten)).toBe(2);
        expect(boostCopiesThatCount('Chansey', 'maxHp', eaten, BALANCE.lifeSeedMaxHp)).toBe(1);
        expect(boostCopiesThatCount('Chansey', 'maxHp', eaten + 5, BALANCE.lifeSeedMaxHp)).toBe(0);
    });

    it('holds a body to the most HP there is, and leaves one below it alone', () => {
        const over = { hp: 1005, maxHp: 1010 };
        heldToMaxHp(over);
        expect(over).toEqual({ hp: 999, maxHp: 999 });
        const hurt = { hp: 12, maxHp: 300 };
        heldToMaxHp(hurt);
        expect(hurt).toEqual({ hp: 12, maxHp: 300 });
    });
});
