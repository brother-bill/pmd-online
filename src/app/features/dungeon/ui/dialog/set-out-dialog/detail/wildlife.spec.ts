import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../../testing/en-pack';
import { DUNGEON_REGISTRY } from '../../../../../../shared/config/dungeon-registry';
import type { WildlifeEntry } from '../../../../lib/wildlife/wildlife-tiers';
import { gateWildlife, revealTiers, visibleWildSpecies } from './wildlife';

/**
 * The Local wildlife section's reveal rule (doc 69 §4.1, ticket G3): common
 * and uncommon always show; rare and very rare are ONE "?" per tier until
 * the local player's first clear, so neither the species nor the count is
 * given away.
 */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);

const ENTRIES: WildlifeEntry[] = [
    { species: 'Pidgey', tier: 'common', share: 0.4 },
    { species: 'Rattata', tier: 'common', share: 0.3 },
    { species: 'Caterpie', tier: 'uncommon', share: 0.15 },
    { species: 'Pikachu', tier: 'rare', share: 0.06 },
    { species: 'Eevee', tier: 'rare', share: 0.05 },
    { species: 'Ditto', tier: 'veryRare', share: 0.04 },
];

describe('gate wildlife (G3)', () => {
    it('before the first clear: rare and very rare are one hidden tile each, named in words', () => {
        const tiers = revealTiers(t, ENTRIES, false);
        expect(tiers.map(tier => [tier.tier, tier.hidden, tier.species])).toEqual([
            ['common', false, ['Pidgey', 'Rattata']],
            ['uncommon', false, ['Caterpie']],
            ['rare', true, []],
            ['veryRare', true, []],
        ]);
        expect(tiers[0].hiddenLabel).toBe('');
        expect(tiers[2].hiddenLabel).toBe(t('set_out.wildlife.hidden_tile', { tier: t('set_out.wildlife.tier.rare') }));
        // One tile per tier: two rare species do not make two tiles.
        expect(tiers.filter(tier => tier.tier === 'rare')).toHaveLength(1);
    });

    it('after the first clear every tier shows its species', () => {
        const tiers = revealTiers(t, ENTRIES, true);
        expect(tiers.every(tier => !tier.hidden)).toBe(true);
        expect(tiers[2].species).toEqual(['Pikachu', 'Eevee']);
        // A tier with no species is left out.
        expect(revealTiers(t, ENTRIES.slice(0, 2), true).map(tier => tier.tier)).toEqual(['common']);
    });

    it('a real dungeon: hidden tiers add the hint, a cleared one shows every face', () => {
        const withRare = DUNGEON_REGISTRY.find(def => {
            const w = gateWildlife(t, { kind: 'dungeon', dungeonId: def.id, cleared: false });
            return w?.tiers.some(tier => tier.hidden);
        });
        expect(withRare).toBeDefined();
        const shut = gateWildlife(t, { kind: 'dungeon', dungeonId: withRare!.id, cleared: false })!;
        expect(shut.heading).toBe(t('set_out.wildlife.heading'));
        expect(shut.note).toBe(t('set_out.wildlife.hidden_note'));
        expect(shut.key).toBe(withRare!.id);
        const open = gateWildlife(t, { kind: 'dungeon', dungeonId: withRare!.id, cleared: true })!;
        expect(open.tiers.every(tier => !tier.hidden)).toBe(true);
        expect(visibleWildSpecies(open).length).toBeGreaterThan(visibleWildSpecies(shut).length);
        // Empty tiers are left out, never shown as an empty row.
        expect(open.tiers.every(tier => tier.species.length > 0)).toBe(true);
    });

    it('the Pit says its wildlife changes; the raid reads its source dungeon', () => {
        const pit = gateWildlife(t, { kind: 'pit' })!;
        expect(pit.tiers).toEqual([]);
        expect(pit.note).toBe(t('set_out.wildlife.pit'));
        const source = DUNGEON_REGISTRY[0];
        const raid = gateWildlife(t, { kind: 'raid', sourceDungeonId: source.id, cleared: true });
        expect(raid?.key).toBe(source.id);
        expect(gateWildlife(t, { kind: 'dungeon', dungeonId: 'no-such-place', cleared: true })).toBeNull();
        expect(visibleWildSpecies(null)).toEqual([]);
    });
});
