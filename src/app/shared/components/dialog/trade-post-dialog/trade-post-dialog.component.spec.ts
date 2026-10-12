import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { RANK_TIER_RP } from '@singularity/pmd-contracts';
import type { MarketPage, VaultResponse, Withdrawal } from '@singularity/pmd-contracts';
import { TradePostDialogComponent } from './trade-post-dialog.component';
import { MarketService } from '../../../../core/services/market/market.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { VaultWithdrawalService } from '../../../../core/services/market/vault-withdrawal.service';
import type { WithdrawalDelivery } from '../../../../core/services/market/vault-withdrawal.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { StoryStateService } from '../../../../core/services/story/story-state.service';
import { BALANCE, MARKET } from '../../../config/balance.config';

/**
 * The Post's face (doc 24 §8). Rendered against the REAL en.json, so a
 * renamed or dropped `story.market.*` key fails here as well as in
 * validate:story-keys, and the accessibility contract is asserted on the DOM
 * that actually ships: tablist semantics, announced sort order, a labelled
 * price input, and the offline face reading as an authored line rather than
 * an error.
 */

const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(p => join(process.cwd(), p))
    .find(existsSync);
const EN = JSON.parse(readFileSync(EN_JSON!, 'utf-8')) as Record<string, unknown>;

function lookup(key: string): string {
    let node: unknown = EN;
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    if (typeof node !== 'string') throw new Error(`missing en.json key: ${key}`);
    return node;
}

/** Minimal ngx-translate stand-in: real en.json strings, `{{x}}` params. */
const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        lookup(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        ),
};

const emptyMarketPage: MarketPage = { items: [], nextCursor: null, hasMore: false };
const emptyVault: VaultResponse = {
    items: [],
    pokemon: [],
    wallet: 0,
    frozen: false,
    serverTime: '2026-09-11T00:00:00.000Z',
};

function marketStub(overrides: Partial<Record<string, unknown>> = {}) {
    return {
        signedIn: false,
        rateLimited: () => false,
        refusal: () => null,
        browse: async () => ({ data: emptyMarketPage, source: 'local' as const }),
        myListings: async () => ({ data: emptyMarketPage, source: 'local' as const }),
        vault: async () => ({ data: emptyVault, source: 'local' as const }),
        imports: async () => ({
            data: { dayKey: '', serverTime: '', rows: [] },
            source: 'local' as const,
        }),
        parcels: async () => ({ data: { inbox: [], outbox: [] }, source: 'local' as const }),
        ...overrides,
    };
}

/**
 * A counter's tab, by the words on it. The strip owns the ids now, so
 * nothing outside it should be spelling one out — and a label lookup fails
 * loudly on a renamed key, which an id never did.
 */
function tab(element: HTMLElement, key: string): HTMLButtonElement {
    const label = lookup(`story.market.tabs.${key}`);
    return [...element.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
        button => button.textContent!.trim() === label,
    )!;
}

/** Let the component's async loads settle, then re-render. */
async function flush(fixture: { detectChanges(): void }): Promise<void> {
    for (let i = 0; i < 3; i++) {
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
    }
}

/** The withdrawal door: nothing to recover, and every delivery lands and is acked. */
function withdrawalsStub(overrides: Partial<Record<string, unknown>> = {}) {
    return {
        recover: async (): Promise<WithdrawalDelivery[]> => [],
        deliver: async (withdrawal: Withdrawal): Promise<WithdrawalDelivery> => ({
            withdrawal,
            outcome:
                withdrawal.payload.kind === 'poke'
                    ? { applied: true, kind: 'poke', amount: withdrawal.payload.poke, bankMoney: 0 }
                    : { applied: true, kind: 'item', itemId: 'reviver_seed', toBag: 1, toStorage: 0 },
            ack: { acked: true },
        }),
        ...overrides,
    };
}

async function render(
    market: ReturnType<typeof marketStub>,
    confirm = false,
    withdrawals: ReturnType<typeof withdrawalsStub> = withdrawalsStub(),
    rankPoints = 0,
) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [TradePostDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close: () => undefined } },
            { provide: MarketService, useValue: market },
            { provide: SaveService, useValue: { getProfile: async () => ({ rankPoints }) } },
            { provide: VaultWithdrawalService, useValue: withdrawals },
            {
                provide: DialogService,
                // `drivesInput` is what the shared tab strip asks before it
                // answers a shoulder or its keyboard pair, and `inputPane`
                // what a page key asks (PageOwnerService); a stub without
                // them throws out of a document listener, where nothing
                // catches. The dialog is the surface being driven.
                useValue: {
                    confirm: async () => confirm,
                    drivesInput: () => true,
                    inputPane: () => document.body,
                },
            },
            { provide: StoryStateService, useValue: { speciesName: (s: string) => s } },
            { provide: TranslationService, useValue: transStub },
        ],
    });
    const fixture = TestBed.createComponent(TradePostDialogComponent);
    fixture.detectChanges();
    await flush(fixture);
    return fixture;
}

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
        expect(message?.textContent).toContain(lookup('story.market.rateLimited'));
        expect(message?.closest('[role="status"]')).not.toBeNull();
    });

    it('fetches only the market page on pagination and ignores repeated selection of its tab', async () => {
        const browse = vi.fn().mockResolvedValue({
            data: { items: [], nextCursor: 'next-page', hasMore: true }, source: 'server',
        });
        const vault = vi.fn();
        const imports = vi.fn();
        const parcels = vi.fn();
        const myListings = vi.fn();
        const fixture = await render(marketStub({ browse, vault, imports, parcels, myListings }));
        const element = fixture.nativeElement as HTMLElement;
        tab(element, 'market').click();
        await flush(fixture);
        expect(browse).toHaveBeenCalledTimes(1);
        element.querySelector<HTMLButtonElement>('.pager button:last-of-type')!.click();
        await flush(fixture);
        expect(browse).toHaveBeenCalledTimes(2);
        expect(browse.mock.calls[1][0]).toMatchObject({ cursor: 'next-page' });
        for (const read of [vault, imports, parcels, myListings]) expect(read).not.toHaveBeenCalled();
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

    it('announces sort state on the sortable headers, not by colour', () => {
        const sortable = [...host.querySelectorAll('th[aria-sort]')];
        expect(sortable.length).toBeGreaterThan(0);
        // Default sort is 'newest': the Listed column is sorted, the rest not
        const states = sortable.map(th => th.getAttribute('aria-sort'));
        expect(states).toContain('ascending');
        expect(states).toContain('none');
        // The sorted header's own label carries the direction glyph, so the
        // state survives without colour or an icon font.
        const sortedHeader = sortable.find(th => th.getAttribute('aria-sort') === 'ascending')!;
        expect(sortedHeader.textContent).toContain('▲');
        // …and its accessible name says it in words.
        const button = sortedHeader.querySelector('button')!;
        expect(button.getAttribute('aria-label')).toContain(
            lookup('story.market.sort.ascending'),
        );
    });

    it('gives the market table a caption so the grid is not an unlabelled slab', () => {
        expect(host.querySelector('caption')?.textContent?.trim()).toBe(
            lookup('story.market.table.caption'),
        );
    });

    it('shows guests the read-only face and the sign-in affordance', () => {
        expect(host.textContent).toContain(lookup('story.market.guest.signin'));
        // No buy affordance without an account
        expect(host.querySelector('tbody button')).toBeNull();
    });

    it('wears the offline face — an authored line, never an error or a spinner', () => {
        const delayed = host.querySelector('[role="note"]');
        expect(delayed?.textContent).toContain('Courier');
        expect(host.textContent).toContain(lookup('story.square.post.delayed'));
        // Nothing simulated: an empty cached page reads as empty, not as
        // invented listings.
        expect(host.textContent).toContain(lookup('story.market.empty.market'));
    });

    it('has one live region so results are announced, not only shown', () => {
        const live = host.querySelectorAll('[aria-live]');
        expect(live).toHaveLength(1);
        expect(live[0].getAttribute('role')).toBe('status');
    });

    describe('a refused write says what the Post said', () => {
        async function withdrawWallet(refusal: unknown) {
            const withdrawPoke = vi.fn().mockResolvedValue(null);
            const fixture = await render(
                marketStub({
                    signedIn: true,
                    vault: async () => ({ data: { ...emptyVault, wallet: 250 }, source: 'server' }),
                    withdrawPoke,
                    refusal: signal(refusal),
                }),
                true,
            );
            const element = fixture.nativeElement as HTMLElement;
            tab(element, 'vault').click();
            await flush(fixture);
            element.querySelector<HTMLButtonElement>('.pane .rows button')!.click();
            await flush(fixture);
            expect(withdrawPoke).toHaveBeenCalledWith(250);
            return element.querySelector('.notice')!.textContent!.trim();
        }

        it('quotes the refusal code’s own line', async () => {
            const notice = await withdrawWallet({
                status: 400,
                code: 'insufficient-wallet',
                raw: 'insufficient-wallet',
            });
            expect(notice).toBe(lookup('story.market.refusal.insufficient-wallet'));
        });

        it('keeps the counter’s own line when nothing came back to quote', async () => {
            expect(await withdrawWallet(null)).toBe(lookup('story.market.withdraw.fail'));
        });
    });

    describe('withdrawal phase two (doc 24 §3.5)', () => {
        const claimedPoke: Withdrawal = {
            id: 88,
            kind: 'poke',
            payload: { kind: 'poke', poke: 250 },
            status: 'claimed',
            claimedAt: '2026-09-23T00:00:00.000Z',
            ackedAt: null,
        };

        async function withdrawWallet(withdrawals: ReturnType<typeof withdrawalsStub>) {
            const fixture = await render(
                marketStub({
                    signedIn: true,
                    vault: async () => ({ data: { ...emptyVault, wallet: 250 }, source: 'server' }),
                    withdrawPoke: async () => claimedPoke,
                }),
                true,
                withdrawals,
            );
            const element = fixture.nativeElement as HTMLElement;
            tab(element, 'vault').click();
            await flush(fixture);
            element.querySelector<HTMLButtonElement>('.pane .rows button')!.click();
            await flush(fixture);
            return element.querySelector('.notice')!.textContent!.trim();
        }

        const landed = (ack: WithdrawalDelivery['ack']) =>
            vi.fn(
                async (withdrawal: Withdrawal): Promise<WithdrawalDelivery> => ({
                    withdrawal,
                    outcome: { applied: true, kind: 'poke', amount: 250, bankMoney: 250 },
                    ack,
                }),
            );

        it('hands the claimed withdrawal to the door and says it landed', async () => {
            const deliver = landed({ acked: true });
            const notice = await withdrawWallet(withdrawalsStub({ deliver }));
            expect(deliver).toHaveBeenCalledWith(claimedPoke);
            expect(notice).toBe(
                lookup('story.market.withdraw.ok.poke').replace('{{amount}}', '250'),
            );
        });

        it('says a coded ack refusal AFTER the goods landed, never instead of it', async () => {
            const deliver = landed({
                acked: false,
                refusal: { status: 404, code: 'withdrawal-gone', raw: 'withdrawal-gone' },
            });
            const notice = await withdrawWallet(withdrawalsStub({ deliver }));
            expect(notice).toBe(
                `${lookup('story.market.withdraw.ok.poke').replace('{{amount}}', '250')} ${lookup(
                    'story.market.refusal.withdrawal-gone',
                )}`,
            );
        });

        it('keeps quiet about an ack that simply never came back — recovery finishes it', async () => {
            const deliver = landed({ acked: false, refusal: null });
            const notice = await withdrawWallet(withdrawalsStub({ deliver }));
            expect(notice).toBe(
                lookup('story.market.withdraw.ok.poke').replace('{{amount}}', '250'),
            );
        });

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
                lookup('story.market.withdraw.recovered').replace('{{goods}}', 'Reviver Seed ×2'),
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

    it('explains, on the Sell tab, why there is nothing to list', async () => {
        const fixture = await render(marketStub({ signedIn: true }));
        const element = fixture.nativeElement as HTMLElement;
        tab(element, 'stall').click();
        await flush(fixture);
        expect(tab(element, 'stall').textContent!.trim()).toBe('Sell');
        expect(element.textContent).toContain(lookup('story.market.list.heading'));
        expect(element.textContent).toContain(lookup('story.market.empty.listable'));
    });

    // The count is the Post's own rule (stallSlotsForTier in pmd-contracts),
    // which api-time enforces: a client copy once said 1 at Normal and 12 at
    // Guildmaster while the server allowed 3 and capped at 10.
    it.each([
        { rank: 'Normal', rankPoints: 0, slots: 3 },
        { rank: 'Guildmaster', rankPoints: RANK_TIER_RP[RANK_TIER_RP.length - 1], slots: 10 },
    ])('tells a $rank team it has $slots stall slots, as the Post counts them', async ({ rankPoints, slots }) => {
        const fixture = await render(marketStub({ signedIn: true }), false, withdrawalsStub(), rankPoints);
        const element = fixture.nativeElement as HTMLElement;
        tab(element, 'stall').click();
        await flush(fixture);
        const note = element.querySelector('.note[role="note"]');
        expect(note?.textContent?.trim()).toBe(
            transStub.instant('story.market.list.slots', { open: 0, slots }),
        );
    });

    it('the Imports counter carries the Kecleon brothers’ standing line', async () => {
        const fixture = await render(marketStub({ signedIn: true }));
        const element = fixture.nativeElement as HTMLElement;
        const importsTab = [...element.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
            t => t.textContent?.includes(lookup('story.market.tabs.imports')),
        )!;
        importsTab.click();
        fixture.detectChanges();
        await flush(fixture);
        expect(element.textContent).toContain(lookup('story.square.post.kecleon.1'));
        expect(element.textContent).toContain(lookup('story.square.post.kecleon.2'));
    });

    it('the stall price input is labelled and describes its own bounds', async () => {
        const fixture = await render(
            marketStub({
                signedIn: true,
                vault: async () => ({
                    data: {
                        ...emptyVault,
                        items: [
                            {
                                id: 1,
                                itemId: 'reviver_seed',
                                qty: 1,
                                provenance: {
                                    mint: {
                                        source: 'board' as const,
                                        sourceId: 'mission-1',
                                        dayKey: '2026-09-10',
                                        mintedFor: 7,
                                        at: '2026-09-10T00:00:00.000Z',
                                    },
                                    chain: [],
                                },
                                updatedAt: '2026-09-10T00:00:00.000Z',
                            },
                        ],
                    },
                    source: 'server' as const,
                }),
            }),
        );
        const element = fixture.nativeElement as HTMLElement;
        const stallTab = [...element.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
            t => t.textContent?.includes(lookup('story.market.tabs.stall')),
        )!;
        stallTab.click();
        fixture.detectChanges();
        await flush(fixture);

        const pick = [...element.querySelectorAll<HTMLButtonElement>('.row button')].find(
            b => b.textContent?.includes(lookup('story.market.list.pick')),
        );
        if (!pick) throw new Error(`no pick button in: ${element.textContent}`);
        pick.click();
        fixture.detectChanges();

        const input = element.querySelector<HTMLInputElement>('#post-price')!;
        expect(input).not.toBeNull();
        expect(element.querySelector(`label[for="post-price"]`)).not.toBeNull();
        const hint = element.querySelector(`#${input.getAttribute('aria-describedby')}`)!;
        expect(hint.textContent).toContain('P');
        // The reference price is quoted where the ask is typed
        expect(hint.textContent).toContain('Kecleon Imports asks');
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
        expect(element.textContent).toContain(lookup('story.market.guest.signin'));

        session.set(true);
        fixture.detectChanges();
        expect(element.textContent).not.toContain(lookup('story.market.guest.signin'));
    });

    /**
     * The retro-list migration (doc 29 §7b). Three of the five counters
     * window their rows; the Market's sortable table and the Parcels desk
     * keep the body scroll, so `[scroll]` is bound rather than fixed.
     */
    describe('cursor windowing', () => {
        it.each(['keyboard', 'rail'])(
            'keeps imports on the partial last page through a failed poll (%s)',
            async navigation => {
                const rows = Array.from({ length: BALANCE.cursorListWindow * 2 + 1 }, (_, i) => ({
                    itemId: `import-${i}`,
                    price: 100,
                    buyback: 50,
                    qtyLeft: 1,
                }));
                const imports = vi.fn().mockResolvedValue({
                    data: { dayKey: '2026-09-17', serverTime: '', rows },
                    source: 'server',
                });
                const interval = vi.spyOn(globalThis, 'setInterval');
                const fixture = await render(marketStub({ signedIn: true, imports }));
                const element = fixture.nativeElement as HTMLElement;
                [...element.querySelectorAll<HTMLButtonElement>('.tab')]
                    .find(tab => tab.textContent!.trim() === lookup('story.market.tabs.imports'))!
                    .click();
                await flush(fixture);
                const list = element.querySelector<HTMLElement>('.pane .rows')!;
                const next = element.querySelector<HTMLButtonElement>(
                    '.frame-foot .chev:last-of-type',
                )!;
                const positions = () =>
                    [...list.querySelectorAll('[aria-posinset]')].map(row =>
                        Number(row.getAttribute('aria-posinset')),
                    );
                const page = () =>
                    element.querySelector('.frame-foot .counter')!.textContent!.trim();

                for (let index = 1; index <= 2; index++) {
                    if (navigation === 'keyboard') {
                        list.querySelector<HTMLButtonElement>('[tabindex="0"]')!.focus();
                        document.activeElement!.dispatchEvent(
                            new KeyboardEvent('keydown', {
                                key: 'PageDown', bubbles: true, cancelable: true,
                            }),
                        );
                    } else {
                        next.focus();
                        next.click();
                    }
                    await flush(fixture);
                    expect(page()).toBe(
                        transStub.instant('list_nav.page', { page: index + 1, pages: 3 }),
                    );
                    expect(list.querySelector('.empty-row')).toBeNull();
                }
                expect(next.disabled).toBe(true);
                expect(positions().at(-1)).toBe(rows.length);
                expect(imports).toHaveBeenCalledTimes(1);
                const lastWindow = positions();
                const lastPage = page();

                // MarketService.imports returns local + empty rows on a failed
                // read. The periodic refresh used to replace the list with it.
                imports.mockResolvedValue({
                    data: { dayKey: '', serverTime: '', rows: [] }, source: 'local',
                });
                const poll = interval.mock.calls.find(
                    ([, delay]) => delay === MARKET.pollIntervalMs,
                )![0];
                expect(typeof poll).toBe('function');
                (poll as () => void)();
                await flush(fixture);
                expect(imports).toHaveBeenCalledTimes(2);
                expect(positions()).toEqual(lastWindow);
                expect(page()).toBe(lastPage);
                expect(list.textContent).not.toContain(lookup('story.square.post.kecleon.2'));
                expect(element.textContent).toContain(lookup('story.square.post.delayed'));

                // An authoritative empty stock still clears the list.
                imports.mockResolvedValue({
                    data: { dayKey: '2026-09-17', serverTime: '', rows: [] }, source: 'server',
                });
                (poll as () => void)();
                await flush(fixture);
                expect(list.textContent).toContain(lookup('story.square.post.kecleon.2'));
            },
        );

        async function openTab(label: string) {
            const fixture = await render(marketStub());
            const element = fixture.nativeElement as HTMLElement;
            [...element.querySelectorAll<HTMLButtonElement>('.tab')]
                .find(tab => tab.textContent!.trim() === lookup(label))!
                .click();
            fixture.detectChanges();
            return element;
        }

        it('windows both Stall lists under one shared pager', async () => {
            const element = await openTab('story.market.tabs.stall');
            expect(element.querySelectorAll('.pane')).toHaveLength(2);
            const rails = Array.from(element.querySelectorAll<HTMLElement>('app-pmd-cursor-rail'))
                .filter(rail => rail.style.display !== 'none');
            expect(rails).toHaveLength(1);
            for (const list of element.querySelectorAll('.pane .rows')) {
                expect(list.getAttribute('role')).toBe('list');
                expect(list.getAttribute('data-pmd-arrow-owner')).not.toBeNull();
            }
            // Nothing to trade in this stub, so each list says so INSIDE
            // itself — an empty state outside the window would be a row the
            // measurement then tried to divide by.
            for (const list of element.querySelectorAll('.pane .rows')) {
                expect(list.querySelectorAll('li.empty-row')).toHaveLength(1);
            }
        });

        it('folds the wallet into the vault list instead of railing it alone', async () => {
            const element = await openTab('story.market.tabs.vault');
            expect(element.querySelectorAll('.pane')).toHaveLength(1);
            expect(element.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);
        });

        /**
         * The Market is a sortable data TABLE with a keyset pager, and the
         * Parcels desk has rows carrying two controls — doc 29 §7a's grid
         * case. Both keep the frame's body scroll, which is what the bound
         * `[scroll]` is for.
         */
        it('leaves the Market counter scrolling, with no rail', async () => {
            const fixture = await render(marketStub());
            const element = fixture.nativeElement as HTMLElement;
            expect(element.querySelector('table.grid')).not.toBeNull();
            expect(element.querySelector('app-pmd-cursor-rail')).toBeNull();
            const frame = element.querySelector('app-pmd-dialog-frame')!;
            expect(frame.classList.contains('scroll-none')).toBe(false);
        });
    });
});
