import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { Listing, MarketPage } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../../core/services/dialog/dialog.service';
import { UI_SHORT_SCREEN_QUERY } from '../../../../../../shared/config/ui-scale.config';
import { PortraitLoaderService } from '../../../../../../shared/lib/portraits/portrait-loader.service';
import { FakeMediaMatcher } from '../../../../../../../testing/fake-media-matcher';
import { describeItem } from '../../../../../../shared/config/item-registry';
import { enText } from '../../../../../../../testing/en-pack';
import { esInstant } from '../../../../../../../testing/es-pack';
import {
    emptyVault,
    flush,
    marketStub,
    render,
    tab,
    transStub,
    withdrawalsStub,
} from '../../../../../../../testing/trade-post-harness';
import type { TradePostDialogComponent } from '../trade-post-dialog.component';
import { TradePostStore } from '../trade-post-store';

/** A listing as `GET /pmd/market` sends one. */
function listing(over: Partial<Listing> = {}): Listing {
    return {
        id: 1,
        sellerId: 9,
        sellerTeamName: 'Team Brine',
        kind: 'item',
        itemId: 'reviver_seed',
        qty: 2,
        pokemon: null,
        priceEach: 150,
        total: 300,
        status: 'active',
        expiresAt: '2026-09-20T12:00:00.000Z',
        createdAt: '2026-09-10T12:00:00.000Z',
        soldAt: null,
        ...over,
    };
}

const eevee = listing({
    id: 2,
    kind: 'pokemon',
    itemId: null,
    qty: 1,
    sellerTeamName: null,
    total: 900,
    priceEach: 900,
    pokemon: { species: 'eevee', mirror: { level: 12 } } as unknown as Listing['pokemon'],
});

function page(items: Listing[], nextCursor: string | null = null): { data: MarketPage; source: 'server' } {
    return { data: { items, nextCursor, hasMore: nextCursor !== null }, source: 'server' };
}

const say = (key: string, params?: Record<string, string | number>): string => transStub.instant(key, params);

/**
 * The Market counter (doc 24 §5, §8): the Kecleon shop's shelf of tiles and
 * its detail pane over one keyset page of the Post, toggles in a toolbar for
 * kind and sort, and a Buy that restates the trade before it happens.
 */
describe('Trade Post: the Market counter', () => {
    let fixture: ComponentFixture<TradePostDialogComponent>;
    let element: HTMLElement;

    afterEach(() => vi.restoreAllMocks());

    async function open(overrides: Partial<Record<string, unknown>> = {}, confirm = false): Promise<void> {
        fixture = await render(marketStub(overrides), confirm);
        element = fixture.nativeElement as HTMLElement;
    }

    /** Signed in, a server wallet of `wallet`, and these listings on the one page. */
    async function openSignedIn(items: Listing[], wallet = 1000, more: Partial<Record<string, unknown>> = {}, confirm = false) {
        await open(
            {
                signedIn: true,
                browse: vi.fn().mockResolvedValue(page(items)),
                vault: async () => ({ data: { ...emptyVault, wallet }, source: 'server' as const }),
                ...more,
            },
            confirm,
        );
    }

    const cells = (): HTMLButtonElement[] => [
        ...element.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button'),
    ];
    const panelTitle = (): string => element.querySelector('.panel .panel-title')!.textContent!.trim();
    const panelSub = (): string => element.querySelector('.panel .panel-sub')!.textContent!.trim();
    const buyButton = (): HTMLButtonElement | null =>
        element.querySelector<HTMLButtonElement>('.panel-actions button');
    const toggle = (label: string): HTMLButtonElement =>
        [...element.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')].find(
            button => button.textContent!.trim() === label,
        )!;
    const notice = (): string => element.querySelector('.footer .notice')!.textContent!.trim();
    /** The one rail under the shelf, or null when it is not drawn. */
    const rail = (): HTMLElement | null => {
        const host = element.querySelector<HTMLElement>('app-pmd-cursor-rail');
        return host && host.style.display !== 'none' ? host : null;
    };
    const railCounter = (): string => rail()!.querySelector('.counter')!.textContent!.trim();
    const railNext = (): HTMLButtonElement =>
        rail()!.querySelector<HTMLButtonElement>(`button[aria-label="${enText('list_nav.next_page')}"]`)!;
    const railPrev = (): HTMLButtonElement =>
        rail()!.querySelector<HTMLButtonElement>(`button[aria-label="${enText('list_nav.prev_page')}"]`)!;
    const emptyState = (): HTMLElement | null => element.querySelector<HTMLElement>('.market-empty');
    const emptyLine = (): string => emptyState()!.querySelector('.lib-empty-state__heading')!.textContent!.trim();
    const emptyButtons = (): HTMLButtonElement[] => [
        ...element.querySelectorAll<HTMLButtonElement>('.market-empty .lib-empty-state__actions button'),
    ];

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        await flush(fixture);
    }

    describe('layout', () => {
        it('is the shop’s shelf: a windowed grid of tiles with its rail, no table, and no frame scroll', async () => {
            await openSignedIn([listing()]);
            expect(element.querySelector('table')).toBeNull();
            expect(element.querySelector('app-pmd-item-shelf .grid[role="grid"]')).not.toBeNull();
            expect(element.querySelectorAll('app-pmd-item-shelf app-pmd-cursor-rail')).toHaveLength(1);
            expect(element.querySelectorAll('.grid [tabindex="0"]')).toHaveLength(1);
            const frame = element.querySelector('app-pmd-dialog-frame')!;
            expect(frame.classList.contains('scroll-none')).toBe(true);
        });

        it('draws an item tile with its icon, name, stack badge and price in gold', async () => {
            await openSignedIn([listing()]);
            const tile = cells()[0];
            expect(tile.querySelector('.name')!.textContent!.trim()).toBe('Reviver Seed');
            expect(tile.querySelector('.qty')!.textContent!.trim()).toBe('×2');
            const price = tile.querySelector('.detail.price')!;
            expect(price.textContent!.trim()).toBe(say('story.shop.grid.price', { price: 300 }));
            expect(tile.querySelector('app-item-icon, .glyph')).not.toBeNull();
            expect(tile.getAttribute('aria-label')).toBe(
                say('story.market.cell.label', { good: 'Reviver Seed ×2', price: 300, seller: 'Team Brine' }),
            );
        });

        it('draws a Pokémon tile as its portrait, with "Name Lv n" and no stack badge', async () => {
            await openSignedIn([eevee]);
            const tile = cells()[0];
            expect(tile.querySelector('app-pokemon-icon')).not.toBeNull();
            expect(tile.querySelector('.name')!.textContent!.trim()).toBe(
                say('story.market.good.pokemon', { name: 'eevee', level: 12 }),
            );
            expect(tile.querySelector('.qty')).toBeNull();
        });

        it('marks a sold or expired listing blocked, with a marker and the reason in its label', async () => {
            await openSignedIn([
                listing({ id: 3, status: 'sold' }),
                listing({ id: 4, status: 'expired' }),
                listing({ id: 5 }),
            ]);
            const [sold, expired, open] = cells();
            for (const [tile, status] of [[sold, 'sold'], [expired, 'expired']] as const) {
                expect(tile.classList.contains('blocked'), status).toBe(true);
                expect(tile.querySelector('.mark')!.textContent!.trim(), status).not.toBe('');
                expect(tile.getAttribute('aria-label'), status).toContain(enText(`story.market.status.${status}`));
            }
            expect(open.classList.contains('blocked')).toBe(false);
            expect(open.querySelector('.mark')).toBeNull();

            // Its Buy stays in the pane, disabled, with the reason above it.
            sold.focus();
            await settle();
            expect(buyButton()!.disabled).toBe(true);
            expect(panelSub()).toContain(
                say('story.market.detail.blocked', { status: enText('story.market.status.sold') }),
            );
        });

        it('says what to do on an empty Market, and how to widen a filtered one', async () => {
            await openSignedIn([]);
            // The shelf's place, centered: ngx-ui's empty state, no grid, no pane.
            expect(emptyState()!.closest('app-pmd-item-shelf')).not.toBeNull();
            expect(emptyState()!.classList.contains('lib-empty-state')).toBe(true);
            expect(element.querySelector('.grid[role="grid"]')).toBeNull();
            expect(emptyLine()).toBe(enText('story.market.empty.market'));
            expect(element.querySelector('.panel')).toBeNull();
            // The line names two counters, and a button goes to each.
            expect(emptyButtons().map(b => b.textContent!.trim())).toEqual([
                enText('story.market.empty.toImports'),
                enText('story.market.empty.toStall'),
            ]);
            for (const button of emptyButtons()) expect(button.hasAttribute('libgamebtn')).toBe(true);
            // Pelipper's art is decoration, drawn over the words, never inside them.
            const art = emptyState()!.querySelector('.empty-art')!;
            expect(art.getAttribute('aria-hidden')).toBe('true');
            expect(emptyState()!.firstElementChild).toBe(art);

            toggle(enText('story.market.filter.pokemon')).click();
            await settle();
            expect(emptyLine()).toBe(enText('story.market.empty.filtered'));
            // That line names the toolbar and the search, right above it.
            expect(emptyButtons()).toHaveLength(0);
        });

        it('draws no pager at all for an empty Market, or for one page', async () => {
            await openSignedIn([]);
            expect(rail()).toBeNull();
            expect(element.querySelector('.pager')).toBeNull();

            await openSignedIn([listing(), eevee]);
            expect(rail()).toBeNull();
        });

        describe('on a phone held sideways (844x390)', () => {
            /** Pelipper's portrait off a stand-in CDN, so leaving it out is a choice. */
            const PELIPPER_URL = 'portraits/0279/0000/Normal.png';
            const portraits = {
                getManifest: async (dexId: string) =>
                    dexId === '0279' ? { variants: { '0000': { traits: ['Normal'] } } } : null,
                preloadTraits: async () => undefined,
                buildImageUrl: () => PELIPPER_URL,
            };
            let media: FakeMediaMatcher;

            async function openSideways(items: Listing[], short = true): Promise<void> {
                media = new FakeMediaMatcher({ [UI_SHORT_SCREEN_QUERY]: short });
                fixture = await render(
                    marketStub({ signedIn: true, browse: vi.fn().mockResolvedValue(page(items)) }),
                    false,
                    withdrawalsStub(),
                    0,
                    [media.provider(), { provide: PortraitLoaderService, useValue: portraits }],
                );
                element = fixture.nativeElement as HTMLElement;
                await settle();
            }

            const frame = (): HTMLElement => element.querySelector<HTMLElement>('app-pmd-dialog-frame')!;
            const art = (): HTMLImageElement | null => emptyState()!.querySelector('.empty-art img');

            it('puts the line and both buttons in one row, with no portrait, and lets the body scroll', async () => {
                // Operator, 2026-11-22: the shelf is ~100px tall there, and the
                // stacked state, centered, rose over the search field while its
                // buttons were clipped off the bottom. The geometry is
                // ui-scale-probe.spec.ts's; this is the layout it switches to.
                await openSideways([]);
                expect(emptyState()!.classList.contains('compact')).toBe(true);
                expect(emptyState()!.getAttribute('data-layout')).toBe('inline');
                expect(art()).toBeNull();
                expect(emptyLine()).toBe(enText('story.market.empty.market'));
                expect(emptyButtons().map(b => b.textContent!.trim())).toEqual([
                    enText('story.market.empty.toImports'),
                    enText('story.market.empty.toStall'),
                ]);
                // No grid to window: the body scrolls, so a larger text size
                // still reaches both buttons.
                expect(frame().classList.contains('scroll-none')).toBe(false);
                expect(element.querySelector('.tab-panel')!.classList.contains('windowed')).toBe(false);

                // The filtered line is the same row, with nothing to press.
                toggle(enText('story.market.filter.pokemon')).click();
                await settle();
                expect(emptyState()!.getAttribute('data-layout')).toBe('inline');
                expect(emptyButtons()).toHaveLength(0);
            });

            it('keeps the stacked state with Pelipper anywhere taller, and the windowed shelf once there are listings', async () => {
                await openSideways([], false);
                expect(emptyState()!.classList.contains('compact')).toBe(false);
                expect(emptyState()!.getAttribute('data-layout')).toBe('stacked');
                expect(art()!.getAttribute('src')).toBe(PELIPPER_URL);
                expect(frame().classList.contains('scroll-none')).toBe(true);

                // Turned on its side while open: the row, and the body scroll.
                media.set(UI_SHORT_SCREEN_QUERY, true);
                await settle();
                expect(emptyState()!.getAttribute('data-layout')).toBe('inline');
                expect(art()).toBeNull();
                expect(frame().classList.contains('scroll-none')).toBe(false);

                // A page with listings is the windowed grid on any screen.
                await openSideways([listing()]);
                expect(emptyState()).toBeNull();
                expect(cells()).toHaveLength(1);
                expect(frame().classList.contains('scroll-none')).toBe(true);
            });
        });

        describe("Pelipper's portrait box", () => {
            // The state is centered, so a box that appeared when the portrait
            // landed moved the line and both "Go to" buttons under a finger
            // already on its way (dialog-phone-fill on the deploy runner,
            // run 46713486014).
            const PELIPPER_URL = 'portraits/0279/0000/Normal.png';
            const box = (): HTMLElement => emptyState()!.querySelector<HTMLElement>('.empty-art')!;
            const held = (): boolean => !box().classList.contains('no-art');

            async function openWith(manifest: () => Promise<unknown>): Promise<void> {
                const portraits = {
                    getManifest: (dexId: string) => (dexId === '0279' ? manifest() : Promise.resolve(null)),
                    preloadTraits: async () => undefined,
                    buildImageUrl: () => PELIPPER_URL,
                };
                fixture = await render(
                    marketStub({ signedIn: true, browse: vi.fn().mockResolvedValue(page([])) }),
                    false,
                    withdrawalsStub(),
                    0,
                    [{ provide: PortraitLoaderService, useValue: portraits }],
                );
                element = fixture.nativeElement as HTMLElement;
                await settle();
            }

            it('is held from the first paint while the portrait loads, and the portrait fills it', async () => {
                let land!: (manifest: unknown) => void;
                const pending = new Promise(resolve => { land = resolve; });
                await openWith(() => pending);
                expect(box().querySelector('img')).toBeNull();
                expect(held()).toBe(true);
                land({ variants: { '0000': { traits: ['Normal'] } } });
                await settle();
                expect(box().querySelector('img')!.getAttribute('src')).toBe(PELIPPER_URL);
                expect(held()).toBe(true);
            });

            it('goes once the lookup says there is no portrait', async () => {
                await openWith(async () => null);
                expect(box().querySelector('img')).toBeNull();
                expect(held()).toBe(false);
            });
        });

        it('goes to Kecleon Imports or Your stall from the empty Market, focus in the new counter', async () => {
            await openSignedIn([]);
            emptyButtons()[1].click();
            await settle();
            expect(tab(element, 'stall').getAttribute('aria-selected')).toBe('true');
            expect(element.querySelector('app-trade-post-stall-counter')).not.toBeNull();
            expect(element.querySelector('app-trade-post-market-counter')).toBeNull();
            const panel = element.querySelector('[role="tabpanel"]')!;
            expect(panel.contains(document.activeElement) || document.activeElement === tab(element, 'stall')).toBe(true);

            tab(element, 'market').click();
            await settle();
            emptyButtons()[0].click();
            await settle();
            expect(tab(element, 'imports').getAttribute('aria-selected')).toBe('true');
            expect(element.querySelector('app-trade-post-imports-counter')).not.toBeNull();
        });
    });

    describe('the detail pane', () => {
        it('shows the cursor’s seller, price, listed and expiry dates, and what it does', async () => {
            await openSignedIn([listing()]);
            expect(panelTitle()).toBe('Reviver Seed ×2');
            expect(panelSub()).toBe(
                say('story.market.detail.sub', {
                    price: 300,
                    seller: 'Team Brine',
                    listed: new Date('2026-09-10T12:00:00.000Z').toLocaleDateString(),
                    expires: new Date('2026-09-20T12:00:00.000Z').toLocaleDateString(),
                }),
            );
            expect(element.querySelector('.panel-desc')!.textContent!.trim()).toBe(describeItem('reviver_seed'));
            const buy = buyButton()!;
            expect(buy.textContent!.trim()).toBe(say('story.market.buy.button', { price: 300 }));
            expect(buy.getAttribute('aria-label')).toBe(
                say('story.market.buy.action', { good: 'Reviver Seed ×2', price: 300 }),
            );
            // Label in name (WCAG 2.5.3): the accessible name starts with the words on it.
            expect(buy.getAttribute('aria-label')!.startsWith(buy.textContent!.trim())).toBe(true);
        });

        it('names an anonymous seller "A quiet trader"', async () => {
            await openSignedIn([eevee]);
            expect(panelSub()).toContain(enText('story.market.seller.anonymous'));
            expect(element.querySelector('.panel-desc')!.textContent!.trim()).toBe(
                enText('story.market.detail.pokemon'),
            );
        });

        it('says a Pokémon caught in Cobblemon came from there, on its tile\'s name and in the pane (owner 2026-12-06)', async () => {
            const caught = listing({ ...eevee, id: 6, pokemon: { species: 'eevee', origin: 'minecraft', mirror: { level: 12 } } as unknown as Listing['pokemon'] });
            await openSignedIn([caught, eevee]);
            const [marked, plain] = cells();
            const origin = enText('story.register.mark.minecraft');
            expect(origin).toBe('Caught in Cobblemon');
            expect(marked.getAttribute('aria-label')).toBe(
                say('story.market.cell.origin', {
                    label: say('story.market.cell.label', {
                        good: say('story.market.good.pokemon', { name: 'eevee', level: 12 }),
                        price: 900,
                        seller: enText('story.market.seller.anonymous'),
                    }),
                    origin,
                }),
            );
            expect(plain.getAttribute('aria-label')).not.toContain(origin);
            expect(panelSub()).toContain(say('story.market.detail.origin', { origin }));
            plain.focus();
            await settle();
            expect(panelSub()).not.toContain(origin);
        });

        it('gives a guest the pane with no Buy', async () => {
            await open({ browse: vi.fn().mockResolvedValue(page([listing()])) });
            expect(panelTitle()).toBe('Reviver Seed ×2');
            expect(buyButton()).toBeNull();
        });
    });

    describe('keyboard', () => {
        const items = [listing({ id: 1 }), listing({ id: 2, itemId: 'oran_berry', qty: 3, total: 60 })];

        it('moves the grid cursor with the arrows, and the pane follows it', async () => {
            await openSignedIn(items);
            cells()[0].focus();
            await settle();
            cells()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
            await settle();
            expect(document.activeElement).toBe(cells()[1]);
            expect(panelTitle()).toBe('Oran Berry ×3');
        });

        it('opens the pane on Enter with focus on Buy, and Escape goes back to the cell', async () => {
            await openSignedIn(items);
            cells()[1].focus();
            await settle();
            pressActivationKey(cells()[1], 'Enter');
            await settle();
            expect(panelTitle()).toBe('Oran Berry ×3');
            expect(document.activeElement).toBe(buyButton());

            buyButton()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            await settle();
            expect(document.activeElement).toBe(cells()[1]);
            expect(panelTitle()).toBe('Oran Berry ×3');
        });

        for (const key of ['Enter', ' '] as const) {
            it(`buys on ${key === ' ' ? 'Space' : 'Enter'} from the pane`, async () => {
                const buy = vi.fn().mockResolvedValue({ ...items[1], status: 'sold' });
                await openSignedIn(items, 1000, { buy }, true);
                await settle();
                cells()[1].click();
                await settle();
                expect(document.activeElement).toBe(buyButton());
                pressActivationKey(buyButton()!, key);
                await settle();
                expect(buy).toHaveBeenCalledWith(2);
                expect(notice()).toBe(say('story.market.buy.ok', { good: 'Oran Berry ×3' }));
            });
        }
    });

    describe('buying', () => {
        /** The Post refuses, and the page it sends back shows why. */
        async function refused(after: Listing[]): Promise<void> {
            const browse = vi.fn().mockResolvedValue(page([listing(), listing({ id: 3, itemId: 'oran_berry' })]));
            const buy = vi.fn(async () => {
                browse.mockResolvedValue(page(after));
                return null;
            });
            await openSignedIn([], 1000, { browse, buy }, true);
            await settle();
            cells()[0].click();
            await settle();
            expect(document.activeElement).toBe(buyButton());
            buyButton()!.click();
            await settle();
            expect(buy).toHaveBeenCalledTimes(1);
        }

        it('puts focus on the tile when somebody else bought the listing first, whose Buy is disabled', async () => {
            await refused([listing({ status: 'sold' }), listing({ id: 3, itemId: 'oran_berry' })]);
            expect(buyButton()!.disabled).toBe(true);
            expect(document.activeElement).toBe(cells()[0]);
        });

        it('puts focus on the tile when the listing went and the pane shows the next one', async () => {
            await refused([listing({ id: 3, itemId: 'oran_berry' })]);
            expect(document.activeElement).toBe(cells()[0]);
        });

        it('keeps focus on Buy when the same listing can still be bought', async () => {
            await refused([listing()]);
            expect(document.activeElement).toBe(buyButton());
        });

        it('restates the trade in the step header while the player reviews it', async () => {
            await openSignedIn([listing()], 1000);
            await settle();
            let answer!: (yes: boolean) => void;
            const confirm = vi
                .spyOn(TestBed.inject(DialogService), 'confirm')
                .mockImplementation(() => new Promise<boolean>(done => (answer = done)));
            buyButton()!.click();
            await settle();
            expect(confirm).toHaveBeenCalledTimes(1);
            const store = fixture.debugElement.injector.get(TradePostStore);
            expect(store.summary()).toEqual({
                give: [{ kind: 'count', label: say('story.market.summary.give', { total: 300 }) }],
                get: [{ kind: 'item', itemId: 'reviver_seed', qty: 2 }],
                with: 'Team Brine',
                status: { text: enText('story.market.summary.review'), tone: 'waiting' },
            });
            const header = element.querySelector('.tab-panel app-pmd-trade-summary')!;
            expect(header.querySelector('[data-field="with"]')!.textContent).toContain('Team Brine');
            expect(header.querySelector('[data-field="status"]')!.textContent).toContain(
                enText('story.market.summary.review'),
            );
            // Not now: nothing is under review any more.
            answer(false);
            await settle();
            expect(store.summary()).toBeNull();
        });

        it('confirms in one sentence naming the good, price, seller and the wallet after', async () => {
            await openSignedIn([listing()], 1000);
            await settle();
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockResolvedValue(false);
            buyButton()!.click();
            await settle();
            const options = confirm.mock.calls[0][0];
            expect(options.defaultTo).toBe('cancel');
            expect(options.body).toBe(
                say('story.market.buy.confirm.body', {
                    good: 'Reviver Seed ×2',
                    seller: 'Team Brine',
                    total: 300,
                    after: 700,
                }),
            );
            for (const words of ['Reviver Seed ×2', 'Team Brine', '300', '700', 'Vault']) {
                expect(options.body).toContain(words);
            }
        });

        it('says so in the confirmation when the wallet cannot cover it', async () => {
            await openSignedIn([listing()], 100);
            await settle();
            expect(panelSub()).toContain(say('story.market.detail.short', { wallet: 100 }));
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockResolvedValue(false);
            buyButton()!.click();
            await settle();
            expect(confirm.mock.calls[0][0].body).toBe(
                say('story.market.buy.confirm.bodyShort', {
                    good: 'Reviver Seed ×2',
                    seller: 'Team Brine',
                    total: 300,
                    wallet: 100,
                }),
            );
        });
    });

    describe('filters, sort and pages', () => {
        it('puts kind and sort in one toolbar of pressed toggles, Expiring soon included', async () => {
            const browse = vi.fn().mockResolvedValue(page([listing()]));
            await openSignedIn([], 1000, { browse });
            const toolbar = element.querySelector('[role="toolbar"]')!;
            expect(toolbar.getAttribute('aria-label')).toBe(enText('story.market.toolbar.label'));
            const buttons = [...toolbar.querySelectorAll<HTMLButtonElement>('button')];
            expect(buttons.map(b => b.textContent!.trim())).toEqual(
                [
                    'story.market.filter.all', 'story.market.filter.item', 'story.market.filter.pokemon',
                    'story.market.sort.newest', 'story.market.sort.priceAsc', 'story.market.sort.priceDesc',
                    'story.market.sort.expiring',
                ].map(enText),
            );
            for (const button of buttons) expect(button.hasAttribute('libgamebtn')).toBe(true);
            expect(toggle(enText('story.market.filter.all')).getAttribute('aria-pressed')).toBe('true');
            expect(toggle(enText('story.market.sort.newest')).getAttribute('aria-pressed')).toBe('true');

            toggle(enText('story.market.sort.expiring')).click();
            await settle();
            expect(browse.mock.calls.at(-1)![0]).toMatchObject({ sort: 'expiring' });
            expect(toggle(enText('story.market.sort.expiring')).getAttribute('aria-pressed')).toBe('true');
            expect(toggle(enText('story.market.sort.newest')).getAttribute('aria-pressed')).toBe('false');
        });

        it('announces a new order in the Post’s live region', async () => {
            await openSignedIn([listing()]);
            toggle(enText('story.market.sort.priceDesc')).click();
            await settle();
            expect(notice()).toBe(
                say('story.market.sort.announce', { order: enText('story.market.sort.priceDesc') }),
            );
            expect(element.querySelector('.footer .notice')!.closest('[aria-live="polite"]')).not.toBeNull();
        });

        it('resets the page trail when a filter changes', async () => {
            const browse = vi.fn().mockResolvedValue(page([listing()], 'next-page'));
            await openSignedIn([], 1000, { browse });
            railNext().click();
            await settle();
            expect(browse.mock.calls.at(-1)![0]).toMatchObject({ cursor: 'next-page' });
            expect(railCounter()).toBe(say('list_nav.page_open', { page: 2 }));

            toggle(enText('story.market.filter.item')).click();
            await settle();
            expect(browse.mock.calls.at(-1)![0]).toMatchObject({ kind: 'item', cursor: undefined });
            expect(railCounter()).toBe(say('list_nav.page_open', { page: 1 }));
        });

        it('is ONE pager: the rail turns the Post’s pages, open-ended until the last', async () => {
            const browse = vi
                .fn()
                .mockResolvedValueOnce(page([listing()], 'p2'))
                .mockResolvedValueOnce(page([listing({ id: 5 })], null))
                .mockResolvedValue(page([listing()], 'p2'));
            await openSignedIn([], 1000, { browse });
            // Every page control on screen is the one rail's.
            expect(element.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);
            expect(element.querySelector('.pager, .page-label')).toBeNull();
            // The Post has another page and no count: "Page 1", never "1 / 2".
            expect(railCounter()).toBe(say('list_nav.page_open', { page: 1 }));
            expect(railPrev().disabled).toBe(true);
            expect(railNext().disabled).toBe(false);
            const grid = element.querySelector('.grid[role="grid"]')!;
            const description = element.querySelector(`#${grid.getAttribute('aria-describedby')}`)!;
            // Said with the page keys' hint after it, where a pad or keyboard has them.
            expect(description.textContent!.trim().startsWith(say('list_nav.description_open', { page: 1 }))).toBe(true);
            expect(description.textContent).not.toContain(' of ');

            railNext().click();
            await settle();
            expect(browse.mock.calls[1][0]).toMatchObject({ cursor: 'p2' });
            // At the Post's end the rail can count.
            expect(railCounter()).toBe(say('list_nav.page', { page: 2, pages: 2 }));
            expect(railNext().disabled).toBe(true);
            expect(railPrev().disabled).toBe(false);

            railPrev().click();
            await settle();
            expect(browse.mock.calls[2][0]).toMatchObject({ cursor: undefined });
            expect(railCounter()).toBe(say('list_nav.page_open', { page: 1 }));
        });

        it('searches with a visible label and hint, on Everything too', async () => {
            const browse = vi.fn().mockResolvedValue(page([]));
            await openSignedIn([], 1000, { browse });
            const input = element.querySelector<HTMLInputElement>('input[type="search"]')!;
            expect(input.labels![0].textContent).toContain(enText('story.market.search.label'));
            const hint = element.querySelector(`#${input.getAttribute('aria-describedby')}`)!;
            expect(hint.textContent!.trim()).toBe(enText('story.market.search.hint'));
            // Helper text in the field's own column, right under the box, so
            // it never wraps under the label on a phone.
            expect(hint.parentElement).toBe(input.parentElement);
            expect(input.nextElementSibling).toBe(hint);
            expect(input.labels![0].contains(hint)).toBe(false);

            const search = async (text: string) => {
                input.value = text;
                input.dispatchEvent(new Event('input'));
                input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
                await settle();
                return browse.mock.calls.at(-1)![0] as Record<string, unknown>;
            };
            // Everything: a whole item name is an item filter, anything else a species.
            expect(await search('Reviver Seed')).toMatchObject({ itemId: 'reviver_seed', kind: undefined });
            expect(await search('eevee')).toMatchObject({ species: 'eevee', kind: undefined });
            toggle(enText('story.market.filter.item')).click();
            await settle();
            expect(await search('Oran Berry')).toMatchObject({ itemId: 'oran_berry', kind: 'item' });
        });

        it('in Spanish, names the tile and searches by the Spanish or the English name, sending the id', async () => {
            const browse = vi.fn().mockResolvedValue(page([listing({ itemId: 'oran_berry' })]));
            fixture = await render(marketStub({ signedIn: true, browse }), false, withdrawalsStub(), 0, [
                { provide: TranslationService, useValue: { instant: esInstant } },
            ]);
            element = fixture.nativeElement as HTMLElement;
            await settle();
            expect(element.querySelector('.grid [role="gridcell"]')!.textContent).toContain('Baya Aranja');

            const input = element.querySelector<HTMLInputElement>('input[type="search"]')!;
            const search = async (text: string) => {
                input.value = text;
                input.dispatchEvent(new Event('input'));
                input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
                await settle();
                return browse.mock.calls.at(-1)![0] as Record<string, unknown>;
            };
            for (const text of ['Baya Aranja', 'baya aranja', 'Oran Berry']) {
                const query = await search(text);
                expect(query['itemId']).toBe('oran_berry');
                expect(query['species']).toBeUndefined();
            }
            const species = await search('eevee');
            expect(species['species']).toBe('eevee');
            expect(species['itemId']).toBeUndefined();
        });

        it('turns the Post’s page from the rail, and fetches only the market', async () => {
            const browse = vi.fn().mockResolvedValue(page([], 'next-page'));
            const vault = vi.fn();
            const imports = vi.fn();
            const parcels = vi.fn();
            const myListings = vi.fn();
            await open({ browse, vault, imports, parcels, myListings });
            tab(element, 'market').click();
            await flush(fixture);
            expect(browse).toHaveBeenCalledTimes(1);
            railNext().click();
            await flush(fixture);
            expect(browse).toHaveBeenCalledTimes(2);
            expect(browse.mock.calls[1][0]).toMatchObject({ cursor: 'next-page' });
            for (const read of [vault, imports, parcels, myListings]) expect(read).not.toHaveBeenCalled();
            // An emptied page stands in for the grid as a page owner, so
            // LT/RT and PgUp/PgDn still back out of it.
            expect(emptyState()!.hasAttribute('data-pmd-page-owner')).toBe(true);
        });
    });
});
