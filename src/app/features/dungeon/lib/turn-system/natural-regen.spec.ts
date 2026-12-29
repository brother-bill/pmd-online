import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EXPEDITION_REGEN, FLAT_REGEN, naturalRegenPerTurn, stormHealingEffect, takeWholeHp } from './natural-regen';

const FLAT = 1 / BALANCE.naturalRegenEveryTurns;

describe('naturalRegenPerTurn', () => {
    it('is the larger of the flat rate and 1/200 of max HP', () => {
        expect(BALANCE.naturalRegenShare).toBe(1 / 200);
        expect(naturalRegenPerTurn(EXPEDITION_REGEN, { maxHp: 33 })).toBe(FLAT);
        expect(naturalRegenPerTurn(EXPEDITION_REGEN, { maxHp: 34 })).toBeCloseTo(0.17);
        expect(naturalRegenPerTurn(EXPEDITION_REGEN, { maxHp: 300 })).toBeCloseTo(1.5);
    });

    it('is never slower than the flat rate, whatever multiplies it', () => {
        for (const maxHp of [10, 33, 34, 60, 150, 300, 900]) {
            for (const intervalScalar of [1, 0.5, 0.25, 0.125]) {
                for (const terrainScale of [1, BALANCE.grassyTerrainRegenScale]) {
                    const body = { maxHp, intervalScalar, terrainScale };
                    expect(naturalRegenPerTurn(EXPEDITION_REGEN, body)).toBeGreaterThanOrEqual(naturalRegenPerTurn(FLAT_REGEN, body));
                }
            }
        }
    });

    it('every boost multiplies the share', () => {
        const plain = naturalRegenPerTurn(EXPEDITION_REGEN, { maxHp: 300 });
        expect(naturalRegenPerTurn(EXPEDITION_REGEN, { maxHp: 300, intervalScalar: 0.5 })).toBeCloseTo(plain * 2);
        expect(naturalRegenPerTurn(EXPEDITION_REGEN, { maxHp: 300, intervalScalar: 0.25, terrainScale: 3 })).toBeCloseTo(plain * 12);
    });

    it('the flat rule reads no max HP at all, and no storm changes it', () => {
        expect(naturalRegenPerTurn(FLAT_REGEN, { maxHp: 900 })).toBe(FLAT);
        expect(naturalRegenPerTurn(FLAT_REGEN, { maxHp: 900, hurtByWeather: true })).toBe(FLAT);
    });
});

describe('takeWholeHp', () => {
    it('gives 1 HP on exactly the Nth turn of the flat rate, for as long as it runs', () => {
        for (const every of [1, 2, 3, 6]) {
            let owed = 0;
            for (let turn = 1; turn <= 6000; turn++) {
                const { hp, left } = takeWholeHp(owed + 1 / every);
                owed = left;
                expect(hp).toBe(turn % every === 0 ? 1 : 0);
            }
        }
    });
});

describe('stormHealingEffect', () => {
    it('names what a storm changes, and nothing when it changes nothing', () => {
        expect(stormHealingEffect({ ...EXPEDITION_REGEN, storm: 'slow' }, 281)).toBe('slow');
        expect(stormHealingEffect({ ...EXPEDITION_REGEN, storm: 'slow' }, 23)).toBeNull();
        expect(stormHealingEffect({ ...EXPEDITION_REGEN, storm: 'none' }, 23)).toBe('none');
        expect(stormHealingEffect(FLAT_REGEN, 281)).toBeNull();
    });
});
