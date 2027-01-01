import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import { MARKET_CONFIG, importBidFor, tradeRuleFor } from '@singularity/pmd-contracts';
import type { ImportStockRow, VaultResponse } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../../core/services/dialog/dialog.service';
import { BALANCE, MARKET } from '../../../../../../shared/config/balance.config';
import { describeItem } from '../../../../../../shared/config/item-registry';
import { enText } from '../../../../../../../testing/en-pack';
import {
    emptyVault,
    flush,
    marketStub,
    render,
    tab,
    transStub,
    vaultItem,
} from '../../../../../../../testing/trade-post-harness';
import type { TradePostDialogComponent } from '../trade-post-dialog.component';
import { TradePostStore } from '../trade-post-store';

const say = (key: string, params?: Record<string, string | number>): string => transStub.instant(key, params);

const SEED = 'reviver_seed';
const ORAN = 'oran_berry';
/** The day's units of one item (doc 100 §4.7): the most a Buy can ask for. */
const UNITS = MARKET_CONFIG.importUnitsPerItemPerDay;
const EEVEE = { id: '00000000-0000-4000-8000-000000000001', species: 'eevee', mirror: { level: 12 } };

const row = (itemId: string, price: number, buyback: number, qtyLeft: number): ImportStockRow => ({
    itemId,
    price,
    buyback,
    qtyLeft,
});

function stockOf(rows: ImportStockRow[], source: 'server' | 'local' = 'server') {
    return async () => ({ data: { dayKey: '2026-09-17', serverTime: '', rows }, source });
}

function vaultOf(over: Partial<VaultResponse> = {}) {
    return async () => ({ data: { ...emptyVault, ...over }, source: 'server' as const });
}

/** What a buy or a sell answers: the vault after the trade. */
const after = (over: Partial<VaultResponse> = {}): VaultResponse => ({ ...emptyVault, ...over });

/**
 * Kecleon Imports (doc 24 §7) on the shop's shelf: Buy from the brothers or
 * Sell to the brothers, one shelf at a time; a pane with both prices side by
 * side, How many, the total and one button; a confirmation that restates the
 * total either way.
 */
describe('Trade Post: the Imports counter', () => {
    let fixture: ComponentFixture<TradePostDialogComponent>;
    let element: HTMLElement;

    afterEach(() => vi.restoreAllMocks());

    async function open(
        rows: ImportStockRow[],
        vault: Partial<VaultResponse> = {},
        overrides: Partial<Record<string, unknown>> = {},
        confirm = true,
    ) {
        fixture = await render(
            marketStub({ signedIn: true, imports: stockOf(rows), vault: vaultOf(vault), ...overrides }),
            confirm,
        );
        element = fixture.nativeElement as HTMLElement;
        tab(element, 'imports').click();
        await settle();
    }

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        await flush(fixture);
    }

    async function pressCell(index: number): Promise<void> {
        cells()[index].focus();
        await settle();
        pressActivationKey(cells()[index], 'Enter');
        await settle();
    }

    async function press(target: HTMLElement, key: string): Promise<void> {
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await settle();
    }

    async function toSell(): Promise<void> {
        toggle('sell').click();
        await settle();
    }

    const store = () => fixture.debugElement.injector.get(TradePostStore);
    const toggles = () => [...element.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')];
    const toggle = (mode: 'buy' | 'sell') =>
        toggles().find(button => button.textContent!.trim() === enText(`story.market.imports.mode.${mode}`))!;
    const cells = (): HTMLButtonElement[] => [
        ...element.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button'),
    ];
    const panelTitle = () => element.querySelector('.panel .panel-title')!.textContent!.trim();
    const panelSub = () => element.querySelector('.panel .panel-sub')!.textContent!.trim();
    const panelDesc = () => element.querySelector('.panel .panel-desc')!.textContent!.trim();
    const prices = () =>
        [...element.querySelectorAll('.trade .prices .price')].map(price => [
            price.querySelector('dt')!.textContent!.trim(),
            price.querySelector('dd')!.textContent!.trim(),
        ]);
    const qtyField = () => element.querySelector<HTMLElement>('.trade app-pmd-qty.qty [role="spinbutton"]');
    const total = () => element.querySelector('.trade .total')?.textContent?.trim() ?? null;
    const button = () => element.querySelector<HTMLButtonElement>('.trade button.trade-button');
    const dayLimit = () => element.querySelector('.trade .day-limit');
    const describedBy = (target: HTMLElement) =>
        target.getAttribute('aria-describedby')!.split(' ').map(id => element.querySelector(`#${id}`)!.textContent!.trim());
    const notice = () => element.querySelector('.footer .notice')!.textContent!.trim();
    const valueOf = (field: HTMLElement | null) => Number(field!.getAttribute('aria-valuenow'));
    const maxOf = (field: HTMLElement | null) => Number(field!.getAttribute('aria-valuemax'));

    describe('the counter', () => {
        it('carries the brothers’ standing line, and their second line on an empty stall', async () => {
            await open([]);
            expect(element.querySelector('.tab-panel .note')!.textContent!.trim()).toBe(
                enText('story.square.post.kecleon.1'),
            );
            expect(element.querySelector('.cell.empty')!.textContent!.trim()).toBe(
                enText('story.square.post.kecleon.2'),
            );
            expect(element.querySelector('.panel')).toBeNull();
            expect(store().summary()).toBeNull();
        });

        it('is one item shelf with its rail and no frame scroll', async () => {
            await open([row(SEED, 400, 150, 2)]);
            expect(element.querySelector('app-pmd-item-shelf .grid[role="grid"]')).not.toBeNull();
            expect(element.querySelectorAll('app-pmd-item-shelf')).toHaveLength(1);
            expect(element.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);
            expect(element.querySelector('app-pmd-dialog-frame')!.classList.contains('scroll-none')).toBe(true);
            // The old row's run-on line is gone.
            expect(element.textContent).not.toContain('They ask 400P');
        });

        it('chooses the shelf with two aria-pressed toggles, one tab stop', async () => {
            await open([row(SEED, 400, 150, 2)], { items: [vaultItem(1, ORAN, 4)] });
            const bar = element.querySelector('[role="toolbar"]')!;
            expect(bar.getAttribute('aria-label')).toBe(enText('story.market.imports.toolbar.label'));
            expect(toggles().map(b => b.textContent!.trim())).toEqual([
                enText('story.market.imports.mode.buy'),
                enText('story.market.imports.mode.sell'),
            ]);
            for (const b of toggles()) expect(b.hasAttribute('libgamebtn')).toBe(true);
            expect(toggles().map(b => b.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
            expect(toggles().filter(b => b.tabIndex === 0)).toHaveLength(1);
            expect(element.querySelector('.grid')!.getAttribute('aria-label')).toBe(
                enText('story.market.imports.grid.buy'),
            );

            await toSell();
            expect(toggles().map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
            expect(element.querySelector('.grid')!.getAttribute('aria-label')).toBe(
                enText('story.market.imports.grid.sell'),
            );
            expect(cells().map(c => c.querySelector('.name')!.textContent!.trim())).toEqual(['Oran Berry']);
        });

        it('lets a guest browse the stock, with no toggles and no trade', async () => {
            fixture = await render(marketStub({ imports: stockOf([row(SEED, 400, 150, 2)]) }));
            element = fixture.nativeElement as HTMLElement;
            tab(element, 'imports').click();
            await settle();
            expect(cells()).toHaveLength(1);
            expect(element.querySelector('[role="toolbar"]')).toBeNull();
            expect(prices()).toHaveLength(2);
            expect(button()).toBeNull();
            expect(qtyField()).toBeNull();
            expect(store().summary()).toBeNull();
        });
    });

    describe('the Buy shelf', () => {
        it('draws a tile per stock row: price in gold, how many left as the badge', async () => {
            await open([row(SEED, 400, 150, 2)]);
            const [seed] = cells();
            expect(seed.querySelector('app-item-icon')).not.toBeNull();
            expect(seed.querySelector('.name')!.textContent!.trim()).toBe('Reviver Seed');
            expect(seed.querySelector('.qty')!.textContent!.trim()).toBe('×2');
            const detail = seed.querySelector('.detail')!;
            expect(detail.textContent!.trim()).toBe(say('story.market.imports.tile.ask', { price: 400 }));
            expect(detail.classList.contains('price')).toBe(true);
            expect(seed.classList.contains('blocked')).toBe(false);
            expect(seed.getAttribute('aria-label')).toBe(
                say('story.market.imports.cell.buy', { good: 'Reviver Seed', price: 400, count: 2 }),
            );
        });

        it('draws a sold-out row as a blocked tile, with the words and a marker', async () => {
            await open([row(ORAN, 40, 10, 0)]);
            const [oran] = cells();
            expect(oran.classList.contains('blocked')).toBe(true);
            expect(oran.querySelector('.mark')!.textContent!.trim()).toBe('✕');
            expect(oran.querySelector('.qty')).toBeNull();
            const detail = oran.querySelector('.detail')!;
            expect(detail.textContent!.trim()).toBe(enText('story.market.imports.soldout'));
            expect(detail.classList.contains('price')).toBe(false);
            expect(oran.getAttribute('aria-label')).toBe(
                say('story.market.imports.cell.soldout', { good: 'Oran Berry', price: 40 }),
            );
        });

        it('puts both prices side by side in the pane, with the stock and what the item does', async () => {
            await open([row(SEED, 400, 150, 2)], { wallet: 1000 });
            expect(panelTitle()).toBe('Reviver Seed');
            expect(panelDesc()).toBe(describeItem(SEED));
            expect(panelSub()).toBe(say('story.market.imports.detail.stock', { count: 2 }));
            expect(prices()).toEqual([
                [enText('story.market.imports.prices.ask'), say('story.market.imports.prices.each', { price: 400 })],
                [enText('story.market.imports.prices.bid'), say('story.market.imports.prices.each', { price: 150 })],
            ]);
            // The price this trade pays is the one in gold.
            const [ask, bid] = [...element.querySelectorAll('.trade .prices .price')];
            expect(ask.classList.contains('this-way')).toBe(true);
            expect(bid.classList.contains('this-way')).toBe(false);
        });
    });

    describe('the Sell shelf', () => {
        it('offers vault items only, each with what the brothers pay', async () => {
            const notStocked = 'pecha_berry';
            await open([row(SEED, 400, 150, 2)], {
                items: [vaultItem(1, SEED, 3), vaultItem(2, notStocked, 5)],
                pokemon: [EEVEE] as unknown as VaultResponse['pokemon'],
            });
            await toSell();
            // ImportTradeSchema is items only: the Pokémon is not a tile.
            expect(cells()).toHaveLength(2);
            const [seed, pecha] = cells();
            expect(seed.querySelector('.qty')!.textContent!.trim()).toBe('×3');
            // On today's stall: the row's own buyback.
            expect(seed.querySelector('.detail')!.textContent!.trim()).toBe(
                say('story.market.imports.tile.bid', { price: 150 }),
            );
            expect(seed.getAttribute('aria-label')).toBe(
                say('story.market.imports.cell.sell', { good: 'Reviver Seed', count: 3, price: 150 }),
            );
            // Not on today's stall: the contract's bid, the Post's own arithmetic.
            const bid = importBidFor(tradeRuleFor(notStocked)!);
            expect(pecha.querySelector('.detail')!.textContent!.trim()).toBe(
                say('story.market.imports.tile.bid', { price: bid }),
            );
        });

        it('says why the shelf is empty when the vault holds no items', async () => {
            await open([row(SEED, 400, 150, 2)], { pokemon: [EEVEE] as unknown as VaultResponse['pokemon'] });
            await toSell();
            expect(element.querySelector('.cell.empty')!.textContent!.trim()).toBe(
                enText('story.market.imports.sell.empty'),
            );
        });

        it('marks the buyback as this trade’s price, and says how many the vault holds', async () => {
            await open([row(SEED, 400, 150, 2)], { items: [vaultItem(1, SEED, 3)] });
            await toSell();
            expect(panelSub()).toBe(say('story.market.imports.detail.held', { count: 3 }));
            const [ask, bid] = [...element.querySelectorAll('.trade .prices .price')];
            expect(ask.classList.contains('this-way')).toBe(false);
            expect(bid.classList.contains('this-way')).toBe(true);
            expect(total()).toBe(say('story.market.imports.total.sell', { total: 150 }));
        });
    });

    describe('How many', () => {
        it('walks tile → Enter → How many → Enter → Buy → confirm by keyboard alone', async () => {
            const buyImport = vi.fn().mockResolvedValue(after({ items: [vaultItem(9, ORAN, 3)] }));
            await open([row(SEED, 400, 150, 2), row(ORAN, 40, 10, 5)], { wallet: 1000 }, { buyImport });
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm');

            await pressCell(1);
            const qty = qtyField()!;
            expect(document.activeElement).toBe(qty);
            expect(qty.getAttribute('aria-label')).toBe(enText('story.market.list.qty.label'));
            expect(qty.hasAttribute('data-pmd-arrow-owner')).toBe(true);
            expect(valueOf(qty)).toBe(1);
            expect(maxOf(qty)).toBe(UNITS);
            expect(qty.getAttribute('aria-valuetext')).toBe(say('story.storage.qty.valuetext', { count: 1, max: UNITS }));
            await press(qty, 'ArrowDown');
            expect(valueOf(qtyField())).toBe(1);
            await press(qtyField()!, 'ArrowUp');
            await press(qtyField()!, 'ArrowUp');
            expect(valueOf(qtyField())).toBe(3);
            await press(qtyField()!, 'Home');
            expect(valueOf(qtyField())).toBe(1);
            await press(qtyField()!, 'End');
            expect(valueOf(qtyField())).toBe(3);
            // The total and the button follow the number.
            expect(total()).toBe(say('story.market.imports.total.buy', { total: 120 }));
            expect(button()!.textContent!.trim()).toBe(say('story.market.imports.buy.button', { count: 3, total: 120 }));
            expect(button()!.getAttribute('aria-label')).toBe(
                say('story.market.imports.buy.aria', { good: 'Oran Berry ×3', total: 120 }),
            );
            expect(describedBy(button()!)).toEqual([total(), say('story.market.imports.day-limit', { max: UNITS })]);

            // Enter: on to Buy; a second, deliberate press buys.
            await press(qtyField()!, 'Enter');
            expect(document.activeElement).toBe(button());
            pressActivationKey(button()!, 'Enter');
            await settle();

            expect(confirm).toHaveBeenCalledTimes(1);
            expect(buyImport).toHaveBeenCalledWith(ORAN, 3);
            expect(notice()).toBe(say('story.market.imports.buy.ok', { good: 'Oran Berry ×3' }));
            expect(document.activeElement).toBe(cells()[1]);
        });

        it('bounds a buy by the stock left today', async () => {
            await open([row(SEED, 400, 150, 2)], { wallet: 100_000 });
            await pressCell(0);
            await press(qtyField()!, 'End');
            expect(valueOf(qtyField())).toBe(2);
            expect(maxOf(qtyField())).toBe(2);
        });

        it('bounds a buy by the day’s units of one item, and says that limit before the press', async () => {
            await open([row(ORAN, 40, 10, 9)], { wallet: 1000 });
            expect(dayLimit()!.textContent!.trim()).toBe(say('story.market.imports.day-limit', { max: UNITS }));
            await pressCell(0);
            await press(qtyField()!, 'End');
            expect(valueOf(qtyField())).toBe(UNITS);
            expect(maxOf(qtyField())).toBe(UNITS);
            // The day's limit is said once, never as a cap on one trade.
            expect(panelSub()).toBe(say('story.market.imports.detail.stock', { count: 9 }));
        });

        it('says the day’s limit only where there is something to buy', async () => {
            await open([row(SEED, 400, 150, 0), row(ORAN, 40, 10, 5)], { wallet: 1000, items: [vaultItem(1, ORAN, 4)] });
            expect(dayLimit()).toBeNull();
            await pressCell(1);
            expect(dayLimit()).not.toBeNull();
            await toSell();
            await pressCell(0);
            expect(dayLimit()).toBeNull();
            expect(describedBy(button()!)).toEqual([total()]);
        });

        it('says the day’s limit in words when the Post refuses a buy past it (unit-cap)', async () => {
            const buyImport = vi.fn().mockResolvedValue(null);
            await open([row(ORAN, 40, 10, 5)], { wallet: 1000 }, {
                buyImport,
                refusal: () => ({ status: 409, code: 'unit-cap', raw: 'unit-cap' }),
            });
            button()!.click();
            await settle();
            expect(buyImport).toHaveBeenCalledWith(ORAN, 1);
            expect(notice()).toBe(enText('story.market.refusal.unit-cap'));
            expect(notice()).not.toBe(enText('story.market.refusal.cap-reached'));
            expect(store().summary()!.status.tone).toBe('refused');
        });

        it('bounds a buy by what the Post wallet covers, and says so', async () => {
            await open([row(ORAN, 40, 10, 9)], { wallet: 90 });
            await pressCell(0);
            expect(maxOf(qtyField())).toBe(2);
            await press(qtyField()!, 'End');
            expect(valueOf(qtyField())).toBe(2);
            expect(panelSub()).toContain(say('story.market.imports.detail.affords', { count: 2 }));
        });

        it('leaves the wallet out of a buy’s bound while the Post has not said what the wallet holds', async () => {
            await open([row(ORAN, 40, 10, 9)], {}, { vault: async () => ({ data: emptyVault, source: 'local' as const }) });
            expect(store().postWallet()).toBeNull();
            await pressCell(0);
            expect(maxOf(qtyField())).toBe(UNITS);
        });

        it('offers no Buy when the wallet cannot cover one, and says why', async () => {
            const buyImport = vi.fn();
            await open([row(SEED, 400, 150, 2)], { wallet: 120 }, { buyImport });
            await pressCell(0);
            expect(qtyField()).toBeNull();
            expect(button()).toBeNull();
            expect(panelSub()).toContain(say('story.market.imports.short', { wallet: 120, price: 400 }));
            // Focus stays on the tile: nothing in the pane to take it.
            expect(document.activeElement).toBe(cells()[0]);
            expect(buyImport).not.toHaveBeenCalled();
            expect(store().summary()).toBeNull();
        });

        it('bounds a sell by the wire’s cap', async () => {
            const big = MARKET_CONFIG.maxListingQty + 20;
            const sellImport = vi.fn().mockResolvedValue(null);
            await open([row(ORAN, 1, 1, big)], { wallet: 100_000, items: [vaultItem(1, ORAN, big)] }, { sellImport });
            await toSell();
            await pressCell(0);
            expect(maxOf(qtyField())).toBe(MARKET_CONFIG.maxListingQty);
            expect(panelSub()).toContain(say('story.market.imports.detail.cap', { max: MARKET_CONFIG.maxListingQty }));
            await press(qtyField()!, 'End');
            button()!.click();
            await settle();
            expect(sellImport).toHaveBeenCalledWith(ORAN, MARKET_CONFIG.maxListingQty);
        });

        it('bounds a sell by the stack, never by the wallet', async () => {
            const sellImport = vi.fn().mockResolvedValue(after());
            await open([row(SEED, 400, 150, 2)], { wallet: 0, items: [vaultItem(1, SEED, 4)] }, { sellImport });
            await toSell();
            await pressCell(0);
            expect(document.activeElement).toBe(qtyField());
            expect(maxOf(qtyField())).toBe(4);
            await press(qtyField()!, 'End');
            expect(total()).toBe(say('story.market.imports.total.sell', { total: 600 }));
            await press(qtyField()!, 'Enter');
            expect(document.activeElement).toBe(button());
            pressActivationKey(button()!, 'Enter');
            await settle();
            expect(sellImport).toHaveBeenCalledWith(SEED, 4);
            expect(notice()).toBe(say('story.market.imports.sell.ok', { good: 'Reviver Seed ×4', total: 600 }));
            expect(document.activeElement).toBe(cells()[0] ?? element.querySelector('.cell.empty'));
        });

        it('steps by its big step on PageUp and PageDown', async () => {
            await open([row(ORAN, 1, 1, 40)], { wallet: 1000, items: [vaultItem(1, ORAN, 40)] });
            await toSell();
            await pressCell(0);
            await press(qtyField()!, 'PageUp');
            expect(valueOf(qtyField())).toBe(1 + BALANCE.storageQtyBigStep);
            await press(qtyField()!, 'PageDown');
            expect(valueOf(qtyField())).toBe(1);
        });

        it('gives a stack or a stock of one a single button and no stepper', async () => {
            await open([row(SEED, 400, 150, 1)], { wallet: 1000 });
            await pressCell(0);
            expect(qtyField()).toBeNull();
            expect(document.activeElement).toBe(button());
            expect(button()!.textContent!.trim()).toBe(say('story.market.imports.buy.button', { count: 1, total: 400 }));
        });

        it('goes back to the tile on Escape from the pane', async () => {
            await open([row(ORAN, 40, 10, 5)], { wallet: 1000 });
            await pressCell(0);
            await press(qtyField()!, 'Escape');
            expect(document.activeElement).toBe(cells()[0]);
        });
    });

    describe('the confirmation', () => {
        it('restates a buy: the count, the price each, the total and what the wallet keeps', async () => {
            const buyImport = vi.fn();
            await open([row(ORAN, 40, 10, 5)], { wallet: 1000 }, { buyImport }, false);
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm');
            await pressCell(0);
            await press(qtyField()!, 'ArrowUp');
            button()!.click();
            await settle();
            const options = confirm.mock.calls[0][0];
            expect(options.defaultTo).toBe('cancel');
            expect(options.title).toBe(enText('story.market.imports.buy.confirm.title'));
            expect(options.confirmLabel).toBe(enText('story.market.action.buy'));
            expect(options.body).toBe(
                say('story.market.imports.buy.confirm.total', { good: 'Oran Berry ×2', price: 40, total: 80, after: 920 }),
            );
            expect(options.body).toContain('80 Poké');
            expect(options.body).toContain('920');
            // Not now: nothing is bought.
            expect(buyImport).not.toHaveBeenCalled();
        });

        it('says so when the Post has not said what the wallet holds', async () => {
            await open([row(ORAN, 40, 10, 5)], {}, { vault: async () => ({ data: emptyVault, source: 'local' as const }) }, false);
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm');
            await pressCell(0);
            button()!.click();
            await settle();
            expect(confirm.mock.calls[0][0].body).toBe(
                say('story.market.imports.buy.confirm.unknown', { good: 'Oran Berry ×1', price: 40, total: 40 }),
            );
        });

        it('restates a sell with the payout, which it used to leave out', async () => {
            const sellImport = vi.fn();
            await open([row(SEED, 400, 150, 2)], { items: [vaultItem(1, SEED, 3)] }, { sellImport }, false);
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm');
            await toSell();
            await pressCell(0);
            await press(qtyField()!, 'ArrowUp');
            button()!.click();
            await settle();
            const options = confirm.mock.calls[0][0];
            expect(options.title).toBe(enText('story.market.imports.sell.confirm.title'));
            expect(options.confirmLabel).toBe(enText('story.market.action.sell'));
            expect(options.body).toBe(
                say('story.market.imports.sell.confirm.total', { good: 'Reviver Seed ×2', price: 150, total: 300 }),
            );
            expect(options.body).toContain('300 Poké into your Post wallet');
            expect(sellImport).not.toHaveBeenCalled();
        });
    });

    describe('the step header', () => {
        it('says a buy: the Poké from the wallet, the item into the Vault, with Kecleon Imports', async () => {
            await open([row(ORAN, 40, 10, 5)], { wallet: 1000 });
            await pressCell(0);
            await press(qtyField()!, 'ArrowUp');
            expect(store().summary()).toEqual({
                give: [{ kind: 'count', label: say('story.market.summary.give', { total: 80 }) }],
                get: [
                    { kind: 'item', itemId: ORAN, qty: 2 },
                    { kind: 'count', label: enText('story.market.summary.intoVault') },
                ],
                with: enText('story.market.summary.kecleon'),
                status: { text: enText('story.market.summary.review'), tone: 'waiting' },
            });
            expect(element.querySelector('app-pmd-trade-summary')).not.toBeNull();
        });

        it('says a sell: the item from the Vault, the Poké into the wallet', async () => {
            await open([row(SEED, 400, 150, 2)], { items: [vaultItem(1, SEED, 3)] });
            await toSell();
            await pressCell(0);
            await press(qtyField()!, 'End');
            expect(store().summary()).toEqual({
                give: [
                    { kind: 'item', itemId: SEED, qty: 3 },
                    { kind: 'count', label: enText('story.market.summary.fromVault') },
                ],
                get: [{ kind: 'count', label: say('story.market.summary.intoWallet', { total: 450 }) }],
                with: enText('story.market.summary.kecleon'),
                status: { text: enText('story.market.summary.review'), tone: 'waiting' },
            });
        });

        it('keeps saying how the last trade went until the player changes something', async () => {
            const buyImport = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(after());
            await open([row(ORAN, 40, 10, 5)], { wallet: 1000 }, { buyImport });
            button()!.click();
            await settle();
            expect(store().summary()!.status).toEqual({ text: enText('story.market.summary.refused'), tone: 'refused' });
            expect(notice()).toBe(enText('story.market.imports.fail'));
            button()!.click();
            await settle();
            expect(store().summary()!.status).toEqual({ text: enText('story.market.summary.bought'), tone: 'done' });
            await pressCell(0);
            await press(qtyField()!, 'ArrowUp');
            expect(store().summary()!.status.tone).toBe('waiting');
        });

        it('clears when the tab is left', async () => {
            await open([row(ORAN, 40, 10, 5)], { wallet: 1000 });
            expect(store().summary()).not.toBeNull();
            tab(element, 'vault').click();
            await settle();
            expect(store().summary()?.with ?? null).not.toBe(enText('story.market.summary.kecleon'));
        });
    });

    describe('guards', () => {
        it('never buys a sold-out row: no button, focus stays on the tile', async () => {
            const buyImport = vi.fn();
            await open([row(ORAN, 40, 10, 0)], { wallet: 1000 }, { buyImport });
            await pressCell(0);
            expect(button()).toBeNull();
            expect(qtyField()).toBeNull();
            expect(panelSub()).toBe(enText('story.market.imports.soldout'));
            expect(document.activeElement).toBe(cells()[0]);
            expect(buyImport).not.toHaveBeenCalled();
            expect(store().summary()).toBeNull();
        });

        it('lets a frozen account see the prices and trade nothing, either way', async () => {
            const buyImport = vi.fn();
            const sellImport = vi.fn();
            await open(
                [row(ORAN, 40, 10, 5)],
                { wallet: 1000, frozen: true, items: [vaultItem(1, ORAN, 3)] },
                { buyImport, sellImport },
            );
            await pressCell(0);
            expect(prices()).toHaveLength(2);
            expect(button()).toBeNull();
            expect(qtyField()).toBeNull();
            expect(panelSub()).toContain(enText('story.market.detail.frozen'));
            expect(store().summary()).toBeNull();
            await toSell();
            await pressCell(0);
            expect(button()).toBeNull();
            expect(panelSub()).toContain(enText('story.market.detail.frozen'));
            expect(buyImport).not.toHaveBeenCalled();
            expect(sellImport).not.toHaveBeenCalled();
        });

        it('takes one press at a time: a second press while a trade lands is ignored', async () => {
            let land!: (vault: VaultResponse) => void;
            const buyImport = vi.fn(() => new Promise<VaultResponse>(resolve => (land = resolve)));
            await open([row(ORAN, 40, 10, 5)], { wallet: 1000 }, { buyImport });
            button()!.click();
            await settle();
            button()!.click();
            await settle();
            expect(buyImport).toHaveBeenCalledTimes(1);
            land(after());
            await settle();
        });
    });

    describe('a failed read', () => {
        it('keeps the stock the server served, and clears it only on the server’s word', async () => {
            const imports = vi.fn(stockOf([row(SEED, 400, 150, 2), row(ORAN, 40, 10, 5)]));
            const interval = vi.spyOn(globalThis, 'setInterval');
            await open([], {}, { imports });
            expect(cells()).toHaveLength(2);
            await pressCell(1);

            // MarketService.imports returns local + empty rows on a failed
            // read. The periodic refresh used to replace the list with it.
            imports.mockImplementation(stockOf([], 'local'));
            const poll = interval.mock.calls.find(([, delay]) => delay === MARKET.pollIntervalMs)![0];
            (poll as () => void)();
            await settle();
            expect(imports).toHaveBeenCalledTimes(2);
            expect(cells()).toHaveLength(2);
            expect(panelTitle()).toBe('Oran Berry');
            expect(element.textContent).not.toContain(enText('story.square.post.kecleon.2'));
            expect(element.textContent).toContain(enText('story.square.post.delayed'));

            // An authoritative empty stock still clears the shelf.
            imports.mockImplementation(stockOf([]));
            (poll as () => void)();
            await settle();
            expect(element.querySelector('.cell.empty')!.textContent!.trim()).toBe(
                enText('story.square.post.kecleon.2'),
            );
        });
    });
});
