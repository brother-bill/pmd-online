import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { FISH_TIERS, type FishTier } from '../../../shared/config/fishing/fishing.config';
import { FISHING_POOLS } from './fishing-pools.generated';
import { hasSprite } from '../../../shared/config/sprite-coverage';

/**
 * Structural proof over the generated pools (doc 27 §4): every entry can
 * actually render, tiers follow the recruitBase BST bands, and every
 * legendary is pinned to the registry dungeon whose Keeper it is — the
 * Freed-Keeper rule has nothing to gate on otherwise.
 */
describe('fishing pools (generated)', () => {
    const allEntries = FISH_TIERS.flatMap(tier => FISHING_POOLS[tier]);

    it('covers every tier with at least one species', () => {
        for (const tier of FISH_TIERS) {
            expect(FISHING_POOLS[tier].length, tier).toBeGreaterThan(0);
        }
    });

    it('every pool entry has a real sprite (never renders as Substitute)', () => {
        for (const entry of allEntries) {
            expect(hasSprite(entry.dexNo), entry.species).toBe(true);
        }
    });

    it('every entry is well-formed (dex range, positive size, bst)', () => {
        for (const entry of allEntries) {
            expect(entry.dexNo).toBeGreaterThanOrEqual(1);
            expect(entry.dexNo).toBeLessThanOrEqual(1025);
            expect(entry.baseSizeCm).toBeGreaterThan(0);
            expect(entry.bst).toBeGreaterThan(100);
        }
    });

    it('mortal tiers follow the recruitBase BST bands', () => {
        const bands: Record<Exclude<FishTier, 'legendary'>, (bst: number) => boolean> = {
            common: bst => bst <= 320,
            uncommon: bst => bst > 320 && bst <= 420,
            rare: bst => bst > 420 && bst <= 500,
            veryRare: bst => bst > 500,
        };
        for (const tier of Object.keys(bands) as (keyof typeof bands)[]) {
            for (const entry of FISHING_POOLS[tier]) {
                expect(bands[tier](entry.bst), `${entry.species} in ${tier}`).toBe(true);
            }
        }
    });

    it('every legendary carries the dungeonId whose Keeper it is', () => {
        expect(FISHING_POOLS.legendary.length).toBeGreaterThan(0);
        for (const entry of FISHING_POOLS.legendary) {
            const dungeon = DUNGEON_REGISTRY.find(d => d.id === entry.keeperDungeonId);
            expect(dungeon, entry.species).toBeDefined();
            expect(dungeon?.boss.species).toBe(entry.species);
        }
    });

    it('pins the eight Water-typed Keepers of the registry', () => {
        const byName = Object.fromEntries(
            FISHING_POOLS.legendary.map(e => [e.species, e.keeperDungeonId]),
        );
        expect(byName).toEqual({
            Suicune: 'northwind-field',
            Kyogre: 'stormy-sea',
            Palkia: 'spacial-rift',
            Phione: 'miracle-sea',
            Manaphy: 'waterfall-pond',
            Keldeo: 'craggy-coast',
            Volcanion: 'steam-cave',
            'Tapu Fini': 'water-maze',
        });
    });

    it('mortal entries never carry a keeper dungeon', () => {
        for (const tier of ['common', 'uncommon', 'rare', 'veryRare'] as const) {
            for (const entry of FISHING_POOLS[tier]) {
                expect(entry.keeperDungeonId, entry.species).toBeUndefined();
            }
        }
    });

    it('no species appears in two tiers', () => {
        const names = allEntries.map(e => e.species);
        expect(new Set(names).size).toBe(names.length);
    });
});
