import { describe, expect, it } from 'vitest';
import { speciesPortrait } from '../../../../../shared/lib/portraits/species-portrait';
import type { Listing } from '@singularity/pmd-contracts';
import { transStub } from '../../../../../../testing/trade-post-harness';
import {
    listingLabel,
    parcelStatusLabel,
    pickLabel,
    matchItemId,
    resolveItemId,
    sideLabel,
    sideLines,
    statusLabel,
    withdrawalLabel,
} from './trade-post-labels';
import type { PostLabelContext } from './trade-post-labels';

/** Real en.json words; a species is named by upper-casing it, so a lookup shows. */
const labels: PostLabelContext = {
    t: (key, params) => transStub.instant(key, params),
    speciesName: species => species.toUpperCase(),
};

const listing = (over: Partial<Listing>): Listing => ({
    id: 1,
    sellerId: 9,
    sellerTeamName: null,
    kind: 'item',
    itemId: 'reviver_seed',
    qty: 2,
    pokemon: null,
    priceEach: 300,
    total: 600,
    status: 'active',
    expiresAt: '',
    createdAt: '',
    soldAt: null,
    ...over,
});

describe('Trade Post labels', () => {
    describe('resolveItemId', () => {
        it('keeps an exact id, and resolves a typed name to its id', () => {
            expect(resolveItemId('reviver_seed')).toBe('reviver_seed');
            expect(resolveItemId('  Reviver Seed ')).toBe('reviver_seed');
        });

        it('sends an unknown name as typed, so the empty answer is honest', () => {
            expect(resolveItemId('Not An Item')).toBe('not an item');
        });

        it('says whether the text names an item at all (the Everything search)', () => {
            expect(matchItemId('Reviver Seed')).toBe('reviver_seed');
            expect(matchItemId('reviver_seed')).toBe('reviver_seed');
            expect(matchItemId('eevee')).toBeNull();
            expect(matchItemId('   ')).toBeNull();
        });
    });

    it('names an item listing by item and stack, a Pokémon one by species and level', () => {
        expect(listingLabel(labels, listing({}))).toBe('Reviver Seed ×2');
        const pokemon = { species: 'eevee', mirror: { level: 12 } } as unknown as Listing['pokemon'];
        expect(listingLabel(labels, listing({ kind: 'pokemon', itemId: null, pokemon }))).toBe(
            transStub.instant('story.market.good.pokemon', { name: 'EEVEE', level: 12 }),
        );
    });

    it('never invents a level for a Pokémon nobody has played yet', () => {
        expect(
            pickLabel(labels, {
                key: 'mon:1',
                kind: 'pokemon',
                pokemonId: '1',
                species: 'pichu',
                level: null,
                portrait: speciesPortrait('pichu'),
            }),
        ).toBe(transStub.instant('story.market.good.species', { name: 'PICHU' }));
        expect(pickLabel(labels, { key: 'item:1', kind: 'item', itemId: 'oran_berry', qty: 4 })).toBe(
            'Oran Berry ×4',
        );
    });

    it('counts a parcel side’s Pokémon rather than naming them, and says when a side is empty', () => {
        expect(
            sideLabel(labels, {
                items: [{ itemId: 'oran_berry', qty: 2 }],
                pokemonIds: ['a', 'b'],
                poke: 50,
            }),
        ).toBe(
            [
                'Oran Berry ×2',
                transStub.instant('story.market.parcels.side.pokemon', { count: 2 }),
                transStub.instant('story.market.good.poke', { amount: 50 }),
            ].join(' · '),
        );
        expect(sideLabel(labels, { items: [], pokemonIds: [], poke: 0 })).toBe(
            transStub.instant('story.market.parcels.side.empty'),
        );
    });

    it('lists a parcel side for the step header: item lines, the Pokémon counted, the Poké', () => {
        expect(
            sideLines(labels, { items: [{ itemId: 'oran_berry', qty: 2 }], pokemonIds: ['a', 'b'], poke: 50 }),
        ).toEqual([
            { kind: 'item', itemId: 'oran_berry', qty: 2 },
            { kind: 'count', label: transStub.instant('story.market.parcels.side.pokemon', { count: 2 }) },
            { kind: 'poke', amount: 50 },
        ]);
        expect(sideLines(labels, { items: [], pokemonIds: [], poke: 0 })).toEqual([]);
    });

    it('says every status out loud, and an unknown one as the default', () => {
        expect(statusLabel(labels, 'sold')).toBe(transStub.instant('story.market.status.sold'));
        expect(statusLabel(labels, 'mystery')).toBe(transStub.instant('story.market.status.active'));
        expect(parcelStatusLabel(labels, 'declined')).toBe(
            transStub.instant('story.market.parcels.status.declined'),
        );
        expect(parcelStatusLabel(labels, 'mystery')).toBe(
            transStub.instant('story.market.parcels.status.pending'),
        );
    });

    it('names each kind of withdrawal', () => {
        expect(withdrawalLabel(labels, { kind: 'item', itemId: 'reviver_seed', qty: 2 })).toBe('Reviver Seed ×2');
        expect(withdrawalLabel(labels, { kind: 'poke', poke: 250 })).toBe(
            transStub.instant('story.market.good.poke', { amount: 250 }),
        );
        expect(
            withdrawalLabel(labels, {
                kind: 'pokemon',
                pokemon: { species: 'eevee', mirror: null },
            } as never),
        ).toBe(transStub.instant('story.market.good.species', { name: 'EEVEE' }));
    });
});
