import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import type { Listing, MarketPage, Parcel, VaultResponse, Withdrawal } from '@singularity/pmd-contracts';
import type { WithdrawalDelivery } from '../../../services/vault-withdrawal.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import type { DialogInputClaim } from '../../../../../core/services/dialog/dialog.service';
import { SignInDialogComponent } from '../../../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component';
import { enText } from '../../../../../../testing/en-pack';
import { BALANCE } from '../../../../../shared/config/balance.config';
import {
    emptyMarketPage,
    emptyVault,
    flush,
    marketStub,
    render,
    tab,
    withdrawalsStub,
} from '../../../../../../testing/trade-post-harness';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { TradePostStore } from './trade-post-store';
import { POST_TABS, openingPostTab } from './trade-post-dialog.component';
import type { TradePostDialogComponent } from './trade-post-dialog.component';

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
        sortToggle(element, 'story.market.sort.priceAsc').click();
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

    describe('a guest', () => {
        it('browses the Market with no write controls, and no note on top', () => {
            expect(host.querySelector('app-trade-post-market-counter')).not.toBeNull();
            // No buy affordance without an account
            expect(host.querySelector('tbody button')).toBeNull();
            expect(host.querySelector('.guest')).toBeNull();
            expect(wallet(host)).toBe(enText('story.market.wallet.guest'));
        });

        it('browses the Kecleon Imports stock, with no Buy and no sell-back', async () => {
            const fixture = await render(
                marketStub({
                    imports: async () => ({
                        data: { dayKey: '2026-09-11', serverTime: '', rows: [{ itemId: 'oran_berry', price: 40, buyback: 10, qtyLeft: 3 }] },
                        source: 'server' as const,
                    }),
                }),
            );
            const element = fixture.nativeElement as HTMLElement;
            tab(element, 'imports').click();
            await flush(fixture);
            expect(element.textContent).toContain('Oran Berry');
            // The pane shows the prices; a guest gets no Buy and no Sell toggle.
            expect(element.querySelector('.tab-panel .panel-actions button')).toBeNull();
            expect(element.querySelector('.tab-panel [role="toolbar"]')).toBeNull();
            expect(element.textContent).not.toContain(enText('story.market.imports.mode.sell'));
            expect(element.querySelector('.guest')).toBeNull();
        });

        it.each(['stall', 'vault', 'parcels'])(
            'gets one authored sign-in state on %s, in place of the counter',
            async key => {
                const fixture = await render(marketStub());
                const element = fixture.nativeElement as HTMLElement;
                const open = vi.spyOn(TestBed.inject(DialogService), 'open');
                tab(element, key).click();
                await flush(fixture);
                const guest = element.querySelector<HTMLElement>('.tab-panel .guest')!;
                expect(guest.querySelector('h3')!.textContent!.trim()).toBe(enText('story.market.guest.heading'));
                expect(guest.getAttribute('aria-labelledby')).toBe(guest.querySelector('h3')!.id);
                expect(element.querySelector('[class*="-counter"]')).toBeNull();
                // The only control in the panel is the one door.
                const buttons = element.querySelectorAll<HTMLButtonElement>('.tab-panel button');
                expect([...buttons].map(button => button.textContent!.trim())).toEqual([
                    enText('story.market.guest.action'),
                ]);
                buttons[0].click();
                expect(open).toHaveBeenCalledWith(SignInDialogComponent);
                // Plain text in the body: the frame keeps its body scroll.
                expect(element.querySelector('app-pmd-dialog-frame')!.classList.contains('scroll-none')).toBe(false);
                // The tabs stay browsable.
                expect(element.querySelectorAll('[role="tab"]')).toHaveLength(5);
            },
        );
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

    it('draws no footer band while the live region has nothing to say, and keeps the region in place', async () => {
        // At 1920x1080 the empty band was ~95 CSS px under Your stall's
        // shelf while its price form scrolled beside it (operator,
        // 2026-11-23). The region stays in the DOM, so a notice is still
        // announced when it lands.
        // Every read answered by the server, so there is no saved-copy line.
        const fixture = await render(
            marketStub({
                signedIn: true,
                browse: vi.fn().mockResolvedValue({ data: emptyMarketPage, source: 'server' }),
                vault: async () => ({ data: { ...emptyVault, wallet: 1000 }, source: 'server' as const }),
            }),
            false,
            withdrawalsStub(),
        );
        const element = fixture.nativeElement as HTMLElement;
        const frame = element.querySelector('app-pmd-dialog-frame')!;
        const footer = element.querySelector('.footer')!;
        const live = footer.querySelector('[role="status"][aria-live="polite"]');
        expect(live).not.toBeNull();
        expect(footer.querySelector('.delayed')).toBeNull();
        expect(frame.classList.contains('quiet-foot')).toBe(true);
        expect(footer.classList.contains('quiet')).toBe(true);

        // A notice brings the band back, in the same region.
        const store = fixture.debugElement.injector.get(TradePostStore);
        store.notice.set('Bought Oran Berry ×10.');
        await flush(fixture);
        expect(frame.classList.contains('quiet-foot')).toBe(false);
        expect(footer.classList.contains('quiet')).toBe(false);
        expect(footer.querySelector('[role="status"]')).toBe(live);
        expect(live!.textContent).toContain('Bought Oran Berry ×10.');

        store.notice.set('');
        await flush(fixture);
        expect(frame.classList.contains('quiet-foot')).toBe(true);
    });

    it('keeps the band for the delayed line: a saved copy is said, notice or not', () => {
        // The default stub is the offline face (a cached page).
        const frame = host.querySelector('app-pmd-dialog-frame')!;
        expect(host.querySelector('.footer .delayed')).not.toBeNull();
        expect(frame.classList.contains('quiet-foot')).toBe(false);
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

        it('says a Pokémon is still waiting for a roster place, on every visit until it lands (doc 93 §5.3)', async () => {
            const recover = async (): Promise<WithdrawalDelivery[]> => [
                {
                    withdrawal: { ...claimedPoke, payload: { kind: 'item', itemId: 'reviver_seed', qty: 2 } },
                    outcome: { applied: false, reason: 'roster-full' },
                    ack: null,
                },
            ];
            const fixture = await render(marketStub({ signedIn: true }), false, withdrawalsStub({ recover }));
            const notice = (fixture.nativeElement as HTMLElement).querySelector('.notice')!;
            expect(notice.textContent!.trim()).toBe(
                enText('story.market.withdraw.roster-full')
                    .replace('{{good}}', 'Reviver Seed ×2')
                    .replace('{{cap}}', BALANCE.rosterCap.toLocaleString()),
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
        // (playtest 2026-09-12). The guest state has to follow the account,
        // not the frame the dialog happened to open in.
        const session = signal(false);
        const vault = async () => ({ data: { ...emptyVault, wallet: 40 }, source: 'server' as const });
        const market = Object.defineProperty(marketStub({ vault }), 'signedIn', {
            get: () => session(),
        }) as ReturnType<typeof marketStub>;

        const fixture = await render(market);
        const element = fixture.nativeElement as HTMLElement;
        tab(element, 'vault').click();
        await flush(fixture);
        expect(element.querySelector('.guest')).not.toBeNull();
        expect(wallet(element)).toBe(enText('story.market.wallet.guest'));

        session.set(true);
        await flush(fixture);
        expect(element.querySelector('.guest')).toBeNull();
        expect(element.querySelector('app-trade-post-vault-counter')).not.toBeNull();
        // …and the wallet is read for the account that turned up.
        expect(wallet(element)).toContain(walletLine(40));
    });

    /** The Market rail's next-page chevron. */
    const nextPage = (element: HTMLElement): HTMLButtonElement =>
        element.querySelector<HTMLButtonElement>(
            `app-pmd-cursor-rail button[aria-label="${enText('list_nav.next_page')}"]`,
        )!;

    describe('the counter it opens on (doc 87 §2.1: the postmaster and the sorter)', () => {
        it('opens on the Market with no data, as every other caller opens it', () => {
            expect(openingPostTab(undefined)).toBe('market');
            expect(openingPostTab(null)).toBe('market');
            expect(openingPostTab({})).toBe('market');
            expect(tab(host, 'market').getAttribute('aria-selected')).toBe('true');
        });

        it('takes each of the five it is handed, and nothing else', () => {
            for (const key of POST_TABS) expect(openingPostTab({ tab: key })).toBe(key);
            expect(openingPostTab({ tab: 'counter' as never })).toBe('market');
        });

        it('opens on the Vault for the sorter, with all five tabs still in the strip', async () => {
            const fixture = await render(marketStub({ signedIn: true }), false, withdrawalsStub(), 0, [
                { provide: DIALOG_DATA, useValue: { tab: 'vault' } },
            ]);
            const element = fixture.nativeElement as HTMLElement;
            const tabs = [...element.querySelectorAll('[role="tab"]')];
            expect(tabs).toHaveLength(POST_TABS.length);
            const selected = tabs.filter(t => t.getAttribute('aria-selected') === 'true');
            expect(selected).toEqual([tab(element, 'vault')]);
            expect(element.querySelector('app-trade-post-vault-counter')).not.toBeNull();
            expect(element.querySelector('app-trade-post-market-counter')).toBeNull();
        });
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
        const priceToggle = () => sortToggle(element, 'story.market.sort.priceAsc');
        priceToggle().click();
        await flush(fixture);
        nextPage(element).click();
        await flush(fixture);
        expect(priceToggle().getAttribute('aria-pressed')).toBe('true');

        tab(element, 'vault').click();
        await flush(fixture);
        tab(element, 'market').click();
        await flush(fixture);

        expect(priceToggle().getAttribute('aria-pressed')).toBe('true');
        expect(element.querySelector('app-pmd-cursor-rail .counter')!.textContent!.trim()).toBe(
            enText('list_nav.page_open').replace('{{page}}', '2'),
        );
        expect(browse.mock.calls.at(-1)![0]).toMatchObject({ sort: 'price-asc', cursor: 'next-page' });
    });

    it('tells the frame what each counter scrolls: none, since all five window', async () => {
        const fixture = await render(marketStub({ signedIn: true }));
        const element = fixture.nativeElement as HTMLElement;
        const frame = element.querySelector('app-pmd-dialog-frame')!;
        const modes: Record<string, boolean> = {};
        for (const key of ['stall', 'vault', 'imports', 'parcels', 'market']) {
            tab(element, key).click();
            await flush(fixture);
            modes[key] = frame.classList.contains('scroll-none');
        }
        expect(modes).toEqual({ stall: true, vault: true, imports: true, parcels: true, market: true });
    });

    describe('the header', () => {
        it('shows the Post wallet on every counter, in words that it is Post money', async () => {
            const fixture = await render(
                marketStub({
                    signedIn: true,
                    vault: async () => ({ data: { ...emptyVault, wallet: 250 }, source: 'server' as const }),
                }),
            );
            const element = fixture.nativeElement as HTMLElement;
            for (const key of POST_TABS) {
                tab(element, key).click();
                await flush(fixture);
                const line = element.querySelector('.head .wallet')!;
                expect(line.getAttribute('role'), key).toBe('status');
                expect(wallet(element), key).toContain(walletLine(250));
                expect(wallet(element), key).toContain(enText('story.market.wallet.apart'));
            }
        });

        it('says the balance is not known rather than 0 when the Post cannot be reached', async () => {
            const fixture = await render(marketStub({ signedIn: true }));
            expect(wallet(fixture.nativeElement as HTMLElement)).toBe(enText('story.market.wallet.unknown'));
        });

        it('reads the wallet again after a Market buy spends it', async () => {
            let balance = 900;
            const listing = {
                id: 5, sellerId: 9, sellerTeamName: 'Team Brine', kind: 'item', itemId: 'reviver_seed', qty: 1,
                pokemon: null, priceEach: 300, total: 300, status: 'active',
                expiresAt: '2026-09-20T12:00:00.000Z', createdAt: '2026-09-10T12:00:00.000Z', soldAt: null,
            } as Listing;
            const fixture = await render(
                marketStub({
                    signedIn: true,
                    browse: async () => ({ data: { items: [listing], nextCursor: null, hasMore: false }, source: 'server' as const }),
                    vault: async () => ({ data: { ...emptyVault, wallet: balance }, source: 'server' as const }),
                    buy: async () => {
                        balance -= 300;
                        return { ...listing, status: 'sold' };
                    },
                }),
                true,
            );
            const element = fixture.nativeElement as HTMLElement;
            expect(wallet(element)).toContain(walletLine(900));
            element.querySelector<HTMLButtonElement>('.panel-actions button')!.click();
            await flush(fixture);
            expect(wallet(element)).toContain(walletLine(600));
        });

        it('says Pelipper’s frozen line once, in the header', async () => {
            const fixture = await render(
                marketStub({
                    signedIn: true,
                    vault: async () => ({ data: { ...emptyVault, frozen: true }, source: 'server' as const }),
                }),
            );
            const element = fixture.nativeElement as HTMLElement;
            for (const key of ['market', 'vault']) {
                tab(element, key).click();
                await flush(fixture);
                const lines = [...element.querySelectorAll('[role="note"]')].filter(
                    note => note.textContent!.trim() === enText('story.market.vault.frozen'),
                );
                expect(lines, key).toHaveLength(1);
                expect(lines[0].closest('.head'), key).not.toBeNull();
            }
        });
    });

    describe('How the Post works', () => {
        let fixture: ComponentFixture<TradePostDialogComponent>;
        let element: HTMLElement;
        let claims: DialogInputClaim[];
        let released: number;

        beforeEach(async () => {
            fixture = await render(marketStub({ signedIn: true }));
            element = fixture.nativeElement as HTMLElement;
            claims = [];
            released = 0;
            vi.spyOn(TestBed.inject(DialogService), 'claimInput').mockImplementation(claim => {
                claims.push(claim);
                return () => released++;
            });
        });

        const button = () => element.querySelector<HTMLButtonElement>('.head .how')!;
        const card = () => element.querySelector<HTMLElement>('lib-game-popover');

        async function openWith(key: 'Enter' | ' '): Promise<void> {
            button().focus();
            expect(pressActivationKey(button(), key)).toBe(true);
            await flush(fixture);
            await fixture.whenStable();
            await flush(fixture);
        }

        it.each([
            ['Enter', 'Enter' as const],
            ['Space', ' ' as const],
        ])('opens on %s, explains the Post in three lines, and takes focus', async (_name, key) => {
            expect(button().textContent!.trim()).toBe(enText('story.market.how.button'));
            expect(card()).toBeNull();
            await openWith(key);
            const opened = card()!;
            expect(opened.getAttribute('role')).toBe('dialog');
            expect(opened.id).toBe(button().getAttribute('aria-controls'));
            expect(button().getAttribute('aria-expanded')).toBe('true');
            expect(element.querySelector('#' + opened.getAttribute('aria-labelledby'))!.textContent!.trim()).toBe(
                enText('story.market.how.title'),
            );
            expect([...opened.querySelectorAll('li')].map(li => li.textContent!.trim())).toEqual([
                enText('story.market.how.1'),
                enText('story.market.how.2'),
                enText('story.market.how.3'),
            ]);
            expect(opened.contains(document.activeElement)).toBe(true);
        });

        it('closes on Escape, with focus back on its button and the Post still open', async () => {
            await openWith('Enter');
            const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
            (document.activeElement as HTMLElement).dispatchEvent(escape);
            await flush(fixture);
            expect(card()).toBeNull();
            expect(escape.defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(button());
            expect(button().getAttribute('aria-expanded')).toBe('false');
        });

        it('answers the pad’s B while focus is inside it, and gives the pad back', async () => {
            await openWith('Enter');
            expect(claims).toHaveLength(1);
            expect(claims[0].element).toBe(card());
            claims[0].cancel();
            await flush(fixture);
            expect(card()).toBeNull();
            expect(released).toBe(1);
            expect(document.activeElement).toBe(button());
        });
    });

    describe('under the tabs', () => {
        it('says what each counter is for, and describes the panel with it', async () => {
            const fixture = await render(marketStub({ signedIn: true }));
            const element = fixture.nativeElement as HTMLElement;
            for (const key of POST_TABS) {
                tab(element, key).click();
                await flush(fixture);
                const panel = element.querySelector('[role="tabpanel"]')!;
                const subtitle = element.querySelector('#' + panel.getAttribute('aria-describedby'))!;
                expect(subtitle.textContent!.trim(), key).toBe(enText(`story.market.subtitle.${key}`));
            }
        });

        it('draws a counter’s step header from the store, and nothing when it has none', async () => {
            const fixture = await render(marketStub({ signedIn: true }));
            const element = fixture.nativeElement as HTMLElement;
            expect(element.querySelector('app-pmd-trade-summary')).toBeNull();

            const store = fixture.debugElement.injector.get(TradePostStore);
            store.summary.set({
                give: [{ kind: 'poke', amount: 300 }],
                get: [{ kind: 'item', itemId: 'reviver_seed', qty: 1 }],
                with: 'Team Brine',
                status: { text: 'Ready to buy', tone: 'ready' },
                step: { index: 2, total: 3, name: 'Confirm' },
            });
            fixture.detectChanges();
            const summary = element.querySelector('.tab-panel app-pmd-trade-summary')!;
            expect(summary.querySelector('[data-field="with"]')!.textContent).toContain('Team Brine');
            expect(summary.querySelector('[data-field="status"]')!.textContent).toContain('Ready to buy');
            expect(summary.querySelector('[data-field="step"]')).not.toBeNull();

            // A step header belongs to the counter that set it.
            tab(element, 'vault').click();
            await flush(fixture);
            expect(store.summary()).toBeNull();
            expect(element.querySelector('app-pmd-trade-summary')).toBeNull();
        });
    });
});

/** The header's wallet line, as read. */
function wallet(element: HTMLElement): string {
    return element.querySelector('.head .wallet')!.textContent!.replace(/\s+/g, ' ').trim();
}

function walletLine(amount: number): string {
    return enText('story.market.wallet.line').replace('{{amount}}', String(amount));
}

/**
 * Every tab's rendered DOM, pinned. Recorded first from the one-component
 * dialog before it was split into a shell, a store and five counters (no
 * visible change across the split), then regenerated once for the shell
 * redesign (the full frame, the wallet header, the subtitle and the guest
 * state), whose diff left every counter's own DOM as it was, but for the
 * Imports list's name, which is the renamed tab's ("Kecleon Imports").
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
            // ngx-ui's stepper numbers its spinbutton and its note.
            .replace(/\blib-game-stepper-\d+/g, 'lib-game-stepper-N')
            // The item shelf's pane label (mintId) and Angular Aria's grid ids
            // (the Market's tiles) differ from run to run.
            .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'UUID')
            .replace(/\b(ng-grid-cell(?:-widget)?)-[a-z0-9]+-\d+/g, '$1-N')
            .replace(/>\s+</g, '><')
            .replace(/\s+/g, ' ')
            .trim();
    }

    async function face(
        market: ReturnType<typeof marketStub>,
        key: string,
        arrange?: (element: HTMLElement, settle: () => Promise<void>) => void | Promise<void>,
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
            await arrange(element, () => flush(fixture));
            await flush(fixture);
        }
        return normalize(element);
    }

    /** The Parcels counter's Send a parcel, and the first good's pane open. */
    const sendFirst = async (element: HTMLElement, settle: () => Promise<void>) => {
        element.querySelector<HTMLButtonElement>('[role="toolbar"] button[data-mode="send"]')!.click();
        await settle();
        element.querySelector<HTMLButtonElement>('.grid [role="gridcell"] button')!.click();
    };

    /** Your stall's List something new, and the first good's form open. */
    const listFirst = async (element: HTMLElement, settle: () => Promise<void>) => {
        [...element.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')]
            .find(button => button.textContent?.trim() === enText('story.market.stall.mode.new'))!
            .click();
        await settle();
        element.querySelector<HTMLButtonElement>('.grid [role="gridcell"] button')!.click();
    };

    /** Kecleon Imports' Sell to the brothers, and the first item's pane open. */
    const sellFirst = async (element: HTMLElement, settle: () => Promise<void>) => {
        [...element.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')]
            .find(button => button.textContent?.trim() === enText('story.market.imports.mode.sell'))!
            .click();
        await settle();
        element.querySelector<HTMLButtonElement>('.grid [role="gridcell"] button')!.click();
    };

    afterEach(() => vi.restoreAllMocks());

    it('renders every tab as the golden recorded it', async () => {
        const faces: Record<string, string> = {
            'market (guest, offline)': await face(marketStub(), 'market'),
            'vault (guest, offline)': await face(marketStub(), 'vault'),
            market: await face(richMarket(), 'market'),
            stall: await face(richMarket(), 'stall'),
            'stall (a good to list)': await face(richMarket(), 'stall', listFirst),
            vault: await face(richMarket(), 'vault'),
            'vault (frozen, offline)': await face(
                richMarket({
                    vault: async () => ({ data: { ...vault, frozen: true }, source: 'local' as const }),
                }),
                'vault',
            ),
            imports: await face(richMarket(), 'imports'),
            'imports (sell to the brothers)': await face(richMarket(), 'imports', sellFirst),
            parcels: await face(richMarket(), 'parcels'),
            'parcels (send a parcel)': await face(richMarket(), 'parcels', sendFirst),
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

/** One of the Market's sort toggles, by its label key. */
function sortToggle(element: HTMLElement, key: string): HTMLButtonElement {
    return [...element.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')].find(
        button => button.textContent!.trim() === enText(key),
    )!;
}
