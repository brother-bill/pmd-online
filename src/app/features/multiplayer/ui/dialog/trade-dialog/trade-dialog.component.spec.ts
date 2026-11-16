import { signal } from '@angular/core';
import type { WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import type { ComponentFixture } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { TradeDialogComponent } from './trade-dialog.component';
import type { TradeBagStack, TradeDialogActions, TradeDialogData } from './trade-dialog.component';
import { FakeMediaMatcher } from '../../../../../../testing/fake-media-matcher';
import { WATERING_CAN_ID } from '../../../../../shared/config/item-registry';
import { stackCapFor } from '../../../../../shared/lib/items/item-stacking';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { TradeView } from '../../../lib/trade/trade-machine';

/**
 * The trade table (doc 54 §6.3, TR-3), driven the way TR-5 will drive it:
 * one `TradeView` signal, one bag signal and a spy for every action. The
 * translate stub echoes the key with its params, so an assertion reads
 * which sentence was chosen and what went into it.
 */
const BAG: TradeBagStack[] = [
    { itemId: 'oran_berry', qty: 12, stickyQty: 2 },
    // A tool: never tradeable (doc 54 §2).
    { itemId: WATERING_CAN_ID, qty: 1, stickyQty: 0 },
    // Every copy stuck.
    { itemId: 'apple_red', qty: 3, stickyQty: 3 },
];

function view(over: Partial<TradeView> = {}): TradeView {
    return {
        id: 'AAAAAAAAAAAAAAAAAAAAAA',
        role: 'requester',
        phase: 'open',
        peer: { name: 'Teddiursa', species: 'teddiursa' },
        mine: [['oran_berry', 4]],
        theirs: [['apple_red', 3]],
        myReady: false,
        theirReady: false,
        canEdit: true,
        canCancel: true,
        handingOver: false,
        readyDeadline: null,
        lastChange: null,
        ...over,
    };
}

function echo(key: string, params?: Record<string, unknown>): string {
    return params ? `${key} ${JSON.stringify(params)}` : key;
}

describe('TradeDialogComponent', () => {
    let tradeView: WritableSignal<TradeView>;
    let bag: WritableSignal<readonly TradeBagStack[]>;
    let actions: { [K in keyof TradeDialogActions]: Mock<TradeDialogActions[K]> };
    let fixture: ComponentFixture<TradeDialogComponent>;
    let el: HTMLElement;

    beforeEach(async () => {
        tradeView = signal(view());
        bag = signal(BAG);
        actions = {
            setOffer: vi.fn<TradeDialogActions['setOffer']>(),
            toggleReady: vi.fn<TradeDialogActions['toggleReady']>(),
            cancel: vi.fn<TradeDialogActions['cancel']>(),
            done: vi.fn<TradeDialogActions['done']>(),
        };
        const data: TradeDialogData = { view: tradeView, bag, actions };
        await TestBed.configureTestingModule({
            imports: [TradeDialogComponent],
            providers: [
                new FakeMediaMatcher().provider(),
                { provide: DIALOG_DATA, useValue: data },
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: TranslateService, useValue: { instant: echo } },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(TradeDialogComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        el = fixture.nativeElement as HTMLElement;
    });

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    function bagButtons(): HTMLButtonElement[] {
        return [...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')];
    }

    function liveText(): string {
        return el.querySelector('.live[role="status"]')?.textContent?.trim() ?? '';
    }

    it('walks bag → my offer → their offer → Ready → Cancel, one stop each', () => {
        const stops = [...el.querySelectorAll<HTMLElement>('button, [tabindex], li')]
            .filter(node => node.tabIndex >= 0 && !(node as HTMLButtonElement).disabled)
            .filter(node => node.closest('[aria-hidden="true"], [inert]') === null);
        const names = stops.map(node => {
            if (node.closest('.grid')) return 'bag';
            if (node.closest('.offer')) return 'mine';
            if (node.closest('.their-pane')) return 'theirs';
            if (node.classList.contains('ready')) return 'ready';
            if (node.classList.contains('cancel')) return 'cancel';
            return node.className || node.tagName;
        });
        // The rails' chevrons may sit between lists (they go inert on one
        // page); what matters is the order of the things a player acts on.
        const order = names.filter(name => ['bag', 'mine', 'theirs', 'ready', 'cancel'].includes(name));
        expect(order).toEqual(['bag', 'mine', 'theirs', 'ready', 'cancel']);
    });

    it('dims the untradeable and the all-stuck stacks, and says why on focus', async () => {
        const [berry, can, apple] = bagButtons();
        expect(berry.getAttribute('aria-disabled')).toBeNull();
        expect(can.getAttribute('aria-disabled')).toBe('true');
        expect(apple.getAttribute('aria-disabled')).toBe('true');
        expect(can.classList).toContain('dimmed');

        // Focusable all the same, and the reason is in the label…
        expect(can.disabled).toBe(false);
        expect(can.getAttribute('aria-label')).toContain('story.trade.reason.untradeable');
        expect(apple.getAttribute('aria-label')).toContain('story.trade.reason.sticky');
        // …and in the info line once the cursor is on it.
        can.dispatchEvent(new FocusEvent('focus'));
        await settle();
        expect(el.querySelector('.info')!.textContent).toContain('story.trade.reason.untradeable');
        apple.dispatchEvent(new FocusEvent('focus'));
        await settle();
        expect(el.querySelector('.info')!.textContent).toContain('story.trade.reason.sticky');

        // A press on a dimmed stack picks nothing.
        can.click();
        await settle();
        expect(el.querySelector('.panel')).toBeNull();
        expect(actions.setOffer).not.toHaveBeenCalled();
    });

    it('bounds the quantity spinbutton to the loose copies', async () => {
        bagButtons()[0].click();
        await settle();
        const spin = el.querySelector<HTMLElement>('[role="spinbutton"]')!;
        // 12 in the bag, 2 stuck; the 4 already on the table is where it starts.
        expect(spin.getAttribute('aria-valuemin')).toBe('1');
        expect(spin.getAttribute('aria-valuemax')).toBe('10');
        expect(spin.getAttribute('aria-valuenow')).toBe('4');

        const key = async (k: string): Promise<void> => {
            spin.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
            await settle();
        };
        await key('End');
        expect(spin.getAttribute('aria-valuenow')).toBe('10');
        await key('ArrowUp');
        expect(spin.getAttribute('aria-valuenow')).toBe('10');
        await key('Home');
        expect(spin.getAttribute('aria-valuenow')).toBe('1');
        await key('ArrowDown');
        expect(spin.getAttribute('aria-valuenow')).toBe('1');
        const less = el.querySelector<HTMLButtonElement>('.qty-step')!;
        expect(less.getAttribute('aria-disabled')).toBe('true');
        expect(less.disabled).toBe(false);

        await key('ArrowUp');
        await key('Enter');
        expect(actions.setOffer).toHaveBeenCalledWith([['oran_berry', 2]]);
    });

    it('never offers more than the receiver parses for one row', async () => {
        const cap = stackCapFor('oran_berry') * BALANCE.trade.maxRows;
        bag.set([{ itemId: 'oran_berry', qty: cap + 50, stickyQty: 0 }]);
        tradeView.set(view({ mine: [] }));
        await settle();
        bagButtons()[0].click();
        await settle();
        expect(el.querySelector('[role="spinbutton"]')!.getAttribute('aria-valuemax')).toBe(String(cap));
    });

    it('removes a row from my side', async () => {
        el.querySelector<HTMLButtonElement>('.offer .remove')!.click();
        expect(actions.setOffer).toHaveBeenCalledWith([]);
    });

    it('stops at maxRows kinds and says so', async () => {
        const full = Array.from({ length: BALANCE.trade.maxRows }, (_, i) => [`x${i}`, 1] as const);
        tradeView.set(view({ mine: full }));
        await settle();
        bagButtons()[0].click();
        await settle();
        expect(el.querySelector('.panel')).toBeNull();
        expect(el.querySelector('.info')!.textContent).toContain('story.trade.notice.full');
    });

    it('is a Ready toggle that says its state with aria-pressed', async () => {
        const ready = el.querySelector<HTMLButtonElement>('.ready')!;
        expect(ready.getAttribute('aria-pressed')).toBe('false');
        ready.click();
        expect(actions.toggleReady).toHaveBeenCalledTimes(1);

        tradeView.set(view({ myReady: true }));
        await settle();
        expect(el.querySelector('.ready')!.getAttribute('aria-pressed')).toBe('true');
        // The name stays "Ready"; only the pressed state changes.
        expect(el.querySelector('.ready')!.textContent!.trim()).toBe('story.trade.ready');

        // Nothing on either side: Ready refuses, but keeps its focus.
        tradeView.set(view({ mine: [], theirs: [] }));
        await settle();
        const bare = el.querySelector<HTMLButtonElement>('.ready')!;
        expect(bare.getAttribute('aria-disabled')).toBe('true');
        bare.click();
        expect(actions.toggleReady).toHaveBeenCalledTimes(1);
    });

    it('announces a partner offer change in the polite live region', async () => {
        const region = el.querySelector('.live[role="status"]')!;
        expect(region.getAttribute('aria-live')).toBe('polite');
        tradeView.set(view({
            theirs: [['apple_red', 3], ['oran_berry', 2]],
            lastChange: {
                seq: 4,
                change: {
                    c: 'theirOffer',
                    delta: [{ itemId: 'oran_berry', from: 0, to: 2 }],
                    clearedReady: true,
                },
            },
        }));
        await settle();
        const text = liveText();
        expect(text).toContain('story.trade.live.added');
        expect(text).toContain('"name":"Teddiursa"');
        expect(text).toContain('"count":2');
        expect(text).toContain('"item":"Oran Berry"');
        expect(text).toContain('story.trade.live.theirChangeClearedReady');
    });

    it('announces Ready changes, my changed offer and the result', async () => {
        tradeView.set(view({ theirReady: true, lastChange: { seq: 1, change: { c: 'theirReady' } } }));
        await settle();
        expect(liveText()).toContain('story.trade.live.theirReady');

        tradeView.set(view({ lastChange: { seq: 2, change: { c: 'readyCleared' } } }));
        await settle();
        expect(liveText()).toBe('story.trade.live.readyCleared');

        tradeView.set(view({
            phase: 'done', canEdit: false, canCancel: false, myReady: true, theirReady: true,
            lastChange: { seq: 3, change: { c: 'phase', phase: 'done' } },
        }));
        await settle();
        expect(liveText()).toBe('story.trade.result.done');
    });

    it('hides Cancel once the hand-over starts, and offers Done when it settles', async () => {
        expect(el.querySelector('.cancel')).not.toBeNull();
        el.querySelector<HTMLButtonElement>('.cancel')!.click();
        expect(actions.cancel).toHaveBeenCalledTimes(1);

        tradeView.set(view({
            phase: 'escrowed', canEdit: false, canCancel: false, handingOver: true,
            myReady: true, theirReady: true,
        }));
        await settle();
        expect(el.querySelector('.cancel')).toBeNull();
        expect(el.querySelector('.ready')).toBeNull();
        expect(el.querySelector('.done')).toBeNull();
        expect(el.querySelector('.state')!.textContent).toContain('story.trade.state.handingOver');

        tradeView.set(view({
            phase: 'done', canEdit: false, canCancel: false, myReady: true, theirReady: true,
        }));
        await settle();
        expect(el.querySelector('.cancel')).toBeNull();
        const done = el.querySelector<HTMLButtonElement>('.done')!;
        done.click();
        expect(actions.done).toHaveBeenCalledTimes(1);
    });

    it('locks my side while I cannot edit', async () => {
        tradeView.set(view({ phase: 'asking', canEdit: false }));
        await settle();
        bagButtons()[0].click();
        await settle();
        expect(el.querySelector('.panel')).toBeNull();
        el.querySelector<HTMLButtonElement>('.offer .remove')!.click();
        expect(actions.setOffer).not.toHaveBeenCalled();
        expect(el.querySelector('.ready')!.getAttribute('aria-disabled')).toBe('true');
    });
});
