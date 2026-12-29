import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { describeItem, tmItemId } from '../../../../../shared/config/item-registry';
import type { RescueThanksGift } from '@singularity/pmd-contracts';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import type { RescueThanksSendOutcome } from '../../../services/rescue-thanks.service';
import {
    RescueRewardDialogComponent,
    type RescueRewardData,
    type RescueRewardResult,
} from './rescue-reward-dialog.component';
import { enText } from '../../../../../../testing/en-pack';
import { esInstant } from '../../../../../../testing/es-pack';

/**
 * The thank-you picker, opened through the REAL DialogService and
 * LibGamepadService (the partner pick's reasons: the arrows and the d-pad
 * both reach the grid through the dialog layer), against the real en.json.
 */

function lookup(key: string, params?: Record<string, unknown>): string {
    return enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`));
}

/** jsdom's offsetParent is always null, which the dialog walk filters by. */
function makeElementsVisible(): () => void {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
        configurable: true,
        get(this: HTMLElement) {
            return this.parentElement;
        },
    });
    return () => {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, 'offsetParent', descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)['offsetParent'];
    };
}

describe('RescueRewardDialogComponent', () => {
    let service: DialogService;
    let closed: RescueRewardResult | undefined | 'pending';
    let restoreVisibility: () => void;
    let send: ReturnType<typeof vi.fn<(gift: RescueThanksGift) => Promise<RescueThanksSendOutcome>>>;

    const tick = () => TestBed.inject(ApplicationRef).tick();
    /** Let the send promise settle, then render what it changed. */
    const settle = async () => {
        await Promise.resolve();
        await Promise.resolve();
        tick();
    };
    const pane = () => document.querySelector<HTMLElement>('cdk-dialog-container')!;
    const grid = () => pane().querySelector<HTMLElement>('[role="grid"]')!;
    const cells = () => [...pane().querySelectorAll<HTMLButtonElement>('.grid .icon')];
    const button = (text: string) =>
        [...pane().querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === text)!;
    const status = () => pane().querySelector('p.status')!.textContent?.trim();
    /** The buttons a player can reach: none inside the hidden (empty) grid pane. */
    const shown = () => [...pane().querySelectorAll<HTMLButtonElement>('button')].filter(b => !b.closest('[hidden]'));
    const active = () => document.activeElement as HTMLElement | null;

    function press(key: string): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        (active() ?? document.body).dispatchEvent(event);
        tick();
        return event;
    }

    /** Enter on a button is the browser's click, which jsdom does not make. */
    function pressEnter(): void {
        const target = active();
        if (!press('Enter').defaultPrevented) target?.click();
        tick();
    }

    function tap(padButton: Parameters<LibGamepadService['setVirtualButton']>[0]): void {
        const pad = TestBed.inject(LibGamepadService);
        pad.setVirtualButton(padButton, true);
        pad.setVirtualButton(padButton, false);
        tick();
    }

    function open(data: Partial<RescueRewardData> = {}): void {
        closed = 'pending';
        const ref = service.open<RescueRewardDialogComponent, RescueRewardData, RescueRewardResult>(
            RescueRewardDialogComponent,
            {
                data: {
                    rescuerName: 'Brave Charizard #4821',
                    options: [
                        { itemId: 'oran_berry', name: 'Oran Berry', count: 2 },
                        { itemId: 'apple_red', name: 'Apple', count: 1 },
                    ],
                    money: 500,
                    pokeCap: 1_000,
                    send,
                    ...data,
                },
                disableClose: true,
            },
        );
        ref.closed.subscribe(value => {
            closed = value;
        });
        tick();
    }

    function focusGrid(): void {
        (grid().querySelector('[tabindex="0"]') as HTMLElement).focus();
        tick();
    }

    beforeEach(() => {
        send = vi.fn(async (gift: RescueThanksGift): Promise<RescueThanksSendOutcome> => ({ kind: 'sent', gift }));
        TestBed.configureTestingModule({
            providers: [{ provide: TranslationService, useValue: { instant: lookup } }],
        });
        service = TestBed.inject(DialogService);
        restoreVisibility = makeElementsVisible();
    });

    afterEach(() => {
        service.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        restoreVisibility();
    });

    it('says what a TM’s move does while the cursor is on one (owner 2026-12-29)', () => {
        const tm = tmItemId('Flamethrower');
        open({ money: 0, options: [{ itemId: tm, name: 'TM Flamethrower', count: 1 }, { itemId: 'apple_red', name: 'Apple', count: 1 }] });
        focusGrid();
        const info = pane().querySelector('.info')!;
        expect(info.classList.contains('moves')).toBe(true);
        expect(info.querySelector('p')!.textContent).toBe(describeItem(tm));
        expect(info.querySelector('app-move-box')!.getAttribute('data-move')).toBe('Flamethrower');
        press('ArrowRight');
        expect(info.querySelector('p')!.textContent).toBe(describeItem('apple_red'));
        expect(info.querySelector('app-move-box')).toBeNull();
    });

    it('names the dialog, the grid and every choice', () => {
        open();
        expect(pane().getAttribute('aria-label')).toBe(lookup('story.rescue.thanks.title'));
        expect(pane().textContent).toContain(lookup('story.rescue.thanks.subtitle-named', { name: 'Brave Charizard #4821' }));
        expect(grid().getAttribute('aria-label')).toBe(lookup('story.rescue.thanks.choices'));
        expect(cells().map(cell => cell.getAttribute('aria-label'))).toEqual([
            'Poké: 500 in your purse, 0 in the bank',
            'Oran Berry: 2 in your bag, 0 in storage',
            'Apple: 1 in your bag, 0 in storage',
        ]);
        // One tab stop for the whole grid
        expect(grid().querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    });

    it('picks an item with the arrows and Enter, reads it back, and sends it', async () => {
        open();
        focusGrid();
        press('ArrowRight');
        expect(active()?.getAttribute('aria-label')).toBe('Oran Berry: 2 in your bag, 0 in storage');

        pressEnter();
        const sendButton = button('Send Oran Berry');
        expect(active()).toBe(sendButton);
        expect(cells()[1].getAttribute('aria-pressed')).toBe('true');

        pressEnter();
        await settle();
        expect(send).toHaveBeenCalledWith({ kind: 'item', itemId: 'oran_berry' });
        expect(status()).toBe(lookup('story.rescue.thanks.sent', { gift: 'Oran Berry' }));
        const done = button(lookup('story.rescue.thanks.done'));
        expect(active()).toBe(done);
        pressEnter();
        expect(closed).toBe('sent');
    });

    it('reads a Spanish item name in the cell, on the send button and in the answer, one icon per cell', async () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: TranslationService, useValue: { instant: esInstant } }] });
        service = TestBed.inject(DialogService);
        const name = esInstant('item_names.id.oran_berry');
        open({ options: [{ itemId: 'oran_berry', name, count: 2 }] });
        expect(cells()[1].getAttribute('aria-label')).toBe(esInstant('story.rescue.thanks.item-label', { item: name, bag: 2, storage: 0 }));
        expect(cells()[1].querySelectorAll('app-item-icon')).toHaveLength(1);

        cells()[1].click();
        tick();
        button(esInstant('story.rescue.thanks.send-item', { item: name })).click();
        await settle();
        expect(send).toHaveBeenCalledWith({ kind: 'item', itemId: 'oran_berry' });
        expect(status()).toBe(esInstant('story.rescue.thanks.sent', { gift: name }));
    });

    it('sends an amount of Poké, held to the cap and the purse', async () => {
        open({ money: 5_000 });
        focusGrid();
        pressEnter();
        const input = pane().querySelector<HTMLInputElement>('input[type="number"]')!;
        expect(active()).toBe(input);
        expect(input.max).toBe('1000');
        expect(pane().textContent).toContain(lookup('story.rescue.thanks.amount-label', { max: '1000' }));

        input.value = '1500';
        input.dispatchEvent(new Event('input'));
        tick();
        expect(input.getAttribute('aria-invalid')).toBe('true');
        expect(status()).toBe(lookup('story.rescue.thanks.amount-invalid', { max: '1000' }));
        button(lookup('story.rescue.thanks.send-poke', { amount: '1500' })).click();
        expect(send).not.toHaveBeenCalled();

        input.value = '250';
        input.dispatchEvent(new Event('input'));
        tick();
        button('Send 250 Poké').click();
        await settle();
        expect(send).toHaveBeenCalledWith({ kind: 'poke', amount: 250 });
        expect(status()).toBe(lookup('story.rescue.thanks.sent', { gift: '250 Poké' }));
    });

    it('says already-thanked, and ends with nothing taken', async () => {
        send.mockResolvedValue({ kind: 'refused', code: 'already-thanked' });
        open();
        cells()[1].click();
        tick();
        button('Send Oran Berry').click();
        await settle();
        expect(status()).toBe(lookup('story.rescue.thanks.refused.already-thanked'));
        expect(active()).toBe(button(lookup('story.rescue.thanks.done')));
        active()!.click();
        expect(closed).toBe('skipped');
    });

    it('says bad-gift and lets the player choose again', async () => {
        send.mockResolvedValueOnce({ kind: 'refused', code: 'bad-gift' });
        open();
        cells()[1].click();
        tick();
        button('Send Oran Berry').click();
        await settle();
        expect(status()).toBe(lookup('story.rescue.thanks.refused.bad-gift'));
        expect(grid().contains(active())).toBe(true);
        expect(cells().every(cell => cell.getAttribute('aria-pressed') === 'false')).toBe(true);
        expect(button(lookup('story.rescue.thanks.prompt')).getAttribute('aria-disabled')).toBe('true');

        cells()[2].click();
        tick();
        button('Send Apple').click();
        await settle();
        expect(send).toHaveBeenLastCalledWith({ kind: 'item', itemId: 'apple_red' });
        expect(closed).toBe('pending');
        expect(status()).toBe(lookup('story.rescue.thanks.sent', { gift: 'Apple' }));
    });

    it('says when the server could not be reached, and that the gift is kept', async () => {
        send.mockResolvedValue({ kind: 'unavailable' });
        open();
        cells()[1].click();
        tick();
        button('Send Oran Berry').click();
        await settle();
        expect(status()).toBe(lookup('story.rescue.thanks.unavailable'));
    });

    // Owner 2026-12-02: never an empty picker. Nothing anywhere to give is
    // a kind sentence and ONE button.
    it('with nothing to give, says so kindly and offers one button', () => {
        open({ money: 0, bank: 0, options: [] });
        expect(cells()).toHaveLength(0);
        expect(pane().querySelector<HTMLElement>('.pane')!.hidden).toBe(true);
        expect(pane().querySelector('p.nothing')?.textContent?.trim()).toBe(lookup('story.rescue.thanks.nothing'));
        const buttons = shown();
        expect(buttons.map(b => b.textContent?.trim())).toEqual([lookup('story.rescue.thanks.nothing-ok')]);
        buttons[0].click();
        expect(closed).toBe('skipped');
        expect(send).not.toHaveBeenCalled();
    });

    it('says what the SOS offer already sent, and still offers one more gift', () => {
        open({ offered: 'Joy Seed' });
        expect(pane().querySelector('p.offered')?.textContent?.trim()).toBe(lookup('story.rescue.thanks.offer-sent', { item: 'Joy Seed' }));
        expect(cells().length).toBeGreaterThan(0);
    });

    it('with only the offer sent and nothing else, names the offer and has one button', () => {
        open({ money: 0, options: [], offered: 'Joy Seed' });
        expect(pane().querySelector('p.nothing')?.textContent?.trim()).toBe(lookup('story.rescue.thanks.nothing-offered', { item: 'Joy Seed' }));
        expect(shown()).toHaveLength(1);
    });

    it('draws Poké from the purse and the bank together', () => {
        open({ money: 0, bank: 300, options: [] });
        expect(cells()).toHaveLength(1);
        expect(cells()[0].getAttribute('aria-label')).toBe('Poké: 0 in your purse, 300 in the bank');
    });

    it('names where an item is: the bag and storage', () => {
        open({ options: [{ itemId: 'max_elixir', name: 'Max Elixir', count: 3, bag: 1, storage: 2 }] });
        expect(cells()[1].getAttribute('aria-label')).toBe('Max Elixir: 1 in your bag, 2 in storage');
    });

    it('picks and sends with the d-pad and A', async () => {
        open();
        tap(LibGamepadButton.DPAD_DOWN);
        expect(active()?.getAttribute('aria-label')).toBe('Poké: 500 in your purse, 0 in the bank');
        tap(LibGamepadButton.DPAD_RIGHT);
        tap(LibGamepadButton.DPAD_RIGHT);
        expect(active()?.getAttribute('aria-label')).toBe('Apple: 1 in your bag, 0 in storage');
        tap(LibGamepadButton.A);
        expect(active()).toBe(button('Send Apple'));
        tap(LibGamepadButton.A);
        await settle();
        expect(send).toHaveBeenCalledWith({ kind: 'item', itemId: 'apple_red' });
    });
});
