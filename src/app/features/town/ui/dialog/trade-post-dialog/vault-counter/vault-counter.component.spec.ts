import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { pressActivationKey } from '@singularity/ngx-ui';
import { MARKET_CONFIG } from '@singularity/pmd-contracts';
import type { VaultResponse, Withdrawal } from '@singularity/pmd-contracts';
import type { VaultWithdrawalOutcome } from '../../../../../../core/services/save/save.service';
import type { WithdrawalDelivery } from '../../../../services/vault-withdrawal.service';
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
    withdrawalsStub,
} from '../../../../../../../testing/trade-post-harness';
import type { TradePostDialogComponent } from '../trade-post-dialog.component';
import { TradePostStore } from '../trade-post-store';
import { speciesPortrait } from '../../../../../../shared/lib/portraits/species-portrait';

const say = (key: string, params?: Record<string, string | number>): string => transStub.instant(key, params);

const SEED = 'reviver_seed';
const EEVEE_ID = '00000000-0000-4000-8000-000000000001';
const PICHU_ID = '00000000-0000-4000-8000-000000000002';
const EEVEE = { id: EEVEE_ID, species: 'eevee', mirror: { level: 12 } };
const PICHU = { id: PICHU_ID, species: 'pichu', mirror: null };
const pokemon = (...rows: object[]) => rows as unknown as VaultResponse['pokemon'];

function vaultOf(over: Partial<VaultResponse> = {}) {
    return async () => ({ data: { ...emptyVault, ...over }, source: 'server' as const });
}

/** A claimed withdrawal, as `POST /pmd/vault/withdraw` answers one. */
function claimed(payload: Withdrawal['payload'], id = 88): Withdrawal {
    return {
        id,
        kind: payload.kind,
        payload,
        status: 'claimed',
        claimedAt: '2026-09-23T00:00:00.000Z',
        ackedAt: null,
    };
}

/** A door whose every delivery ends in this outcome, and this ack. */
function doorThat(outcome: VaultWithdrawalOutcome, ack: WithdrawalDelivery['ack'] = { acked: true }) {
    return vi.fn(async (withdrawal: Withdrawal): Promise<WithdrawalDelivery> => ({ withdrawal, outcome, ack }));
}

/**
 * The Vault counter (doc 24 §5): the one-way door, on the shop's shelf. The
 * wallet, the items and the Pokémon are tiles; the pane says what the good
 * is, How many, and where it lands; a Withdraw asks first, hands the claimed
 * withdrawal to the door and says what landed.
 */
describe('Trade Post: the Vault counter', () => {
    let fixture: ComponentFixture<TradePostDialogComponent>;
    let element: HTMLElement;

    afterEach(() => vi.restoreAllMocks());

    async function open(
        vault: Partial<VaultResponse>,
        overrides: Partial<Record<string, unknown>> = {},
        confirm = true,
        withdrawals = withdrawalsStub(),
    ) {
        fixture = await render(
            marketStub({ signedIn: true, vault: vaultOf(vault), ...overrides }),
            confirm,
            withdrawals,
        );
        element = fixture.nativeElement as HTMLElement;
        tab(element, 'vault').click();
        await settle();
    }

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        await flush(fixture);
    }

    /** Open the pane of tile `index` by keyboard: focus, then Enter. */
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

    const store = () => fixture.debugElement.injector.get(TradePostStore);
    const cells = (): HTMLButtonElement[] => [
        ...element.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button'),
    ];
    const panelTitle = () => element.querySelector('.panel .panel-title')!.textContent!.trim();
    const panelSub = () => element.querySelector('.panel .panel-sub')!.textContent!.trim();
    const panelDesc = () => element.querySelector('.panel .panel-desc')!.textContent!.trim();
    const qtyField = () => element.querySelector<HTMLElement>('.moves lib-game-stepper.qty [role="spinbutton"]');
    const move = (kind: 'one' | 'some' | 'all') =>
        element.querySelector<HTMLButtonElement>(`.moves button[data-move="${kind}"]`);
    const moves = () => [...element.querySelectorAll<HTMLButtonElement>('.moves button[data-move]')];
    const lands = () => element.querySelector('.moves .lands')!.textContent!.trim();
    const notice = () => element.querySelector('.footer .notice')!.textContent!.trim();
    const valueOf = (field: HTMLElement | null) => Number(field!.getAttribute('aria-valuenow'));

    describe('the shelf', () => {
        it('is an item shelf with its rail and no frame scroll', async () => {
            await open({ items: [vaultItem(1, SEED, 3)] });
            expect(element.querySelector('app-pmd-item-shelf .grid[role="grid"]')).not.toBeNull();
            expect(element.querySelector('app-pmd-item-shelf app-pmd-cursor-rail')).not.toBeNull();
            expect(element.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);
            expect(element.querySelector('app-pmd-dialog-frame')!.classList.contains('scroll-none')).toBe(true);
            // No row says "Ready to withdraw" any more: a tile is a good.
            expect(element.textContent).not.toContain('Ready to withdraw');
        });

        it('draws the wallet first, then the items, then the Pokémon, each its own way', async () => {
            await open({ wallet: 250, items: [vaultItem(1, SEED, 3)], pokemon: pokemon(EEVEE, PICHU) });
            const [wallet, seed, eevee, pichu] = cells();
            expect(cells()).toHaveLength(4);

            expect(wallet.querySelector('.glyph')!.textContent!.trim()).toBe('💰');
            expect(wallet.querySelector('.name')!.textContent!.trim()).toBe(say('story.market.vault.wallet.tile', { amount: 250 }));
            expect(wallet.querySelector('.name')!.textContent!.trim()).toBe('250 P');
            expect(wallet.getAttribute('aria-label')).toBe(say('story.market.vault.wallet.cell', { amount: 250 }));

            expect(seed.querySelector('app-item-icon')).not.toBeNull();
            expect(seed.querySelector('.name')!.textContent!.trim()).toBe('Reviver Seed');
            expect(seed.querySelector('.qty')!.textContent!.trim()).toBe('×3');
            expect(seed.getAttribute('aria-label')).toBe('Reviver Seed ×3');

            // The species name comes through StoryStateService (the stub hands it back as is).
            expect(eevee.querySelector('app-pokemon-icon')).not.toBeNull();
            expect(eevee.querySelector('.name')!.textContent!.trim()).toBe(
                say('story.market.good.pokemon', { name: 'eevee', level: 12 }),
            );
            expect(eevee.querySelector('.qty')).toBeNull();
            // No level known: the species alone, never an invented Lv1.
            expect(pichu.querySelector('.name')!.textContent!.trim()).toBe(
                say('story.market.good.species', { name: 'pichu' }),
            );
        });

        it('leaves the wallet off the shelf while it is empty', async () => {
            await open({ wallet: 0, items: [vaultItem(1, SEED, 3)] });
            expect(cells()).toHaveLength(1);
            expect(cells()[0].querySelector('.glyph')).toBeNull();
        });

        it('says how goods get into an empty vault', async () => {
            await open({});
            const empty = element.querySelector('.cell.empty')!.textContent!.trim();
            expect(empty).toBe(enText('story.market.vault.empty'));
            for (const words of ['Kecleon Imports', 'Market', 'parcel', 'listing', 'bag']) {
                expect(empty).toContain(words);
            }
            expect(element.querySelector('.panel')).toBeNull();
            expect(store().summary()).toBeNull();
        });
    });

    describe('the pane', () => {
        it('says what an item is, how many the vault holds, and where it lands', async () => {
            await open({ items: [vaultItem(1, SEED, 5)] });
            expect(panelTitle()).toBe('Reviver Seed ×5');
            expect(panelSub()).toBe(say('story.market.vault.detail.item', { count: 5 }));
            expect(panelDesc()).toBe(describeItem(SEED));
            expect(lands()).toBe(enText('story.market.vault.lands.item'));
            expect(lands()).toContain('bag');
            expect(lands()).toContain('Kangaskhan');
            // Every Withdraw is described by where it lands.
            const landsId = element.querySelector('.moves .lands')!.id;
            for (const button of moves()) expect(button.getAttribute('aria-describedby')).toBe(landsId);
        });

        it('offers Withdraw one, Withdraw ×n and Withdraw all, as storage does', async () => {
            await open({ items: [vaultItem(1, SEED, 5)] });
            expect(moves().map(b => b.textContent!.trim())).toEqual([
                enText('story.market.vault.withdraw.item.one'),
                say('story.market.vault.withdraw.item.some', { count: 1 }),
                say('story.market.vault.withdraw.item.all', { count: 5 }),
            ]);
            expect(moves().map(b => b.getAttribute('aria-label'))).toEqual([
                say('story.market.vault.withdraw.item.oneAria', { name: 'Reviver Seed' }),
                say('story.market.vault.withdraw.item.someAria', { count: 1, name: 'Reviver Seed' }),
                say('story.market.vault.withdraw.item.allAria', { count: 5, name: 'Reviver Seed' }),
            ]);
            for (const button of moves()) expect(button.hasAttribute('libgamebtn')).toBe(true);
        });

        it('gives a Pokémon one Withdraw and no stepper, and says it waits in storage', async () => {
            await open({ pokemon: pokemon(EEVEE) });
            await pressCell(0);
            expect(qtyField()).toBeNull();
            expect(moves()).toHaveLength(1);
            const only = moves()[0];
            expect(document.activeElement).toBe(only);
            expect(only.textContent!.trim()).toBe(enText('story.market.action.withdraw'));
            expect(only.getAttribute('aria-label')).toBe(
                say('story.market.vault.withdraw.aria', { good: say('story.market.good.pokemon', { name: 'eevee', level: 12 }) }),
            );
            expect(lands()).toBe(enText('story.market.vault.lands.pokemon'));
            expect(panelDesc()).toBe(enText('story.market.vault.about.pokemon'));
        });

        it('gives a stack of one a single Withdraw', async () => {
            await open({ items: [vaultItem(1, SEED, 1)] });
            expect(qtyField()).toBeNull();
            expect(moves().map(b => b.textContent!.trim())).toEqual([enText('story.market.action.withdraw')]);
        });

        it('says the wallet goes into the bank account', async () => {
            await open({ wallet: 250 });
            expect(panelTitle()).toBe(say('story.market.good.poke', { amount: 250 }));
            expect(panelSub()).toBe(enText('story.market.vault.detail.wallet'));
            expect(panelDesc()).toBe(enText('story.market.vault.about.poke'));
            expect(lands()).toBe(enText('story.market.vault.lands.poke'));
            expect(moves().map(b => b.textContent!.trim())).toEqual([
                enText('story.market.vault.withdraw.poke.one'),
                say('story.market.vault.withdraw.poke.some', { count: 250 }),
                say('story.market.vault.withdraw.poke.all', { count: 250 }),
            ]);
        });
    });

    describe('How many', () => {
        it('walks tile → Enter → How many → Enter → Withdraw ×n → confirm by keyboard alone', async () => {
            const withdrawItem = vi.fn().mockResolvedValue(claimed({ kind: 'item', itemId: SEED, qty: 3 }));
            const deliver = doorThat({ applied: true, kind: 'item', itemId: SEED, toBag: 3, toStorage: 0 });
            await open({ items: [vaultItem(1, SEED, 5)] }, { withdrawItem }, true, withdrawalsStub({ deliver }));
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm');

            await pressCell(0);
            // Enter on the tile: focus on How many, one copy (storage's start).
            const qty = qtyField()!;
            expect(document.activeElement).toBe(qty);
            expect(qty.getAttribute('aria-label')).toBe(enText('story.market.list.qty.label'));
            expect(qty.hasAttribute('data-pmd-arrow-owner')).toBe(true);
            expect(valueOf(qty)).toBe(1);
            expect(qty.getAttribute('aria-valuemin')).toBe('1');
            expect(qty.getAttribute('aria-valuemax')).toBe('5');
            expect(qty.getAttribute('aria-valuetext')).toBe(say('story.market.list.qty.valuetext', { count: 1, max: 5 }));
            await press(qty, 'ArrowDown');
            expect(valueOf(qtyField())).toBe(1);
            await press(qtyField()!, 'ArrowUp');
            expect(valueOf(qtyField())).toBe(2);
            await press(qtyField()!, 'PageUp');
            expect(valueOf(qtyField())).toBe(5);
            await press(qtyField()!, 'ArrowUp');
            expect(valueOf(qtyField())).toBe(5);
            await press(qtyField()!, 'Home');
            expect(valueOf(qtyField())).toBe(1);
            await press(qtyField()!, 'End');
            expect(valueOf(qtyField())).toBe(5);
            await press(qtyField()!, 'ArrowDown');
            await press(qtyField()!, 'ArrowDown');
            expect(valueOf(qtyField())).toBe(3);
            // The middle button follows the number; one and all do not move.
            expect(move('some')!.textContent!.trim()).toBe(say('story.market.vault.withdraw.item.some', { count: 3 }));
            expect(move('all')!.textContent!.trim()).toBe(say('story.market.vault.withdraw.item.all', { count: 5 }));

            // Enter: on to Withdraw ×3; a second, deliberate press withdraws.
            await press(qtyField()!, 'Enter');
            expect(document.activeElement).toBe(move('some'));
            pressActivationKey(move('some')!, 'Enter');
            await settle();

            expect(confirm).toHaveBeenCalledTimes(1);
            expect(withdrawItem).toHaveBeenCalledWith(SEED, 3);
            expect(deliver).toHaveBeenCalledTimes(1);
            expect(notice()).toBe(say('story.market.withdraw.ok.item', { good: 'Reviver Seed ×3' }));
            // Focus back on the tile the withdrawal came from.
            expect(document.activeElement).toBe(cells()[0]);
        });

        it('withdraws one, or all, in one press from their own buttons', async () => {
            const withdrawItem = vi.fn().mockResolvedValue(null);
            await open({ items: [vaultItem(1, SEED, 5)] }, { withdrawItem });
            move('one')!.click();
            await settle();
            expect(withdrawItem).toHaveBeenLastCalledWith(SEED, 1);
            move('all')!.click();
            await settle();
            expect(withdrawItem).toHaveBeenLastCalledWith(SEED, 5);
        });

        it('stops How many at the cap one withdrawal may carry', async () => {
            const withdrawItem = vi.fn().mockResolvedValue(null);
            const big = MARKET_CONFIG.maxListingQty + 20;
            await open({ items: [vaultItem(1, 'oran_berry', big)] }, { withdrawItem });
            await pressCell(0);
            await press(qtyField()!, 'End');
            expect(valueOf(qtyField())).toBe(MARKET_CONFIG.maxListingQty);
            expect(qtyField()!.getAttribute('aria-valuemax')).toBe(String(MARKET_CONFIG.maxListingQty));
            expect(panelSub()).toContain(say('story.market.vault.detail.cap', { max: MARKET_CONFIG.maxListingQty }));
            move('all')!.click();
            await settle();
            expect(withdrawItem).toHaveBeenCalledWith('oran_berry', MARKET_CONFIG.maxListingQty);
        });

        it('steps an item by its big step on PageUp and PageDown', async () => {
            await open({ items: [vaultItem(1, 'oran_berry', 40)] });
            await pressCell(0);
            await press(qtyField()!, 'PageUp');
            expect(valueOf(qtyField())).toBe(1 + MARKET.withdrawQtyBigStep);
            await press(qtyField()!, 'PageDown');
            expect(valueOf(qtyField())).toBe(1);
        });

        it('starts the wallet at all of it, bounded by the most one withdrawal carries', async () => {
            const withdrawPoke = vi.fn().mockResolvedValue(null);
            const rich = MARKET_CONFIG.maxPrice + 5000;
            await open({ wallet: rich }, { withdrawPoke });
            await pressCell(0);
            const field = qtyField()!;
            expect(document.activeElement).toBe(field);
            expect(field.getAttribute('aria-label')).toBe(enText('story.market.vault.poke.label'));
            expect(valueOf(field)).toBe(MARKET_CONFIG.maxPrice);
            expect(field.getAttribute('aria-valuemax')).toBe(String(MARKET_CONFIG.maxPrice));
            expect(field.getAttribute('aria-valuetext')).toBe(
                say('story.market.vault.poke.valuetext', { value: MARKET_CONFIG.maxPrice, max: MARKET_CONFIG.maxPrice }),
            );
            await press(field, 'PageDown');
            expect(valueOf(qtyField())).toBe(MARKET_CONFIG.maxPrice - MARKET.withdrawPokeBigStep);
            await press(qtyField()!, 'Home');
            expect(valueOf(qtyField())).toBe(1);
            move('some')!.click();
            await settle();
            expect(withdrawPoke).toHaveBeenLastCalledWith(1);
        });

        it('corrects a typed amount of Poké out loud, never silently', async () => {
            const withdrawPoke = vi.fn().mockResolvedValue(null);
            await open({ wallet: 250 }, { withdrawPoke });
            await pressCell(0);
            const field = element.querySelector<HTMLInputElement>('.moves lib-game-stepper.poke input[role="spinbutton"]')!;
            field.value = '9000';
            field.dispatchEvent(new Event('input'));
            await settle();
            await press(field, 'Enter');
            expect(valueOf(qtyField())).toBe(250);
            const note = element.querySelector(`#${qtyField()!.getAttribute('aria-describedby')}`)!;
            expect(note.getAttribute('role')).toBe('status');
            expect(note.textContent!.trim()).toBe(
                say('story.market.vault.poke.correct.above', { value: 250, min: 1, max: 250 }),
            );
            // Enter still goes on to Withdraw ×n, with the corrected number.
            expect(document.activeElement).toBe(move('some'));
            const typed = element.querySelector<HTMLInputElement>('.moves lib-game-stepper.poke input[role="spinbutton"]')!;
            typed.value = '120';
            typed.dispatchEvent(new Event('input'));
            await settle();
            await press(typed, 'Enter');
            move('some')!.click();
            await settle();
            expect(withdrawPoke).toHaveBeenLastCalledWith(120);
        });

        it('gives each good its own number: a new tile starts afresh', async () => {
            await open({ items: [vaultItem(1, SEED, 5), vaultItem(2, 'oran_berry', 4)] });
            await pressCell(0);
            await press(qtyField()!, 'End');
            expect(valueOf(qtyField())).toBe(5);
            await pressCell(1);
            expect(valueOf(qtyField())).toBe(1);
            expect(qtyField()!.getAttribute('aria-valuemax')).toBe('4');
        });

        it('goes back to the tile on Escape from the pane', async () => {
            await open({ items: [vaultItem(1, SEED, 5)] });
            await pressCell(0);
            expect(document.activeElement).toBe(qtyField());
            await press(qtyField()!, 'Escape');
            expect(document.activeElement).toBe(cells()[0]);
        });
    });

    describe('the confirmation', () => {
        it('restates how many and where they go, and that they cannot go back in', async () => {
            const withdrawItem = vi.fn();
            await open({ items: [vaultItem(1, SEED, 5)] }, { withdrawItem }, false);
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm');
            await pressCell(0);
            await press(qtyField()!, 'ArrowUp');
            move('some')!.click();
            await settle();
            const options = confirm.mock.calls[0][0];
            expect(options.defaultTo).toBe('cancel');
            expect(options.title).toBe(enText('story.market.withdraw.confirm.title'));
            expect(options.body).toBe(
                say('story.market.vault.confirm.body', {
                    good: 'Reviver Seed ×2',
                    lands: enText('story.market.vault.lands.item'),
                }),
            );
            expect(options.body).toContain('Reviver Seed ×2');
            expect(options.body).toContain('bag');
            expect(options.body).toContain('cannot go back in');
            // Not now: nothing leaves the vault.
            expect(withdrawItem).not.toHaveBeenCalled();
        });

        it.each([
            { name: 'a Pokémon', vault: { pokemon: pokemon(EEVEE) }, good: 'eevee Lv12', lands: 'story.market.vault.lands.pokemon' },
            { name: 'Poké', vault: { wallet: 250 }, good: '250 Poké', lands: 'story.market.vault.lands.poke' },
        ])('names where $name lands', async ({ vault, good, lands: landsKey }) => {
            await open(vault, {}, false);
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm');
            (move('some') ?? move('one'))!.click();
            await settle();
            expect(confirm.mock.calls[0][0].body).toBe(
                say('story.market.vault.confirm.body', { good, lands: enText(landsKey) }),
            );
        });
    });

    describe('the step header', () => {
        it('gives the good from the Post vault and gets it into the bag, with Pelipper', async () => {
            await open({ items: [vaultItem(1, SEED, 5)] });
            const expected = (qty: number) => ({
                give: [
                    { kind: 'item', itemId: SEED, qty },
                    { kind: 'count', label: enText('story.market.summary.fromVault') },
                ],
                get: [
                    { kind: 'item', itemId: SEED, qty },
                    { kind: 'count', label: enText('story.market.summary.intoBag') },
                ],
                with: enText('story.market.summary.pelipper'),
                status: { text: enText('story.market.summary.review'), tone: 'waiting' },
            });
            expect(store().summary()).toEqual(expected(1));
            await pressCell(0);
            await press(qtyField()!, 'ArrowUp');
            expect(store().summary()).toEqual(expected(2));
            const header = element.querySelector('.tab-panel app-pmd-trade-summary')!;
            expect(header.querySelector('[data-field="with"]')!.textContent).toContain('Pelipper');
        });

        it.each([
            { name: 'a Pokémon', vault: { pokemon: pokemon(PICHU) }, line: { kind: 'pokemon', species: 'pichu', level: null, portrait: speciesPortrait('pichu') }, into: 'story.market.summary.intoStorage' },
            { name: 'the wallet', vault: { wallet: 250 }, line: { kind: 'poke', amount: 250 }, into: 'story.market.summary.intoBank' },
        ])('says where $name goes', async ({ vault, line, into }) => {
            await open(vault);
            const summary = store().summary()!;
            expect(summary.give).toEqual([line, { kind: 'count', label: enText('story.market.summary.fromVault') }]);
            expect(summary.get).toEqual([line, { kind: 'count', label: enText(into) }]);
        });

        it('says Not withdrawn when the Post refuses, until the number changes', async () => {
            await open({ items: [vaultItem(1, SEED, 5)] }, { withdrawItem: vi.fn().mockResolvedValue(null) });
            move('one')!.click();
            await settle();
            expect(store().summary()!.status).toEqual({ text: enText('story.market.summary.notWithdrawn'), tone: 'refused' });
            await pressCell(0);
            await press(qtyField()!, 'ArrowUp');
            expect(store().summary()!.status).toEqual({ text: enText('story.market.summary.review'), tone: 'waiting' });
        });

        it('says Withdrawn when the goods landed and the vault still holds more', async () => {
            await open(
                { items: [vaultItem(1, SEED, 5)] },
                { withdrawItem: vi.fn().mockResolvedValue(claimed({ kind: 'item', itemId: SEED, qty: 1 })) },
            );
            move('one')!.click();
            await settle();
            expect(store().summary()!.status).toEqual({ text: enText('story.market.summary.withdrawn'), tone: 'done' });
        });

        it('is gone once the player leaves the counter', async () => {
            await open({ items: [vaultItem(1, SEED, 5)] });
            expect(store().summary()).not.toBeNull();
            tab(element, 'market').click();
            await settle();
            expect(store().summary()).toBeNull();
        });
    });

    describe('every outcome is said (doc 24 §3.5)', () => {
        const seedClaim = claimed({ kind: 'item', itemId: SEED, qty: 2 });
        const eeveeClaim = claimed({ kind: 'pokemon', pokemon: EEVEE as never });
        const pokeClaim = claimed({ kind: 'poke', poke: 250 });

        async function withdrawWith(
            vault: Partial<VaultResponse>,
            market: Partial<Record<string, unknown>>,
            deliver: ReturnType<typeof doorThat>,
        ): Promise<string> {
            await open(vault, market, true, withdrawalsStub({ deliver }));
            // The seed's pane: How many up to two, then Withdraw ×2; anything else, its first Withdraw.
            if (vault.items?.length) {
                await pressCell(0);
                await press(qtyField()!, 'ArrowUp');
                move('some')!.click();
            } else {
                (move('all') ?? move('one'))!.click();
            }
            await settle();
            return notice();
        }

        it('an item in the bag', async () => {
            const deliver = doorThat({ applied: true, kind: 'item', itemId: SEED, toBag: 2, toStorage: 0 });
            const line = await withdrawWith({ items: [vaultItem(1, SEED, 5)] }, { withdrawItem: async () => seedClaim }, deliver);
            expect(deliver).toHaveBeenCalledWith(seedClaim);
            expect(line).toBe(say('story.market.withdraw.ok.item', { good: 'Reviver Seed ×2' }));
        });

        it('an item that overflowed into Kangaskhan storage', async () => {
            const deliver = doorThat({ applied: true, kind: 'item', itemId: SEED, toBag: 1, toStorage: 1 });
            const line = await withdrawWith({ items: [vaultItem(1, SEED, 5)] }, { withdrawItem: async () => seedClaim }, deliver);
            expect(line).toBe(say('story.market.withdraw.ok.item-storage', { good: 'Reviver Seed ×2' }));
        });

        it('a Pokémon on the team', async () => {
            const withdrawPokemon = vi.fn().mockResolvedValue(eeveeClaim);
            const deliver = doorThat({ applied: true, kind: 'pokemon', rosterId: 'r1' });
            const line = await withdrawWith({ pokemon: pokemon(EEVEE) }, { withdrawPokemon }, deliver);
            expect(withdrawPokemon).toHaveBeenCalledWith(EEVEE_ID);
            expect(line).toBe(say('story.market.withdraw.ok.pokemon', { good: 'eevee Lv12' }));
        });

        it('a Pokémon the full roster has no place for waits with Pelipper (doc 93 §5.3)', async () => {
            const deliver = doorThat({ applied: false, reason: 'roster-full' }, null);
            const line = await withdrawWith({ pokemon: pokemon(EEVEE) }, { withdrawPokemon: async () => eeveeClaim }, deliver);
            expect(line).toBe(
                say('story.market.withdraw.roster-full', { good: 'eevee Lv12', cap: BALANCE.rosterCap.toLocaleString() }),
            );
        });

        it('Poké in the bank', async () => {
            const withdrawPoke = vi.fn().mockResolvedValue(pokeClaim);
            const deliver = doorThat({ applied: true, kind: 'poke', amount: 250, bankMoney: 250 });
            const line = await withdrawWith({ wallet: 250 }, { withdrawPoke }, deliver);
            expect(withdrawPoke).toHaveBeenCalledWith(250);
            expect(line).toBe(say('story.market.withdraw.ok.poke', { amount: 250 }));
        });

        it.each([
            { reason: 'duplicate', key: 'story.market.withdraw.duplicate' },
            { reason: 'poke-gated', key: 'story.market.withdraw.gated' },
            { reason: 'unsupported-item', key: 'story.market.withdraw.unsupported' },
        ] as const)('$reason', async ({ reason, key }) => {
            const deliver = doorThat({ applied: false, reason }, reason === 'duplicate' ? { acked: true } : null);
            const line = await withdrawWith({ wallet: 250 }, { withdrawPoke: async () => pokeClaim }, deliver);
            expect(line).toBe(enText(key));
        });

        it('a coded ack refusal AFTER the goods landed, never instead of it', async () => {
            const deliver = doorThat(
                { applied: true, kind: 'poke', amount: 250, bankMoney: 250 },
                { acked: false, refusal: { status: 404, code: 'withdrawal-gone', raw: 'withdrawal-gone' } },
            );
            const line = await withdrawWith({ wallet: 250 }, { withdrawPoke: async () => pokeClaim }, deliver);
            expect(line).toBe(
                `${say('story.market.withdraw.ok.poke', { amount: 250 })} ${enText('story.market.refusal.withdrawal-gone')}`,
            );
        });

        it('keeps quiet about an ack that simply never came back: recovery finishes it', async () => {
            const deliver = doorThat({ applied: true, kind: 'poke', amount: 250, bankMoney: 250 }, { acked: false, refusal: null });
            const line = await withdrawWith({ wallet: 250 }, { withdrawPoke: async () => pokeClaim }, deliver);
            expect(line).toBe(say('story.market.withdraw.ok.poke', { amount: 250 }));
        });

        it('a refused claim quotes the Post’s own line, and the door is never opened', async () => {
            const deliver = doorThat({ applied: true, kind: 'poke', amount: 250, bankMoney: 250 });
            const line = await withdrawWith(
                { wallet: 250 },
                {
                    withdrawPoke: async () => null,
                    refusal: signal({ status: 400, code: 'insufficient-wallet', raw: 'insufficient-wallet' }),
                },
                deliver,
            );
            expect(line).toBe(enText('story.market.refusal.insufficient-wallet'));
            expect(deliver).not.toHaveBeenCalled();
        });

        it('a refused claim with nothing to quote keeps the counter’s own line', async () => {
            const deliver = doorThat({ applied: true, kind: 'poke', amount: 250, bankMoney: 250 });
            const line = await withdrawWith({ wallet: 250 }, { withdrawPoke: async () => null }, deliver);
            expect(line).toBe(enText('story.market.withdraw.fail'));
        });

        it('a delivery an earlier visit never finished, as the Post opens', async () => {
            const recover = async (): Promise<WithdrawalDelivery[]> => [
                {
                    withdrawal: seedClaim,
                    outcome: { applied: true, kind: 'item', itemId: SEED, toBag: 2, toStorage: 0 },
                    ack: { acked: true },
                },
            ];
            fixture = await render(marketStub({ signedIn: true }), true, withdrawalsStub({ recover }));
            element = fixture.nativeElement as HTMLElement;
            await settle();
            expect(notice()).toBe(say('story.market.withdraw.recovered', { goods: 'Reviver Seed ×2' }));
        });
    });

    describe('guards', () => {
        it('a guest gets the sign-in state, and the vault is never read', async () => {
            const vault = vi.fn();
            const withdrawPoke = vi.fn();
            fixture = await render(marketStub({ vault, withdrawPoke }));
            element = fixture.nativeElement as HTMLElement;
            tab(element, 'vault').click();
            await settle();
            expect(element.querySelector('.tab-panel .guest')).not.toBeNull();
            expect(element.querySelector('app-trade-post-vault-counter')).toBeNull();
            expect(element.querySelector('lib-game-stepper')).toBeNull();
            expect(vault).not.toHaveBeenCalled();
            expect(withdrawPoke).not.toHaveBeenCalled();
            expect(store().summary()).toBeNull();
        });

        it('a frozen account may still withdraw what is its own', async () => {
            const withdrawPoke = vi.fn().mockResolvedValue(claimed({ kind: 'poke', poke: 250 }));
            await open({ wallet: 250, frozen: true }, { withdrawPoke });
            expect(element.querySelector('.head .frozen[role="note"]')!.textContent!.trim()).toBe(
                enText('story.market.vault.frozen'),
            );
            expect(store().frozen()).toBe(true);
            expect(store().summary()!.status.tone).toBe('waiting');
            for (const button of moves()) expect(button.disabled).toBe(false);
            move('all')!.click();
            await settle();
            expect(withdrawPoke).toHaveBeenCalledWith(250);
            expect(notice()).toBe(say('story.market.withdraw.ok.poke', { amount: 250 }));
        });

        it('a second press while a withdrawal is landing waits for it', async () => {
            let finish!: (value: Withdrawal | null) => void;
            const withdrawPoke = vi.fn(() => new Promise<Withdrawal | null>(resolve => (finish = resolve)));
            await open({ wallet: 250 }, { withdrawPoke });
            move('all')!.click();
            await settle();
            move('all')!.click();
            await settle();
            expect(withdrawPoke).toHaveBeenCalledTimes(1);
            finish(null);
            await settle();
        });
    });
});
