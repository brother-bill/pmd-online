import { beforeEach, describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { RANK_TIER_RP, stallSlotsForTier } from '@singularity/pmd-contracts';
import type { VaultPokemon } from '@singularity/pmd-contracts';
import { MarketService } from '../../../services/market.service';
import type { MarketRefusal } from '../../../services/market.service';
import type { WithdrawalDelivery } from '../../../services/vault-withdrawal.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { enText } from '../../../../../../testing/en-pack';
import { emptyVault, transStub, vaultItem } from '../../../../../../testing/trade-post-harness';
import { TradePostStore } from './trade-post-store';
import type { CounterLoader } from './trade-post-store';

/**
 * The Post's shared state (doc 24 §5–§8): the vault the pickers read, the
 * one version counter that keeps an older read from landing over a newer
 * one, and the lines a refused write is told in.
 */
describe('TradePostStore', () => {
    let store: TradePostStore;
    const refusal = signal<MarketRefusal | null>(null);
    let rankPoints = 0;

    beforeEach(() => {
        refusal.set(null);
        rankPoints = 0;
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                TradePostStore,
                { provide: MarketService, useValue: { signedIn: true, refusal } },
                { provide: SaveService, useValue: { getProfile: async () => ({ rankPoints }) } },
                { provide: StoryStateService, useValue: { speciesName: (s: string) => s.toUpperCase() } },
                { provide: TranslationService, useValue: transStub },
            ],
        });
        store = TestBed.inject(TradePostStore);
    });

    /** A loader whose read the spec answers by hand. */
    function heldLoader() {
        const reads: { resolve: () => void; applied: boolean | null }[] = [];
        const loader: CounterLoader = current =>
            new Promise<boolean>(done => {
                const read = {
                    applied: null as boolean | null,
                    resolve: () => {
                        read.applied = current();
                        done(read.applied);
                    },
                };
                reads.push(read);
            });
        return { loader, reads };
    }

    describe('the version guard', () => {
        it('runs a counter’s loader as it attaches, and clears the notice when it lands', async () => {
            const { loader, reads } = heldLoader();
            store.notice.set('stale line');
            const loaded = store.attach(loader);
            expect(store.loading).toBe(true);
            reads[0].resolve();
            await loaded;
            expect(reads[0].applied).toBe(true);
            expect(store.loading).toBe(false);
            expect(store.notice()).toBe('');
        });

        it('a quiet reload (a poll, an action’s refresh) never stomps the notice', async () => {
            const { loader, reads } = heldLoader();
            const first = store.attach(loader);
            reads[0].resolve();
            await first;
            store.notice.set('Bought it.');
            const poll = store.reload(true);
            reads[1].resolve();
            await poll;
            expect(store.notice()).toBe('Bought it.');
        });

        it('an older read lands as stale behind a newer one, and only the newer clears loading', async () => {
            const { loader, reads } = heldLoader();
            const older = store.attach(loader);
            const newer = store.reload();
            store.notice.set('kept until the newer read lands');
            reads[0].resolve();
            await older;
            expect(reads[0].applied).toBe(false);
            expect(store.loading).toBe(true);
            expect(store.notice()).toBe('kept until the newer read lands');
            reads[1].resolve();
            await newer;
            expect(reads[1].applied).toBe(true);
            expect(store.loading).toBe(false);
        });

        it('a tab switch or a close makes every read in flight stale', async () => {
            const { loader, reads } = heldLoader();
            const loaded = store.attach(loader);
            store.invalidate();
            reads[0].resolve();
            await loaded;
            expect(reads[0].applied).toBe(false);
        });

        it('runs no loader once its counter detaches, and resolves the first load once', async () => {
            const { loader, reads } = heldLoader();
            const loaded = store.attach(loader);
            reads[0].resolve();
            await loaded;
            await store.firstLoad;
            store.detach(loader);
            await store.reload();
            expect(reads).toHaveLength(1);
            // Detaching someone else's loader leaves the attached one alone.
            const other = heldLoader();
            const next = store.attach(other.loader);
            store.detach(loader);
            other.reads[0].resolve();
            await next;
            const again = store.reload();
            expect(other.reads).toHaveLength(2);
            other.reads[1].resolve();
            await again;
        });
    });

    describe('the vault', () => {
        it('flattens items and Pokémon into one pick shape, items first', () => {
            store.applyVault({
                ...emptyVault,
                items: [vaultItem(4, 'reviver_seed', 3)],
                pokemon: [
                    { id: 'u1', species: 'eevee', mirror: { level: 12 } },
                    { id: 'u2', species: 'pichu', mirror: null },
                ] as unknown as VaultPokemon[],
            });
            expect(store.vaultPicks()).toEqual([
                { key: 'item:4', kind: 'item', itemId: 'reviver_seed', qty: 3 },
                { key: 'mon:u1', kind: 'pokemon', pokemonId: 'u1', species: 'eevee', level: 12 },
                { key: 'mon:u2', kind: 'pokemon', pokemonId: 'u2', species: 'pichu', level: null },
            ]);
        });

        it('puts the wallet first among the withdrawable rows, and only when there is Poké in it', () => {
            store.applyVault({ ...emptyVault, items: [vaultItem(4, 'reviver_seed', 3)] });
            expect(store.vaultRows().map(row => row.key)).toEqual(['item:4']);
            store.applyVault({ ...emptyVault, wallet: 250, items: [vaultItem(4, 'reviver_seed', 3)] });
            expect(store.vaultRows()).toEqual([
                { key: 'wallet', label: transStub.instant('story.market.good.poke', { amount: 250 }), pick: null },
                {
                    key: 'item:4',
                    label: 'Reviver Seed ×3',
                    pick: { key: 'item:4', kind: 'item', itemId: 'reviver_seed', qty: 3 },
                },
            ]);
        });

        it('carries the frozen flag with the rest of the answer', () => {
            store.applyVault({ ...emptyVault, frozen: true });
            expect(store.frozen()).toBe(true);
        });
    });

    it('sizes the stall from the team’s rank, by the Post’s own rule', async () => {
        expect(store.stallCap()).toBe(stallSlotsForTier(1));
        rankPoints = RANK_TIER_RP[RANK_TIER_RP.length - 1];
        await store.loadStallCap();
        expect(store.stallCap()).toBe(10);
    });

    it('opens on the body scroll, the Market’s, with no summary line yet', () => {
        expect(store.scroll()).toBe('body');
        expect(store.summary()).toBe('');
    });

    describe('refusal lines', () => {
        it('quotes the refusal code’s own line, else the counter’s fallback', () => {
            expect(store.failLine('story.market.buy.fail')).toBe(enText('story.market.buy.fail'));
            refusal.set({ status: 404, code: 'listing-gone', raw: 'listing-gone' });
            expect(store.failLine('story.market.buy.fail')).toBe(enText('story.market.refusal.listing-gone'));
        });

        it('says a coded ack refusal after the line, and keeps quiet about one with no code', () => {
            const delivery = (ack: WithdrawalDelivery['ack']) => ({ ack }) as WithdrawalDelivery;
            expect(
                store.withAckRefusal('Landed.', [
                    delivery({ acked: true }),
                    delivery({ acked: false, refusal: { status: 404, code: 'withdrawal-gone', raw: 'x' } }),
                ]),
            ).toBe(`Landed. ${enText('story.market.refusal.withdrawal-gone')}`);
            expect(store.withAckRefusal('Landed.', [delivery({ acked: false, refusal: null })])).toBe('Landed.');
        });
    });

    it('labels species through the story state', () => {
        expect(store.labels.speciesName('eevee')).toBe('EEVEE');
        expect(store.labels.t('story.market.title')).toBe(enText('story.market.title'));
    });
});
