import { describe, expect, it } from 'vitest';
import { speciesPortrait } from '../../../../../shared/lib/portraits/species-portrait';
import { MARKET_CONFIG, parcelPokeFeeFor } from '@singularity/pmd-contracts';
import type { Listing } from '@singularity/pmd-contracts';
import { esInstant } from '../../../../../../testing/es-pack';
import { transStub } from '../../../../../../testing/trade-post-harness';
import {
    itemName,
    listingLabel,
    offerAsDelivered,
    parcelFeeLine,
    parcelFeePercent,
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

/** The same, for a player reading Spanish. */
const spanish: PostLabelContext = { ...labels, t: esInstant };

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
            expect(resolveItemId(labels, 'reviver_seed')).toBe('reviver_seed');
            expect(resolveItemId(labels, '  Reviver Seed ')).toBe('reviver_seed');
        });

        it('sends an unknown name as typed, so the empty answer is honest', () => {
            expect(resolveItemId(labels, 'Not An Item')).toBe('not an item');
        });

        it('says whether the text names an item at all (the Everything search)', () => {
            expect(matchItemId(labels, 'Reviver Seed')).toBe('reviver_seed');
            expect(matchItemId(labels, 'reviver_seed')).toBe('reviver_seed');
            expect(matchItemId(labels, 'eevee')).toBeNull();
            expect(matchItemId(labels, '   ')).toBeNull();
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

    describe('the parcel fee (doc 100 §4.7)', () => {
        const goods = { items: [{ itemId: 'oran_berry', qty: 2 }], pokemonIds: ['a'] };

        it('comes out of the offer’s Poké alone, by the contract’s own arithmetic', () => {
            expect(offerAsDelivered({ ...goods, poke: 1000 })).toEqual({ ...goods, poke: 1000 - parcelPokeFeeFor(1000) });
            expect(offerAsDelivered({ ...goods, poke: 0 })).toEqual({ ...goods, poke: 0 });
        });

        it('says the rate, what it takes and what arrives, to either side', () => {
            expect(parcelFeePercent()).toBeCloseTo(MARKET_CONFIG.parcelPokeFeeRate * 100);
            const fee = parcelPokeFeeFor(1000);
            const params = { poke: 1000, percent: parcelFeePercent(), fee, net: 1000 - fee };
            expect(parcelFeeLine(labels, { ...goods, poke: 1000 }, true)).toBe(
                transStub.instant('story.market.parcels.fee.sent', params),
            );
            const received = parcelFeeLine(labels, { ...goods, poke: 1000 }, false);
            expect(received).toBe(transStub.instant('story.market.parcels.fee.received', params));
            expect(received).toContain(`${1000 - fee} Poké`);
        });

        it('says nothing when nothing is taken: no Poké, or too little for the rounding', () => {
            expect(parcelFeeLine(labels, { ...goods, poke: 0 }, true)).toBe('');
            expect(parcelPokeFeeFor(1)).toBe(0);
            expect(parcelFeeLine(labels, { ...goods, poke: 1 }, false)).toBe('');
        });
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

    describe('in Spanish', () => {
        it('names the item in a listing, a pick, a parcel side and a withdrawal', () => {
            expect(itemName(spanish, 'oran_berry')).toBe('Baya Aranja');
            expect(listingLabel(spanish, listing({ itemId: 'oran_berry' }))).toBe('Baya Aranja ×2');
            expect(pickLabel(spanish, { key: 'item:1', kind: 'item', itemId: 'oran_berry', qty: 4 })).toBe(
                'Baya Aranja ×4',
            );
            const side = { items: [{ itemId: 'oran_berry', qty: 2 }], pokemonIds: [], poke: 0 };
            expect(sideLabel(spanish, side)).toBe('Baya Aranja ×2');
            expect(withdrawalLabel(spanish, { kind: 'item', itemId: 'oran_berry', qty: 1 })).toBe('Baya Aranja ×1');
        });

        it('keeps the id, not the name, on the lines the step header draws', () => {
            const side = { items: [{ itemId: 'oran_berry', qty: 2 }], pokemonIds: [], poke: 0 };
            expect(sideLines(spanish, side)).toEqual([{ kind: 'item', itemId: 'oran_berry', qty: 2 }]);
        });

        it.each(['Baya Aranja', 'baya aranja', '  BAYA  ARANJA ', 'Oran Berry', 'oran berry', 'oran_berry'])(
            'finds the Oran Berry by "%s"',
            text => {
                expect(matchItemId(spanish, text)).toBe('oran_berry');
                expect(resolveItemId(spanish, text)).toBe('oran_berry');
            },
        );

        it('reads a name with or without its accents', () => {
            expect(itemName(spanish, 'crystal_lamp')).toBe('Lámpara de cristal');
            expect(matchItemId(spanish, 'Lámpara de cristal')).toBe('crystal_lamp');
            expect(matchItemId(spanish, 'lampara de cristal')).toBe('crystal_lamp');
        });

        it('tells the two Lucky Charms apart by their Spanish names', () => {
            expect(matchItemId(labels, 'Lucky Charm')).toBe('lucky_charm');
            expect(itemName(spanish, 'lucky_charm')).toBe('Amuleto de la Suerte');
            expect(matchItemId(spanish, 'Amuleto de la Suerte')).toBe('lucky_charm');
            expect(matchItemId(spanish, 'Amuleto Azar')).toBe('chansey_lucky_charm');
            expect(matchItemId(spanish, 'Lucky Charm')).toBe('lucky_charm');
        });

        it('leaves text that names no item to the species search, and sends it as typed', () => {
            expect(matchItemId(spanish, 'eevee')).toBeNull();
            expect(matchItemId(spanish, 'Baya')).toBeNull();
            expect(resolveItemId(spanish, 'Báya Nada')).toBe('báya nada');
        });
    });

    it('does not know a Spanish name while the game is in English', () => {
        expect(matchItemId(labels, 'Baya Aranja')).toBeNull();
    });
});
