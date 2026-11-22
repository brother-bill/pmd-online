import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import type { Listing, MarketPage, Parcel, VaultResponse, Withdrawal } from '@singularity/pmd-contracts';
import type { WithdrawalDelivery } from '../../../services/vault-withdrawal.service';
import { enText } from '../../../../../../testing/en-pack';
import {
    emptyMarketPage,
    flush,
    marketStub,
    render,
    tab,
    withdrawalsStub,
} from '../../../../../../testing/trade-post-harness';

/**
 * The Post's shell (doc 24 §8): the frame, the tab strip, the guest and
 * frozen notes, the footer's one live region and the entry-time recovery.
 * Each counter has its own spec beside it (`*-counter/`); this one asserts
 * what is the same whichever counter is up, on the DOM that actually ships:
 * tablist semantics, the offline face reading as an authored line rather
 * than an error, and every tab's DOM pinned to the golden recorded before
 * the counters were split out.
 */

const nodeProcess = (globalThis as {
    process?: { cwd(): string; env: Record<string, string | undefined> };
}).process;

describe('Trade Post dialog (doc 24 §8)', () => {
    let host: HTMLElement;

    afterEach(() => vi.restoreAllMocks());

    beforeEach(async () => {
        const fixture = await render(marketStub());
        host = fixture.nativeElement as HTMLElement;
    });

    it('announces a rate limit and does not let an older tab hide it', async () => {
        const browse = vi.fn().mockResolvedValue({ data: emptyMarketPage, source: 'server' });
        const fixture = await render(marketStub({ signedIn: true, browse, rateLimited: () => true }));
        const element = fixture.nativeElement as HTMLElement;
        let resolve!: (result: { data: MarketPage; source: string }) => void;
        browse.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
        element.querySelector<HTMLButtonElement>('th button')!.click();
        tab(element, 'vault').click();
        await flush(fixture);
        resolve({ data: emptyMarketPage, source: 'server' });
        await flush(fixture);
        const message = element.querySelector('.delayed');
        expect(message?.textContent).toContain(enText('story.market.rateLimited'));
        expect(message?.closest('[role="status"]')).not.toBeNull();
    });

    it('is a tablist with one counter per tab, exactly one selected', () => {
        const tabs = [...host.querySelectorAll('[role="tab"]')];
        expect(tabs).toHaveLength(5);
        expect(host.querySelector('[role="tablist"]')).not.toBeNull();
        expect(tabs.filter(t => t.getAttribute('aria-selected') === 'true')).toHaveLength(1);
        // Each tab names the panel it drives, and the panel names it back
        const selected = tabs.find(t => t.getAttribute('aria-selected') === 'true')!;
        const panel = host.querySelector('[role="tabpanel"]')!;
        expect(selected.getAttribute('aria-controls')).toBe(panel.id);
        expect(panel.getAttribute('aria-labelledby')).toBe(selected.id);
    });

    it('shows guests the read-only face and the sign-in affordance', () => {
        expect(host.textContent).toContain(enText('story.market.guest.signin'));
        // No buy affordance without an account
        expect(host.querySelector('tbody button')).toBeNull();
    });

    it('wears the offline face — an authored line, never an error or a spinner', () => {
        const delayed = host.querySelector('[role="note"]');
        expect(delayed?.textContent).toContain('Courier');
        expect(host.textContent).toContain(enText('story.square.post.delayed'));
        // Nothing simulated: an empty cached page reads as empty, not as
        // invented listings.
        expect(host.textContent).toContain(enText('story.market.empty.market'));
    });

    it('has one live region so results are announced, not only shown', () => {
        const live = host.querySelectorAll('[aria-live]');
        expect(live).toHaveLength(1);
        expect(live[0].getAttribute('role')).toBe('status');
    });

    describe('entry-time recovery (doc 24 §3.5)', () => {
        const claimedPoke: Withdrawal = {
            id: 88,
            kind: 'poke',
            payload: { kind: 'poke', poke: 250 },
            status: 'claimed',
            claimedAt: '2026-09-23T00:00:00.000Z',
            ackedAt: null,
        };

        it('recovers on entry and names what arrived', async () => {
            const recover = vi.fn(async (): Promise<WithdrawalDelivery[]> => [
                {
                    withdrawal: { ...claimedPoke, payload: { kind: 'item', itemId: 'reviver_seed', qty: 2 } },
                    outcome: { applied: true, kind: 'item', itemId: 'reviver_seed', toBag: 2, toStorage: 0 },
                    ack: { acked: true },
                },
                {
                    // Already in the save — re-acked, not news.
                    withdrawal: { ...claimedPoke, id: 87 },
                    outcome: { applied: false, reason: 'duplicate' },
                    ack: { acked: true },
                },
            ]);
            const fixture = await render(marketStub({ signedIn: true }), false, withdrawalsStub({ recover }));
            expect(recover).toHaveBeenCalledTimes(1);
            const notice = (fixture.nativeElement as HTMLElement).querySelector('.notice')!;
            expect(notice.textContent!.trim()).toBe(
                enText('story.market.withdraw.recovered').replace('{{goods}}', 'Reviver Seed ×2'),
            );
        });

        it('says nothing on entry when recovery only re-acked', async () => {
            const recover = async (): Promise<WithdrawalDelivery[]> => [
                {
                    withdrawal: claimedPoke,
                    outcome: { applied: false, reason: 'duplicate' },
                    ack: { acked: true },
                },
            ];
            const fixture = await render(marketStub({ signedIn: true }), false, withdrawalsStub({ recover }));
            const notice = (fixture.nativeElement as HTMLElement).querySelector('.notice');
            expect(notice?.textContent?.trim() ?? '').toBe('');
        });
    });

    it('stops calling a signed-in player a guest the moment the session resolves', async () => {
        // The Post used to snapshot `market.signedIn` into a `signal()` at
        // construction, so a dialog opened while the restored session was
        // still being validated kept the guest note for its whole life
        // (playtest 2026-09-12). The note has to follow the account, not the
        // frame the dialog happened to open in.
        const session = signal(false);
        const market = Object.defineProperty(marketStub(), 'signedIn', {
            get: () => session(),
        }) as ReturnType<typeof marketStub>;

        const fixture = await render(market);
        const element = fixture.nativeElement as HTMLElement;
        expect(element.textContent).toContain(enText('story.market.guest.signin'));

        session.set(true);
        fixture.detectChanges();
        expect(element.textContent).not.toContain(enText('story.market.guest.signin'));
    });

    it('keeps each counter where the player left it across a tab switch', async () => {
        // The counters are components that come and go with their tab, so
        // what a player had set up lives in state the shell provides: the
        // Market's sort and page, the Sell form, the last stock and parcels.
        const browse = vi.fn().mockResolvedValue({
            data: { items: [], nextCursor: 'next-page', hasMore: true }, source: 'server',
        });
        const fixture = await render(marketStub({ signedIn: true, browse }));
        const element = fixture.nativeElement as HTMLElement;
        const priceHeader = () =>
            [...element.querySelectorAll('th[aria-sort]')].find(th =>
                th.textContent?.includes(enText('story.market.column.price')),
            )!;
        priceHeader().querySelector('button')!.click();
        await flush(fixture);
        element.querySelector<HTMLButtonElement>('.pager button:last-of-type')!.click();
        await flush(fixture);
        expect(priceHeader().getAttribute('aria-sort')).toBe('ascending');

        tab(element, 'vault').click();
        await flush(fixture);
        tab(element, 'market').click();
        await flush(fixture);

        expect(priceHeader().getAttribute('aria-sort')).toBe('ascending');
        expect(element.querySelector('.page-label')!.textContent!.trim()).toBe(
            enText('story.market.page.current').replace('{{page}}', '2'),
        );
        expect(browse.mock.calls.at(-1)![0]).toMatchObject({ sort: 'price-asc', cursor: 'next-page' });
    });

    it('tells the frame what each counter scrolls: none for the three that window', async () => {
        const fixture = await render(marketStub());
        const element = fixture.nativeElement as HTMLElement;
        const frame = element.querySelector('app-pmd-dialog-frame')!;
        const modes: Record<string, boolean> = {};
        for (const key of ['stall', 'vault', 'imports', 'parcels', 'market']) {
            tab(element, key).click();
            await flush(fixture);
            modes[key] = frame.classList.contains('scroll-none');
        }
        expect(modes).toEqual({ stall: true, vault: true, imports: true, parcels: false, market: false });
    });
});

/**
 * No visible change across the split into a shell, a store and five
 * counters: every tab's rendered DOM, recorded from the one-component
 * dialog before the move and compared against the split one after it.
 *
 * Normalized for what is not the player's: Angular's encapsulation
 * attributes, its comment anchors, the counters' own host elements (each is
 * `display: contents`, so it boxes nothing), and the per-instance numbers
 * in the strip's, the rail's and the frame's ids. A redesign that changes a
 * tab on purpose regenerates it (`pnpm run test:goldens:update`).
 */
describe('Trade Post DOM, tab by tab (golden)', () => {
    const GOLDEN_PATH = join(
        nodeProcess?.cwd() ?? '',
        'src/testing/goldens/trade-post-tabs.golden.json',
    );
    const UPDATE_GOLDENS = nodeProcess?.env['UPDATE_GOLDENS'] === '1';

    const provenance = {
        mint: {
            source: 'board' as const,
            sourceId: 'mission-1',
            dayKey: '2026-09-10',
            mintedFor: 7,
            at: '2026-09-10T00:00:00.000Z',
        },
        chain: [],
    };
    const vault: VaultResponse = {
        items: [
            { id: 1, itemId: 'reviver_seed', qty: 3, provenance, updatedAt: '2026-09-10T00:00:00.000Z' },
            { id: 2, itemId: 'oran_berry', qty: 1, provenance, updatedAt: '2026-09-10T00:00:00.000Z' },
        ],
        pokemon: [
            { id: '00000000-0000-4000-8000-000000000001', species: 'eevee', mirror: { level: 12 } },
            { id: '00000000-0000-4000-8000-000000000002', species: 'pichu', mirror: null },
        ] as unknown as VaultResponse['pokemon'],
        wallet: 250,
        frozen: false,
        serverTime: '2026-09-11T00:00:00.000Z',
    };
    const listing = (over: Partial<Listing>): Listing => ({
        id: 1,
        sellerId: 9,
        sellerTeamName: 'Team Brine',
        kind: 'item',
        itemId: 'reviver_seed',
        qty: 2,
        pokemon: null,
        priceEach: 300,
        total: 600,
        status: 'active',
        expiresAt: '2026-09-20T12:00:00.000Z',
        createdAt: '2026-09-10T12:00:00.000Z',
        soldAt: null,
        ...over,
    });
    const listings: Listing[] = [
        listing({}),
        listing({
            id: 2,
            sellerTeamName: null,
            kind: 'pokemon',
            itemId: null,
            qty: 1,
            pokemon: vault.pokemon[0],
            total: 900,
            status: 'sold',
        }),
    ];
    const parcel = (over: Partial<Parcel>): Parcel => ({
        id: 1,
        fromId: 41,
        toId: 7,
        offer: { items: [{ itemId: 'oran_berry', qty: 2 }], pokemonIds: [], poke: 50 },
        ask: { items: [], pokemonIds: [], poke: 0 },
        status: 'pending',
        expiresAt: '2026-09-20T12:00:00.000Z',
        createdAt: '2026-09-10T12:00:00.000Z',
        settledAt: null,
        ...over,
    });

    function richMarket(overrides: Partial<Record<string, unknown>> = {}) {
        return marketStub({
            signedIn: true,
            browse: async () => ({
                data: { items: listings, nextCursor: 'next', hasMore: true },
                source: 'server' as const,
            }),
            myListings: async () => ({
                data: { items: [listings[0], { ...listings[1], status: 'cancelled' }], nextCursor: null, hasMore: false },
                source: 'server' as const,
            }),
            vault: async () => ({ data: vault, source: 'server' as const }),
            imports: async () => ({
                data: {
                    dayKey: '2026-09-11',
                    serverTime: '',
                    rows: [
                        { itemId: 'reviver_seed', price: 400, buyback: 150, qtyLeft: 2 },
                        { itemId: 'oran_berry', price: 40, buyback: 10, qtyLeft: 0 },
                    ],
                },
                source: 'server' as const,
            }),
            parcels: async () => ({
                data: {
                    inbox: [
                        parcel({}),
                        parcel({ id: 2, status: 'accepted', offer: { items: [], pokemonIds: ['00000000-0000-4000-8000-000000000003'], poke: 0 } }),
                    ],
                    outbox: [
                        parcel({ id: 3, fromId: 7, toId: 52, ask: { items: [{ itemId: 'reviver_seed', qty: 1 }], pokemonIds: [], poke: 0 } }),
                    ],
                },
                source: 'server' as const,
            }),
            ...overrides,
        });
    }

    /** The player's DOM, minus what only Angular and the instance count say. */
    function normalize(root: HTMLElement): string {
        const clone = root.cloneNode(true) as HTMLElement;
        for (const host of [...clone.querySelectorAll('*')].filter(el => /-counter$/.test(el.localName))) {
            host.replaceWith(...host.childNodes);
        }
        const walker = document.createTreeWalker(clone, NodeFilter.SHOW_COMMENT);
        const comments: Node[] = [];
        while (walker.nextNode()) comments.push(walker.currentNode);
        for (const comment of comments) comment.parentNode!.removeChild(comment);
        for (const el of [clone, ...clone.querySelectorAll('*')]) {
            for (const attr of [...el.attributes]) {
                if (/^(_ngcontent|_nghost|ng-reflect)-/.test(attr.name)) el.removeAttribute(attr.name);
            }
        }
        return clone.innerHTML
            // pmd-tabs-12-tab-market, pmd-cursor-rail-3, pmd-scroll-region-50…
            .replace(/\b(pmd(?:-[a-z]+)+)-\d+(?=[-"\s])/g, '$1-N')
            .replace(/>\s+</g, '><')
            .replace(/\s+/g, ' ')
            .trim();
    }

    async function face(
        market: ReturnType<typeof marketStub>,
        key: string,
        arrange?: (element: HTMLElement) => void,
    ): Promise<string> {
        vi.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(function (this: Date) {
            return this.toISOString().slice(0, 10);
        });
        const fixture = await render(market);
        const element = fixture.nativeElement as HTMLElement;
        if (key !== 'market') {
            tab(element, key).click();
            await flush(fixture);
        }
        if (arrange) {
            arrange(element);
            await flush(fixture);
        }
        return normalize(element);
    }

    /** The first row's pick button, so the price/compose form is up. */
    const pickFirst = (element: HTMLElement) =>
        [...element.querySelectorAll<HTMLButtonElement>('.row button')]
            .find(button => button.textContent?.includes(enText('story.market.list.pick')))!
            .click();

    afterEach(() => vi.restoreAllMocks());

    it('renders every tab exactly as the one-component dialog did', async () => {
        const faces: Record<string, string> = {
            'market (guest, offline)': await face(marketStub(), 'market'),
            market: await face(richMarket(), 'market'),
            stall: await face(richMarket(), 'stall'),
            'stall (a pick chosen)': await face(richMarket(), 'stall', pickFirst),
            vault: await face(richMarket(), 'vault'),
            'vault (frozen, offline)': await face(
                richMarket({
                    vault: async () => ({ data: { ...vault, frozen: true }, source: 'local' as const }),
                }),
                'vault',
            ),
            imports: await face(richMarket(), 'imports'),
            parcels: await face(richMarket(), 'parcels'),
            'parcels (a pick chosen)': await face(richMarket(), 'parcels', pickFirst),
        };
        if (UPDATE_GOLDENS) {
            writeFileSync(GOLDEN_PATH, JSON.stringify(faces, null, 2) + '\n');
            return;
        }
        const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as Record<string, string>;
        expect(Object.keys(faces)).toEqual(Object.keys(golden));
        for (const [name, html] of Object.entries(faces)) {
            expect(html, name).toBe(golden[name]);
        }
    });
});
