import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the shared factory stubs the package.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../../shared/config/balance.config';
import { ITEM_REGISTRY, describeItem, getItemDef, type ItemDef } from '../../../../shared/config/item-registry';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { thrownDamageFromHeldItem, thrownItemDamage } from './item-use-handler';

/** A thrower as the damage rule reads it: a body with a level, a held item and its IQ skills. */
function thrower(level: number, heldItem: string | null = 'pierce_band', iqSkills: string[] = []): DungeonEntity {
    return {
        id: 'player', speciesName: 'Machop', heldItem, statuses: [],
        stats: { ...createEntityStats('Machop', level), level, iqSkills },
    } as unknown as DungeonEntity;
}

const item = (id: string): ItemDef => getItemDef(id)!;

/**
 * What an average move does at each level (docs/audit/held-item-value.md §4):
 * every quiz starter's best move against the wild Pokémon of a dungeon of
 * that level. The lowest figure measured for each level, rounded down.
 */
const AVERAGE_MOVE: Readonly<Record<number, number>> = { 40: 64, 70: 102, 100: 157 };

describe('Pierce Band: the holder throws harder as it levels (owner, 2026-12-23)', () => {
    it('adds nothing up to level 20, then the same share for every level', () => {
        for (const level of [1, 5, 20]) expect(thrownDamageFromHeldItem(thrower(level))).toBe(1);
        expect(thrownDamageFromHeldItem(thrower(40))).toBeCloseTo(1.2, 10);
        expect(thrownDamageFromHeldItem(thrower(70))).toBeCloseTo(1.5, 10);
        expect(thrownDamageFromHeldItem(thrower(100))).toBeCloseTo(1.8, 10);
    });

    it('raises the damage of what is thrown, and multiplies with Power Pitcher', () => {
        const at = (id: string, level: number, skills: string[] = []) => thrownItemDamage(item(id), thrower(level, 'pierce_band', skills));
        expect([20, 40, 70, 100].map(level => at('gravelerock', level))).toEqual([10, 12, 15, 18]);
        expect([20, 40, 70, 100].map(level => at('silver_spike', level))).toEqual([20, 24, 30, 36]);
        expect([20, 40, 70, 100].map(level => at('golden_thorn', level))).toEqual([35, 42, 53, 63]);
        expect([20, 40, 70, 100].map(level => at('golden_thorn', level, ['Power Pitcher']))).toEqual([53, 63, 79, 95]);
    });

    it('is the band alone: no other item, no empty hand and no Klutz holder gets it', () => {
        expect(thrownItemDamage(item('golden_thorn'), thrower(100, null))).toBe(35);
        expect(thrownItemDamage(item('golden_thorn'), thrower(100, 'power_band'))).toBe(35);
        const klutz = thrower(100);
        klutz.stats.ability = 'Klutz';
        expect(thrownItemDamage(item('golden_thorn'), klutz)).toBe(35);
    });

    it('never makes an item that does no throw damage do some', () => {
        expect(thrownItemDamage(item('sleep_seed'), thrower(100))).toBe(0);
    });

    it('keeps every throw within about 10% of an average move, Power Pitcher included', () => {
        const thrown = Object.values(ITEM_REGISTRY).filter(def => def.throwable?.damage);
        expect(thrown.map(def => def.id)).toContain('blast_seed');
        for (const [level, average] of Object.entries(AVERAGE_MOVE)) {
            for (const def of thrown) {
                const damage = thrownItemDamage(def, thrower(Number(level), 'pierce_band', ['Power Pitcher']));
                expect(damage / average, `${def.id} at level ${level}`).toBeLessThan(1.13);
            }
        }
    });

    it('says so in its Info text', () => {
        expect(BALANCE.pierceBandThrowDamagePerLevel).toBe(0.01);
        expect(describeItem('pierce_band')).toContain(
            'Held: every item it throws pierces the whole line; its throws do 1% more damage for each level above 20.',
        );
    });
});
