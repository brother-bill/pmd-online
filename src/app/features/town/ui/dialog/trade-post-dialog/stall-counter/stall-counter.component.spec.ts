import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import {
    MARKET_CONFIG,
    POKEMON_PRICE_BOUNDS,
    RANK_TIER_RP,
    importAskFor,
    listingFeeFor,
    priceBoundsFor,
    saleTaxFor,
    tradeRuleFor,
} from '@singularity/pmd-contracts';
import type { Listing, MarketPage, VaultResponse } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../../core/services/dialog/dialog.service';
import { MARKET } from '../../../../../../shared/config/balance.config';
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
    withdrawalsStub,
} from '../../../../../../../testing/trade-post-harness';
import type { TradePostDialogComponent } from '../trade-post-dialog.component';
import { TradePostStore } from '../trade-post-store';

const say = (key: string, params?: Record<string, string | number>): string => transStub.instant(key, params);

/** A listing of the player's own, as `GET /pmd/market/mine` sends one. */
function listing(over: Partial<Listing> = {}): Listing {
    return {
        id: 1,
        sellerId: 7,
        sellerTeamName: 'Team Tide',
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

function mine(items: Listing[]): { data: MarketPage; source: 'server' } {
    return { data: { items, nextCursor: null, hasMore: false }, source: 'server' };
}

function vaultOf(over: Partial<VaultResponse> = {}) {
    return async () => ({ data: { ...emptyVault, wallet: 1000, ...over }, source: 'server' as const });
}

const SEED = 'reviver_seed';
const SEED_BOUNDS = priceBoundsFor(SEED)!;
const SEED_KECLEON = importAskFor(tradeRuleFor(SEED)!);
const date = (iso: string) => new Date(iso).toLocaleDateString();

/**
 * The Sell counter, "Your stall" (doc 24 §5, §7): a meter line for the
 * stall's slots, a toggle between Your listings and List something new,
 * each an item shelf with its pane, and a listing form of ngx-ui steppers
 * whose fee and proceeds are worked out as the player sets them.
 */
describe('Trade Post: the Sell counter', () => {
    let fixture: ComponentFixture<TradePostDialogComponent>;
    let element: HTMLElement;

    afterEach(() => vi.restoreAllMocks());

    async function open(overrides: Partial<Record<string, unknown>> = {}, confirm = false, rankPoints = 0) {
        fixture = await render(
            marketStub({ signedIn: true, myListings: async () => mine([]), vault: vaultOf(), ...overrides }),
            confirm,
            withdrawalsStub(),
            rankPoints,
        );
        element = fixture.nativeElement as HTMLElement;
        tab(element, 'stall').click();
        await settle();
    }

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        await flush(fixture);
    }

    const store = () => fixture.debugElement.injector.get(TradePostStore);
    const cells = (): HTMLButtonElement[] => [
        ...element.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button'),
    ];
    const toggle = (key: string): HTMLButtonElement =>
        [...element.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')].find(
            button => button.textContent!.trim() === enText(key),
        )!;
    const panelTitle = () => element.querySelector('.panel .panel-title')!.textContent!.trim();
    const panelSub = () => element.querySelector('.panel .panel-sub')!.textContent!.trim();
    const qtyField = () => element.querySelector<HTMLElement>('lib-game-stepper.qty [role="spinbutton"]');
    const priceField = () => element.querySelector<HTMLInputElement>('lib-game-stepper.price input[role="spinbutton"]');
    const listButton = () => element.querySelector<HTMLButtonElement>('.form button.list');
    const notice = () => element.querySelector('.footer .notice')!.textContent!.trim();
    const valueOf = (field: HTMLElement | null) => Number(field!.getAttribute('aria-valuenow'));

    async function press(target: HTMLElement, key: string): Promise<void> {
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await settle();
    }

    async function type(field: HTMLInputElement, text: string): Promise<void> {
        field.value = text;
        field.dispatchEvent(new Event('input'));
        await settle();
        await press(field, 'Enter');
    }

    /** List something new, with these goods in the Vault, and the first one's pane open. */
    async function openForm(
        vault: Partial<VaultResponse> = { items: [vaultItem(1, SEED, 5)] },
        more: Partial<Record<string, unknown>> = {},
        confirm = false,
    ) {
        await open({ vault: vaultOf(vault), ...more }, confirm);
        toggle('story.market.stall.mode.new').click();
        await settle();
        cells()[0].focus();
        await settle();
        pressActivationKey(cells()[0], 'Enter');
        await settle();
    }

    describe('the slots meter', () => {
        // The count is the Post's own rule (stallSlotsForTier in pmd-contracts),
        // which api-time enforces: a client copy once said 1 at Normal and 12 at
        // Guildmaster while the server allowed 3 and capped at 10.
        it.each([
            { rank: 'Normal', rankPoints: 0, slots: 3 },
            { rank: 'Guildmaster', rankPoints: RANK_TIER_RP[RANK_TIER_RP.length - 1], slots: 10 },
        ])('tells a $rank team it has $slots stall slots, as the Post counts them', async ({ rankPoints, slots }) => {
            await open({ myListings: async () => mine([listing()]) }, false, rankPoints);
            const meter = element.querySelector<HTMLElement>('.slots[role="meter"]')!;
            const words = say('story.market.list.slots', { open: 1, slots });
            expect(meter.querySelector('.slots-text')!.textContent!.trim()).toBe(words);
            expect(meter.getAttribute('aria-valuetext')).toBe(words);
            expect(meter.getAttribute('aria-valuenow')).toBe('1');
            expect(meter.getAttribute('aria-valuemax')).toBe(String(slots));
            expect(meter.getAttribute('aria-label')).toBe(enText('story.market.stall.slots.label'));
            expect(meter.querySelectorAll('.pip')).toHaveLength(slots);
            expect(meter.querySelectorAll('.pip.used')).toHaveLength(1);
            expect(element.querySelector('.full')).toBeNull();
        });

        it('says what to do when the stall is full, and the List button waits', async () => {
            const three = [listing({ id: 1 }), listing({ id: 2 }), listing({ id: 3 }), listing({ id: 4, status: 'sold' })];
            await openForm({ items: [vaultItem(1, SEED, 5)] }, { myListings: async () => mine(three) });
            expect(element.querySelector('.full[role="note"]')!.textContent!.trim()).toBe(
                enText('story.market.stall.full'),
            );
            expect(panelSub()).toContain(enText('story.market.stall.full'));
            expect(listButton()!.disabled).toBe(true);
        });
    });

    describe('Your listings', () => {
        it('is an item shelf with its rail and no frame scroll, chosen by a pressed toggle', async () => {
            await open({ myListings: async () => mine([listing()]) });
            expect(element.querySelector('app-pmd-item-shelf .grid[role="grid"]')).not.toBeNull();
            expect(element.querySelector('app-pmd-item-shelf app-pmd-cursor-rail')).not.toBeNull();
            expect(element.querySelector('app-pmd-dialog-frame')!.classList.contains('scroll-none')).toBe(true);
            const toolbar = element.querySelector('[role="toolbar"]')!;
            expect(toolbar.getAttribute('aria-label')).toBe(enText('story.market.stall.toolbar.label'));
            const buttons = [...toolbar.querySelectorAll<HTMLButtonElement>('button')];
            expect(buttons.map(b => b.textContent!.trim())).toEqual(
                ['story.market.list.listings', 'story.market.stall.mode.new'].map(enText),
            );
            for (const button of buttons) expect(button.hasAttribute('libgamebtn')).toBe(true);
            expect(buttons.map(b => b.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
            buttons[1].click();
            await settle();
            expect(buttons.map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
            // No component-drawn "selected" row anywhere: the state is aria-pressed.
            expect(element.querySelector('.selected')).toBeNull();
        });

        it('says each listing’s status in words, with its expiry, and blocks the closed ones', async () => {
            await open({
                myListings: async () =>
                    mine([
                        listing({ id: 1 }),
                        listing({ id: 2, status: 'sold' }),
                        listing({ id: 3, status: 'cancelled' }),
                        listing({ id: 4, status: 'expired' }),
                    ]),
            });
            const expires = date('2026-09-20T12:00:00.000Z');
            const status = (key: string) => enText(`story.market.status.${key}`);
            const lines = cells().map(cell => cell.querySelector('.detail')!.textContent!.trim());
            expect(lines).toEqual([
                say('story.market.stall.tile.open', { status: status('active'), expires }),
                status('sold'),
                status('cancelled'),
                say('story.market.stall.tile.ended', { status: status('expired'), expires }),
            ]);
            const [open_, sold, , expired] = cells();
            expect(open_.classList.contains('blocked')).toBe(false);
            expect(open_.getAttribute('aria-label')).toBe(
                say('story.market.stall.cell', { good: 'Reviver Seed ×2', price: 300, state: lines[0] }),
            );
            for (const tile of [sold, expired]) {
                expect(tile.classList.contains('blocked')).toBe(true);
                expect(tile.querySelector('.mark')!.textContent!.trim()).not.toBe('');
            }
        });

        it('shows the listing in the pane, with Take down only while it is for sale', async () => {
            await open({ myListings: async () => mine([listing(), listing({ id: 2, status: 'sold' })]) });
            expect(panelTitle()).toBe('Reviver Seed ×2');
            expect(panelSub()).toBe(
                say('story.market.stall.detail.sub', {
                    status: enText('story.market.status.active'),
                    price: 300,
                    listed: date('2026-09-10T12:00:00.000Z'),
                    expires: date('2026-09-20T12:00:00.000Z'),
                }),
            );
            expect(element.querySelector('.panel-desc')!.textContent!.trim()).toBe(describeItem(SEED));
            const takeDown = element.querySelector<HTMLButtonElement>('.panel-actions button.take-down')!;
            expect(takeDown.textContent!.trim()).toBe(enText('story.market.action.cancel'));
            expect(takeDown.getAttribute('aria-label')).toBe(
                say('story.market.cancel.action', { good: 'Reviver Seed ×2' }),
            );
            cells()[1].focus();
            await settle();
            expect(element.querySelector('.panel-actions button.take-down')).toBeNull();
        });

        it('takes a listing down after a confirmation that says what goes back to the Vault', async () => {
            const cancelListing = vi.fn().mockResolvedValue(listing({ status: 'cancelled' }));
            await open({ myListings: async () => mine([listing()]), cancelListing }, true);
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm');
            cells()[0].focus();
            await settle();
            pressActivationKey(cells()[0], 'Enter');
            await settle();
            const takeDown = element.querySelector<HTMLButtonElement>('.panel-actions button.take-down')!;
            expect(document.activeElement).toBe(takeDown);
            pressActivationKey(takeDown, 'Enter');
            await settle();
            const options = confirm.mock.calls[0][0];
            expect(options.defaultTo).toBe('cancel');
            expect(options.body).toBe(
                say('story.market.cancel.confirm.body', { good: 'Reviver Seed ×2', fee: listingFeeFor(150, 2) }),
            );
            expect(options.body).toContain('Vault');
            expect(cancelListing).toHaveBeenCalledWith(1);
            expect(notice()).toBe(say('story.market.cancel.ok', { good: 'Reviver Seed ×2' }));
        });

        it('says what to do on an empty stall', async () => {
            await open();
            expect(element.querySelector('.cell.empty')!.textContent!.trim()).toBe(enText('story.market.empty.stall'));
            expect(enText('story.market.empty.stall')).toContain(enText('story.market.stall.mode.new'));
            expect(element.querySelector('.panel')).toBeNull();
        });
    });

    describe('List something new', () => {
        it('keeps the reason there is nothing to list, and says where goods come from', async () => {
            await open();
            toggle('story.market.stall.mode.new').click();
            await settle();
            expect(element.querySelector('.cell.empty')!.textContent!.trim()).toBe(
                enText('story.market.empty.listable'),
            );
            expect(store().summary()).toBeNull();
        });

        it('walks cell → Enter → How many → Enter → price → Enter → List → confirm by keyboard alone', async () => {
            const list = vi.fn().mockResolvedValue(listing({ id: 9, qty: 3, priceEach: SEED_BOUNDS.min + 1 }));
            await openForm({ items: [vaultItem(1, SEED, 5)] }, { list }, true);
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm');

            // Enter on the tile: focus on How many, the whole stack.
            const qty = qtyField()!;
            expect(document.activeElement).toBe(qty);
            expect(qty.getAttribute('aria-label')).toBe(enText('story.market.list.qty.label'));
            expect(qty.hasAttribute('data-pmd-arrow-owner')).toBe(true);
            expect(valueOf(qty)).toBe(5);
            expect(qty.getAttribute('aria-valuemax')).toBe('5');
            expect(qty.getAttribute('aria-valuetext')).toBe(say('story.market.list.qty.valuetext', { count: 5, max: 5 }));
            await press(qty, 'ArrowUp');
            expect(valueOf(qtyField())).toBe(5);
            await press(qtyField()!, 'ArrowDown');
            expect(valueOf(qtyField())).toBe(4);
            await press(qtyField()!, 'PageDown');
            expect(valueOf(qtyField())).toBe(1);
            await press(qtyField()!, 'End');
            expect(valueOf(qtyField())).toBe(5);
            await press(qtyField()!, 'Home');
            expect(valueOf(qtyField())).toBe(1);
            await press(qtyField()!, 'PageUp');
            expect(valueOf(qtyField())).toBe(5);
            await press(qtyField()!, 'ArrowDown');
            await press(qtyField()!, 'ArrowDown');
            expect(valueOf(qtyField())).toBe(3);

            // Enter: on to the price, which starts at Kecleon's.
            await press(qtyField()!, 'Enter');
            const price = priceField()!;
            expect(document.activeElement).toBe(price);
            expect(valueOf(price)).toBe(SEED_KECLEON);
            expect(price.getAttribute('aria-valuemin')).toBe(String(SEED_BOUNDS.min));
            expect(price.getAttribute('aria-valuemax')).toBe(String(SEED_BOUNDS.max));
            await press(price, 'End');
            expect(valueOf(priceField())).toBe(SEED_BOUNDS.max);
            await press(priceField()!, 'PageUp');
            expect(valueOf(priceField())).toBe(SEED_BOUNDS.max);
            await press(priceField()!, 'PageDown');
            expect(valueOf(priceField())).toBe(Math.max(SEED_BOUNDS.min, SEED_BOUNDS.max - MARKET.listPriceBigStep));
            await press(priceField()!, 'Home');
            expect(valueOf(priceField())).toBe(SEED_BOUNDS.min);
            await press(priceField()!, 'ArrowUp');
            expect(valueOf(priceField())).toBe(SEED_BOUNDS.min + 1);

            // Enter: on to List, which names the total and is described by the fee.
            await press(priceField()!, 'Enter');
            const button = listButton()!;
            expect(document.activeElement).toBe(button);
            const each = SEED_BOUNDS.min + 1;
            expect(button.textContent!.trim()).toBe(say('story.market.list.button', { total: each * 3 }));
            const described = button.getAttribute('aria-describedby')!.split(' ');
            expect(described.map(id => element.querySelector(`#${id}`)!.textContent!.trim())).toEqual([
                say('story.market.list.fee', { fee: listingFeeFor(each, 3) }),
                say('story.market.list.proceeds', {
                    total: each * 3,
                    tax: saleTaxFor(each * 3),
                    net: each * 3 - saleTaxFor(each * 3),
                }),
            ]);

            pressActivationKey(button, 'Enter');
            await settle();
            expect(confirm).toHaveBeenCalledTimes(1);
            expect(list).toHaveBeenCalledWith({ kind: 'item', itemId: SEED, qty: 3, priceEach: each });
            expect(notice()).toBe(say('story.market.list.ok', { good: 'Reviver Seed ×3', price: each * 3 }));
            // The new listing is on the other shelf: that is where it shows.
            expect(toggle('story.market.list.listings').getAttribute('aria-pressed')).toBe('true');
        });

        it('steps a Pokémon’s price alone, inside the Post’s bounds for a Pokémon', async () => {
            await openForm({
                pokemon: [
                    { id: '00000000-0000-4000-8000-000000000001', species: 'eevee', mirror: { level: 12 } },
                ] as unknown as VaultResponse['pokemon'],
            });
            expect(qtyField()).toBeNull();
            expect(document.activeElement).toBe(priceField());
            expect(valueOf(priceField())).toBe(POKEMON_PRICE_BOUNDS.min);
            expect(priceField()!.getAttribute('aria-valuemax')).toBe(String(POKEMON_PRICE_BOUNDS.max));
            expect(element.querySelector('.form button.kecleon')).toBeNull();
            expect(element.querySelector('.panel-desc')!.textContent!.trim()).toBe(
                enText('story.market.stall.pick.pokemon'),
            );
        });

        it('stops How many at the listing cap for a stack larger than one listing holds', async () => {
            await openForm({ items: [vaultItem(1, 'oran_berry', MARKET_CONFIG.maxListingQty + 20)] });
            expect(valueOf(qtyField())).toBe(MARKET_CONFIG.maxListingQty);
            expect(qtyField()!.getAttribute('aria-valuemax')).toBe(String(MARKET_CONFIG.maxListingQty));
        });

        describe('a typed price out of range is corrected out loud, never silently', () => {
            for (const { typed, reason, expected } of [
                { typed: String(SEED_BOUNDS.max + 1000), reason: 'above', expected: SEED_BOUNDS.max },
                { typed: '0', reason: 'below', expected: SEED_BOUNDS.min },
                { typed: 'lots', reason: 'invalid', expected: SEED_KECLEON },
            ] as const) {
                it(`${reason}: "${typed}"`, async () => {
                    await openForm();
                    const price = priceField()!;
                    await type(price, typed);
                    expect(valueOf(priceField())).toBe(expected);
                    const note = element.querySelector(`#${priceField()!.getAttribute('aria-describedby')}`)!;
                    // The stepper's note is a polite live region: said, and shown.
                    expect(note.getAttribute('role')).toBe('status');
                    expect(note.textContent!.trim()).toBe(
                        say(`story.market.list.price.correct.${reason}`, {
                            value: expected,
                            min: SEED_BOUNDS.min,
                            max: SEED_BOUNDS.max,
                        }),
                    );
                    // The fee follows the corrected price, not the typed one.
                    expect(element.querySelector('.fee')!.textContent!.trim()).toBe(
                        say('story.market.list.fee', { fee: listingFeeFor(expected, 5) }),
                    );
                });
            }

            it('takes a typed price inside the range as it is, with nothing to say', async () => {
                await openForm();
                await type(priceField()!, String(SEED_BOUNDS.min + 2));
                expect(valueOf(priceField())).toBe(SEED_BOUNDS.min + 2);
                const note = element.querySelector(`#${priceField()!.getAttribute('aria-describedby')}`)!;
                expect(note.textContent!.trim()).toBe('');
            });
        });

        it('works the fee and the proceeds out live, as the contract does', async () => {
            await openForm();
            const check = (qty: number, each: number) => {
                const total = qty * each;
                const tax = saleTaxFor(total);
                expect(element.querySelector('.fee')!.textContent!.trim()).toBe(
                    say('story.market.list.fee', { fee: listingFeeFor(each, qty) }),
                );
                expect(element.querySelector('.proceeds')!.textContent!.trim()).toBe(
                    say('story.market.list.proceeds', { total, tax, net: total - tax }),
                );
                // The fee is 5% of the whole, floored, and the tax likewise.
                expect(listingFeeFor(each, qty)).toBe(Math.floor(total * MARKET_CONFIG.listingFeeRate));
                expect(tax).toBe(Math.floor(total * MARKET_CONFIG.saleTaxRate));
            };
            check(5, SEED_KECLEON);
            await press(qtyField()!, 'ArrowDown');
            check(4, SEED_KECLEON);
            await press(priceField()!, 'End');
            check(4, SEED_BOUNDS.max);
            await press(priceField()!, 'Home');
            check(4, SEED_BOUNDS.min);
        });

        it('offers Kecleon’s price as one press when the good has a trade rule', async () => {
            await openForm();
            await press(priceField()!, 'Home');
            const kecleon = element.querySelector<HTMLButtonElement>('.form button.kecleon')!;
            expect(kecleon.textContent!.trim()).toBe(say('story.market.list.price.kecleon', { price: SEED_KECLEON }));
            kecleon.click();
            await settle();
            expect(valueOf(priceField())).toBe(SEED_KECLEON);
        });

        it('sets the step header as the form changes: give, get, with whom, Review', async () => {
            await openForm();
            const expected = (qty: number, each: number) => {
                const total = qty * each;
                return {
                    give: [
                        { kind: 'item', itemId: SEED, qty },
                        {
                            kind: 'count',
                            label: say('story.market.summary.listFee', { fee: listingFeeFor(each, qty) }),
                        },
                    ],
                    get: [
                        {
                            kind: 'count',
                            label: say('story.market.summary.whenSold', { net: total - saleTaxFor(total) }),
                        },
                    ],
                    with: enText('story.market.summary.anyone'),
                    status: { text: enText('story.market.summary.review'), tone: 'waiting' },
                };
            };
            expect(store().summary()).toEqual(expected(5, SEED_KECLEON));
            await press(qtyField()!, 'ArrowDown');
            expect(store().summary()).toEqual(expected(4, SEED_KECLEON));
            await press(priceField()!, 'Home');
            expect(store().summary()).toEqual(expected(4, SEED_BOUNDS.min));
            const header = element.querySelector('.tab-panel app-pmd-trade-summary')!;
            expect(header.querySelector('[data-field="with"]')!.textContent).toContain(
                enText('story.market.summary.anyone'),
            );
            // Back to Your listings: nothing is under review.
            toggle('story.market.list.listings').click();
            await settle();
            expect(store().summary()).toBeNull();
        });

        it('restates the whole listing in the confirmation, with the expiry, and lists nothing on Not now', async () => {
            const list = vi.fn();
            await openForm({ items: [vaultItem(1, SEED, 5)] }, { list });
            vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-11T00:00:00.000Z'));
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockResolvedValue(false);
            listButton()!.click();
            await settle();
            const options = confirm.mock.calls[0][0];
            const total = SEED_KECLEON * 5;
            const tax = saleTaxFor(total);
            const expires = new Date(
                Date.parse('2026-09-11T00:00:00.000Z') + MARKET_CONFIG.listingExpiryDays * 86_400_000,
            ).toLocaleDateString();
            expect(options.defaultTo).toBe('cancel');
            expect(options.body).toBe(
                say('story.market.list.confirm.body', {
                    good: 'Reviver Seed ×5',
                    price: SEED_KECLEON,
                    total,
                    fee: listingFeeFor(SEED_KECLEON, 5),
                    tax,
                    net: total - tax,
                    expires,
                }),
            );
            for (const words of ['Reviver Seed ×5', 'anyone at the Market', String(total), expires, 'Vault']) {
                expect(options.body).toContain(words);
            }
            expect(list).not.toHaveBeenCalled();
        });

        it('keeps "Not listed" in the step header when the Post refuses, until the form changes', async () => {
            const list = vi.fn().mockResolvedValue(null);
            await openForm({ items: [vaultItem(1, SEED, 5)] }, { list }, true);
            listButton()!.click();
            await settle();
            expect(list).toHaveBeenCalledTimes(1);
            expect(notice()).toBe(enText('story.market.list.fail'));
            expect(store().summary()!.status).toEqual({ text: enText('story.market.summary.notListed'), tone: 'refused' });
            await press(qtyField()!, 'ArrowDown');
            expect(store().summary()!.status).toEqual({ text: enText('story.market.summary.review'), tone: 'waiting' });
        });

        it('puts focus on the tile when the Post refuses and List is disabled by its answer', async () => {
            let wallet = 1000;
            const vault = async () => ({
                data: { ...emptyVault, items: [vaultItem(1, SEED, 5)], wallet },
                source: 'server' as const,
            });
            const list = vi.fn(async () => {
                wallet = 0;
                return null;
            });
            await openForm({}, { list, vault }, true);
            listButton()!.focus();
            listButton()!.click();
            await settle();
            expect(list).toHaveBeenCalledTimes(1);
            expect(listButton()!.disabled).toBe(true);
            expect(document.activeElement).toBe(cells()[0]);
        });

        it('says so, and waits, when the Post wallet cannot cover the fee', async () => {
            await openForm({ items: [vaultItem(1, SEED, 5)], wallet: 0 });
            const fee = listingFeeFor(SEED_KECLEON, 5);
            expect(fee).toBeGreaterThan(0);
            expect(element.querySelector('.short[role="note"]')!.textContent!.trim()).toBe(
                say('story.market.list.feeShort', { wallet: 0, fee }),
            );
            expect(listButton()!.disabled).toBe(true);
        });
    });

    describe('guards', () => {
        it('a frozen account sees the good and why, with no form and nothing to list', async () => {
            const list = vi.fn();
            await openForm({ items: [vaultItem(1, SEED, 5)], frozen: true }, { list }, true);
            expect(panelTitle()).toBe('Reviver Seed ×5');
            expect(panelSub()).toContain(enText('story.market.detail.frozen'));
            expect(element.querySelector('.panel lib-game-stepper')).toBeNull();
            expect(listButton()).toBeNull();
            // Focus stays on the tile: the pane holds nothing to press.
            expect(document.activeElement).toBe(cells()[0]);
            expect(store().summary()).toBeNull();
            expect(list).not.toHaveBeenCalled();
        });

        it('a guest gets the sign-in state, and the stall is never read', async () => {
            const myListings = vi.fn();
            const list = vi.fn();
            fixture = await render(marketStub({ myListings, list }));
            element = fixture.nativeElement as HTMLElement;
            tab(element, 'stall').click();
            await settle();
            expect(element.querySelector('.tab-panel .guest')).not.toBeNull();
            expect(element.querySelector('app-trade-post-stall-counter')).toBeNull();
            expect(element.querySelector('lib-game-stepper')).toBeNull();
            expect(myListings).not.toHaveBeenCalled();
            expect(list).not.toHaveBeenCalled();
        });
    });
});
