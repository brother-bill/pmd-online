import { SPECIES_CATALOG } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import EN from '../../../../../public/i18n/en.json';
import ES from '../../../../../public/i18n/es.json';
import JA from '../../../../../public/i18n/ja.json';
import { friendAreaFor } from '../../config/zones/friend-area';
import { BALANCE } from '../../config/balance.config';
import { FRIEND_AREA_PRICE_TIER, FRIEND_AREA_SLUGS, friendAreaNameKey, friendAreaPrice, isFriendAreaSlug } from './camps.config';
import { RT_FRIEND_AREA_BY_SPECIES, TYPE_FALLBACK_ZONE } from '../../config/zones/friend-areas.config';

function lookup(pack: unknown, key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
}

describe('camps.config (doc 65)', () => {
    it('gives every recruitable species a priced habitat', () => {
        // The whole catalogue a recruit, gift, transfer or prize can name:
        // dex 1..1025, every forme. A species with no camp could never join.
        const missing: string[] = [];
        for (const entry of SPECIES_CATALOG) {
            const slug = friendAreaFor(entry.name);
            if (!isFriendAreaSlug(slug)) missing.push(`${entry.name} -> ${slug}`);
        }
        expect(missing).toEqual([]);
        expect(SPECIES_CATALOG.length).toBeGreaterThan(1000);
    });

    it('prices every habitat the Rescue Team table and the type fallback can name, and nothing else', () => {
        const named = new Set<string>([
            ...(Object.values(RT_FRIEND_AREA_BY_SPECIES) as string[]),
            ...(Object.values(TYPE_FALLBACK_ZONE) as string[]),
        ]);
        for (const slug of named) expect(isFriendAreaSlug(slug), slug).toBe(true);
        expect(new Set(FRIEND_AREA_SLUGS)).toEqual(named);
        expect(FRIEND_AREA_SLUGS).toHaveLength(57);
    });

    it('prices tiers in ascending order, each a whole positive amount', () => {
        const { meadow, wild, remote, legendary } = BALANCE.camps.price;
        expect(meadow).toBeGreaterThan(0);
        expect(meadow).toBeLessThan(wild);
        expect(wild).toBeLessThan(remote);
        expect(remote).toBeLessThan(legendary);
        for (const slug of FRIEND_AREA_SLUGS) {
            expect(Number.isInteger(friendAreaPrice(slug)), slug).toBe(true);
            expect(friendAreaPrice(slug)).toBe(BALANCE.camps.price[FRIEND_AREA_PRICE_TIER[slug]]);
        }
    });

    it('prices the starters\' common habitats at the cheapest tier', () => {
        for (const starter of ['Bulbasaur', 'Squirtle', 'Pikachu', 'Treecko', 'Mudkip', 'Totodile', 'Chikorita']) {
            const slug = friendAreaFor(starter);
            expect(isFriendAreaSlug(slug) && FRIEND_AREA_PRICE_TIER[slug], starter).toBe('meadow');
        }
    });

    it('names every camp in every language', () => {
        for (const slug of FRIEND_AREA_SLUGS) {
            for (const [lang, pack] of [['en', EN], ['es', ES], ['ja', JA]] as const) {
                expect(typeof lookup(pack, friendAreaNameKey(slug)), `${lang} ${slug}`).toBe('string');
            }
        }
    });
});
