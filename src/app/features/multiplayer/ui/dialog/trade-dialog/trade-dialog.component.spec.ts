import { signal } from '@angular/core';
import type { WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import type { Mock } from 'vitest';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { MissingTranslationHandler, TranslateModule, TranslateService } from '@ngx-translate/core';
import type { MissingTranslationHandlerParams } from '@ngx-translate/core';
import { pressActivationKey } from '@singularity/ngx-ui';
import { TradeDialogComponent } from './trade-dialog.component';
import type { TradeBagStack, TradeDialogActions, TradeDialogData } from './trade-dialog.component';
import { ES_PACK } from '../../../../../../testing/es-pack';
import { FakeMediaMatcher } from '../../../../../../testing/fake-media-matcher';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { TRADE_SUMMARY_ITEM_GLYPH } from '../../../../../shared/components/trade-summary/trade-summary.component';
import { WATERING_CAN_ID } from '../../../../../shared/config/item-registry';
import { stackCapFor } from '../../../../../shared/lib/items/item-stacking';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { TradeView } from '../../../lib/trade/trade-machine';
import { TRADE_FURNITURE, type TradePiece } from '../../../services/trade-furniture';

/**
 * The trade table (doc 54 §6.3, TR-3), driven the way TR-5 drives it: one
 * `TradeView` signal, one bag signal and a spy for every action. Every
 * string echoes its key with its params (the missing-translation handler,
 * so the dialog's `instant` and the summary's pipe say the same), so an
 * assertion reads which sentence was chosen and what went into it.
 *
 * There is no e2e for the table: it needs two paired boots, and the one
 * two-player e2e (`dojo-seal`) is the Dojo's.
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
        overLimit: null,
        furniture: 'yes',
        stop: null,
        lastChange: null,
        ...over,
    };
}

function echo(key: string, params?: object): string {
    return params ? `${key} ${JSON.stringify(params)}` : key;
}

class EchoMissing implements MissingTranslationHandler {
    handle(params: MissingTranslationHandlerParams): string {
        return echo(params.key, params.interpolateParams);
    }
}

describe('TradeDialogComponent', () => {
    let tradeView: WritableSignal<TradeView>;
    let bag: WritableSignal<readonly TradeBagStack[]>;
    let actions: { [K in keyof TradeDialogActions]: Mock<TradeDialogActions[K]> };
    let fixture: ComponentFixture<TradeDialogComponent>;
    let el: HTMLElement;
    /** The home's furniture that can be given; null until the packs' lists are there. */
    let pieces: WritableSignal<readonly TradePiece[] | null>;

    beforeEach(async () => {
        tradeView = signal(view());
        bag = signal(BAG);
        actions = {
            setOffer: vi.fn<TradeDialogActions['setOffer']>(),
            toggleReady: vi.fn<TradeDialogActions['toggleReady']>(),
            cancel: vi.fn<TradeDialogActions['cancel']>(),
            done: vi.fn<TradeDialogActions['done']>(),
        };
        pieces = signal([{ ware: '1/R1_Chair_1', name: 'Chair', free: 2 }, { ware: 'Wall/500', name: 'Wall look 9', free: 1 }]);
        const data: TradeDialogData = { view: tradeView, bag, actions };
        await TestBed.configureTestingModule({
            imports: [
                TradeDialogComponent,
                TranslateModule.forRoot({
                    missingTranslationHandler: { provide: MissingTranslationHandler, useClass: EchoMissing },
                }),
            ],
            providers: [
                new FakeMediaMatcher().provider(),
                {
                    provide: TRADE_FURNITURE,
                    useValue: { pieces, decorating: signal(false), name: (ware: string) => `name of ${ware}`, picture: (ware: string) => `https://packs/${ware}.webp` },
                },
                { provide: DIALOG_DATA, useValue: data },
                { provide: DialogRef, useValue: { close: vi.fn() } },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(TradeDialogComponent);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        fixture.detectChanges();
        await fixture.whenStable();
        el = fixture.nativeElement as HTMLElement;
    });

    afterEach(() => {
        el.remove();
    });

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    function tiles(): HTMLButtonElement[] {
        return [...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')];
    }

    function liveText(): string {
        return el.querySelector('.live[role="status"]')?.textContent?.trim() ?? '';
    }

    const text = (node: Element | null): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

    function paneTitle(): string {
        return text(el.querySelector('.panel-title'));
    }

    function spin(): HTMLElement | null {
        return el.querySelector<HTMLElement>('.panel-actions lib-game-stepper [role="spinbutton"]');
    }

    function press(target: Element, key: string): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        fixture.detectChanges();
        return event;
    }

    function status(): HTMLElement {
        return el.querySelector<HTMLElement>('app-pmd-trade-summary [data-field="status"] .status')!;
    }

    it('walks bag → the pane → their side → Ready → Cancel, one stop each', () => {
        const stops = [...el.querySelectorAll<HTMLElement>('button, [tabindex], li')]
            .filter(node => node.tabIndex >= 0 && !(node as HTMLButtonElement).disabled)
            .filter(node => node.closest('[aria-hidden="true"], [inert]') === null);
        const names = stops.map(node => {
            if (node.closest('.grid')) return 'bag';
            if (node.closest('.panel-actions')) return 'pane';
            if (node.closest('.their-pane')) return 'theirs';
            if (node.classList.contains('ready')) return 'ready';
            if (node.classList.contains('cancel')) return 'cancel';
            return node.className || node.tagName;
        });
        // The rails' chevrons may sit between lists (they go inert on one
        // page); what matters is the order of the things a player acts on.
        const order = names
            .filter(name => ['bag', 'pane', 'theirs', 'ready', 'cancel'].includes(name))
            .filter((name, i, all) => all[i - 1] !== name);
        expect(order).toEqual(['bag', 'pane', 'theirs', 'ready', 'cancel']);
        // The summary is a parking point for focus, never a stop.
        expect(el.querySelector<HTMLElement>('app-pmd-trade-summary')!.tabIndex).toBe(-1);
    });

    it('draws each stack as a named tile, with what is on the table under the name', () => {
        const [berry] = tiles();
        expect(text(berry.querySelector('.name'))).toBe('Oran Berry');
        expect(text(berry.querySelector('.qty'))).toBe('×12');
        expect(text(berry.querySelector('.detail'))).toBe('story.trade.mine.onTable {"count":4}');
        expect(berry.classList).toContain('offered');
        expect(berry.getAttribute('aria-label')).toContain('story.trade.mine.onTable {"count":4}');
        expect(berry.getAttribute('aria-label')).toContain('story.trade.mine.looseOnly {"count":10}');
    });

    it('falls back to a parcel glyph, never a question mark, when an icon fails', async () => {
        const icon = fixture.debugElement
            .queryAll(By.directive(ItemIconComponent))
            .find(node => (node.nativeElement as HTMLElement).closest('.grid') !== null)!;
        (icon.componentInstance as ItemIconComponent).failed.emit();
        await settle();
        const [berry] = tiles();
        expect(text(berry.querySelector('.art.glyph'))).toBe(TRADE_SUMMARY_ITEM_GLYPH);
        expect(el.querySelector('.grid')!.textContent).not.toContain('?');
    });

    it('marks the untradeable and the all-stuck stacks blocked, and gives the reason', async () => {
        const [berry, can, apple] = tiles();
        expect(berry.getAttribute('aria-disabled')).toBeNull();
        for (const tile of [can, apple]) {
            expect(tile.getAttribute('aria-disabled')).toBe('true');
            expect(tile.classList).toContain('blocked');
            // A marker as well as the dimming, never the dimming alone.
            expect(text(tile.querySelector('.mark'))).toBe('🔒');
            // Focusable all the same.
            expect(tile.disabled).toBe(false);
        }
        expect(can.getAttribute('aria-label')).toContain('story.trade.reason.untradeable');
        expect(text(can.querySelector('.detail'))).toBe('story.trade.mine.tile.untradeable');
        expect(apple.getAttribute('aria-label')).toContain('story.trade.reason.sticky');
        expect(text(apple.querySelector('.detail'))).toBe('story.trade.mine.tile.sticky');

        // The pane follows the cursor and says why, with nothing to press.
        can.focus();
        can.click();
        await settle();
        expect(paneTitle()).toBe('Watering Can');
        expect(text(el.querySelector('.panel-sub'))).toContain('story.trade.reason.untradeable');
        expect(spin()).toBeNull();
        expect(el.querySelector('.panel-actions .put')).toBeNull();
        expect(document.activeElement).toBe(can);
        expect(actions.setOffer).not.toHaveBeenCalled();

        apple.focus();
        await settle();
        expect(text(el.querySelector('.panel-sub'))).toContain('story.trade.reason.sticky');
    });

    it('walks the shelf by keyboard: arrows, Enter into the pane, the stepper, Put, Escape back', async () => {
        const [berry, can] = tiles();
        berry.focus();
        await settle();
        expect(paneTitle()).toBe('Oran Berry');

        // Arrows move the cursor, and the pane follows it.
        press(berry.closest('[role="gridcell"]')!, 'ArrowRight');
        await settle();
        expect(document.activeElement).toBe(can);
        expect(paneTitle()).toBe('Watering Can');
        press(can.closest('[role="gridcell"]')!, 'ArrowLeft');
        await settle();
        expect(document.activeElement).toBe(berry);
        expect(paneTitle()).toBe('Oran Berry');

        // Enter on a tile: into the pane, on the number.
        expect(pressActivationKey(berry, 'Enter')).toBe(true);
        await settle();
        await vi.waitFor(() => expect(document.activeElement).toBe(spin()));
        const number = spin()!;
        // 12 in the bag, 2 stuck; the 4 already on the table is where it starts.
        expect(number.getAttribute('aria-valuemin')).toBe('1');
        expect(number.getAttribute('aria-valuemax')).toBe('10');
        expect(number.getAttribute('aria-valuenow')).toBe('4');
        expect(number.hasAttribute('data-pmd-arrow-owner')).toBe(true);
        expect(number.getAttribute('aria-valuetext')).toBe('story.trade.qty.valuetext {"count":4,"max":10}');

        // The stepper's keys: Up/Down by one, PageUp/PageDown by ten, Home/End.
        press(number, 'ArrowUp');
        expect(spin()!.getAttribute('aria-valuenow')).toBe('5');
        press(number, 'End');
        expect(spin()!.getAttribute('aria-valuenow')).toBe('10');
        press(number, 'ArrowUp');
        expect(spin()!.getAttribute('aria-valuenow')).toBe('10');
        press(number, 'PageDown');
        expect(spin()!.getAttribute('aria-valuenow')).toBe('1');
        press(number, 'ArrowDown');
        expect(spin()!.getAttribute('aria-valuenow')).toBe('1');
        press(number, 'PageUp');
        expect(spin()!.getAttribute('aria-valuenow')).toBe('10');
        press(number, 'Home');
        expect(spin()!.getAttribute('aria-valuenow')).toBe('1');
        const less = el.querySelector<HTMLButtonElement>('.lib-game-stepper__step--decrease')!;
        expect(less.getAttribute('aria-disabled')).toBe('true');
        expect(less.disabled).toBe(false);

        // Enter on the number puts that many on the table, and focus goes
        // back to the tile.
        press(number, 'ArrowUp');
        press(number, 'ArrowUp');
        press(number, 'Enter');
        expect(actions.setOffer).toHaveBeenLastCalledWith([['oran_berry', 3]]);
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(document.activeElement).toBe(tiles()[0]);
        });

        // The session answers with the new table, and the number starts
        // from what is on it. The Put button does the same as Enter, from a
        // pointer or Tab.
        tradeView.set(view({ mine: [['oran_berry', 3]] }));
        await settle();
        expect(text(tiles()[0].querySelector('.detail'))).toBe('story.trade.mine.onTable {"count":3}');
        pressActivationKey(tiles()[0], 'Enter');
        await settle();
        expect(spin()!.getAttribute('aria-valuenow')).toBe('3');
        const put = el.querySelector<HTMLButtonElement>('.panel-actions .put')!;
        expect(text(put)).toBe('story.trade.pick.update');
        press(spin()!, 'ArrowDown');
        put.click();
        expect(actions.setOffer).toHaveBeenLastCalledWith([['oran_berry', 2]]);
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(document.activeElement).toBe(tiles()[0]);
        });

        // Escape in the pane comes back to the tile without closing the dialog.
        pressActivationKey(tiles()[0], 'Enter');
        await settle();
        await vi.waitFor(() => expect(document.activeElement).toBe(spin()));
        const reachedDocument = vi.fn();
        document.addEventListener('keydown', reachedDocument);
        const escape = press(spin()!, 'Escape');
        document.removeEventListener('keydown', reachedDocument);
        expect(escape.defaultPrevented).toBe(true);
        expect(reachedDocument).not.toHaveBeenCalled();
        expect(TestBed.inject(DialogRef).close).not.toHaveBeenCalled();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(document.activeElement).toBe(tiles()[0]);
        });
    });

    it('hands Left/Right on the number back to the dialog walk', async () => {
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus').mockImplementation(() => undefined);
        tiles()[0].click();
        await settle();
        press(spin()!, 'ArrowRight');
        press(spin()!, 'ArrowLeft');
        expect(walk.mock.calls).toEqual([[1], [-1]]);
        expect(spin()!.getAttribute('aria-valuenow')).toBe('4');
    });

    it('steps the amount by the big step on a trigger (the pane is a page owner)', async () => {
        tiles()[0].click();
        await settle();
        const moves = el.querySelector('.panel-actions .moves')!;
        expect(moves.hasAttribute('data-pmd-page-owner')).toBe(true);
    });

    it('never offers more than the receiver parses for one row', async () => {
        const cap = stackCapFor('oran_berry') * BALANCE.trade.maxRows;
        bag.set([{ itemId: 'oran_berry', qty: cap + 50, stickyQty: 0 }]);
        tradeView.set(view({ mine: [] }));
        await settle();
        tiles()[0].click();
        await settle();
        expect(spin()!.getAttribute('aria-valuemax')).toBe(String(cap));
        expect(spin()!.getAttribute('aria-valuenow')).toBe('1');
        expect(text(el.querySelector('.panel-actions .put'))).toBe('story.trade.pick.put');
        expect(el.querySelector('.panel-actions .remove')).toBeNull();
    });

    it('removes a stack from my side from its pane', async () => {
        tiles()[0].click();
        await settle();
        const remove = el.querySelector<HTMLButtonElement>('.panel-actions .remove')!;
        expect(remove.getAttribute('aria-label')).toBe('story.trade.mine.removeAria {"count":4,"item":"Oran Berry"}');
        remove.click();
        expect(actions.setOffer).toHaveBeenCalledWith([]);
    });

    it('keeps a row whose stack left the bag removable', async () => {
        bag.set([]);
        await settle();
        expect(tiles()).toHaveLength(1);
        tiles()[0].click();
        await settle();
        expect(el.querySelector('.panel-actions .put')).toBeNull();
        el.querySelector<HTMLButtonElement>('.panel-actions .remove')!.click();
        expect(actions.setOffer).toHaveBeenCalledWith([]);
    });

    it('stops at maxRows kinds and says so in the pane', async () => {
        const full = Array.from({ length: BALANCE.trade.maxRows }, (_, i) => [`x${i}`, 1] as const);
        tradeView.set(view({ mine: full }));
        await settle();
        const berry = tiles()[0];
        berry.focus();
        berry.click();
        await settle();
        expect(el.querySelector('.panel-actions .put')).toBeNull();
        expect(text(el.querySelector('.panel-sub'))).toContain('story.trade.notice.full');
        expect(document.activeElement).toBe(berry);
    });

    describe('the summary', () => {
        function cell(field: string): string {
            return text(el.querySelector(`app-pmd-trade-summary [data-field="${field}"]`));
        }

        it('lists my offer as give, theirs as get, and the partner as with', () => {
            expect(cell('give')).toContain('story.tradeSummary.line.item {"name":"Oran Berry","qty":4}');
            expect(cell('get')).toContain('story.tradeSummary.line.item {"name":"Apple","qty":3}');
            expect(cell('with')).toContain('Teddiursa');
        });

        it('says where the trade stands in each phase', async () => {
            const cases: [Partial<TradeView>, string, string][] = [
                [{ phase: 'asking', canEdit: false }, 'story.trade.state.asking {"name":"Teddiursa"}', 'waiting'],
                [{}, 'story.trade.summary.notReady', 'idle'],
                [{ theirReady: true }, 'story.trade.summary.theirReady {"name":"Teddiursa"}', 'idle'],
                [{ myReady: true }, 'story.trade.summary.waiting {"name":"Teddiursa"}', 'waiting'],
                [{ myReady: true, theirReady: true }, 'story.trade.summary.handingOver', 'ready'],
                [
                    { phase: 'escrowed', canEdit: false, canCancel: false, handingOver: true, myReady: true, theirReady: true },
                    'story.trade.summary.handingOver',
                    'ready',
                ],
                [{ phase: 'done', canEdit: false, canCancel: false }, 'story.trade.summary.done', 'done'],
                [{ phase: 'committed', canEdit: false, canCancel: false }, 'story.trade.summary.done', 'done'],
                [{ phase: 'cancelled', canEdit: false, canCancel: false }, 'story.trade.result.cancelled', 'refused'],
                [
                    { phase: 'declined', canEdit: false, canCancel: false },
                    'story.trade.result.declined {"name":"Teddiursa"}',
                    'refused',
                ],
                [{ phase: 'refunded', canEdit: false, canCancel: false }, 'story.trade.result.refunded', 'refused'],
                [{ phase: 'void', canEdit: false, canCancel: false }, 'story.trade.result.void', 'refused'],
            ];
            for (const [over, words, tone] of cases) {
                tradeView.set(view(over));
                await settle();
                expect(text(status().querySelector('.status-text')), JSON.stringify(over)).toBe(words);
                expect(status().getAttribute('data-tone'), JSON.stringify(over)).toBe(tone);
            }
        });
    });

    it('is a Ready toggle that Enter and Space both press, and says its state with aria-pressed', async () => {
        const ready = el.querySelector<HTMLButtonElement>('.ready')!;
        expect(ready.getAttribute('aria-pressed')).toBe('false');
        expect(pressActivationKey(ready, 'Enter')).toBe(true);
        expect(pressActivationKey(ready, ' ')).toBe(true);
        expect(actions.toggleReady).toHaveBeenCalledTimes(2);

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
        expect(actions.toggleReady).toHaveBeenCalledTimes(2);
    });

    it('describes Ready with the whole trade in one sentence', async () => {
        const ready = el.querySelector<HTMLButtonElement>('.ready')!;
        // The day's limit (empty here), then the sentence.
        const [, id] = ready.getAttribute('aria-describedby')!.split(' ');
        const description = (): string => text(el.querySelector(`[id="${id}"]`));
        expect(description()).toBe(
            'story.trade.readyLine.sentence {"give":"story.trade.readyLine.item {\\"count\\":4,\\"item\\":\\"Oran Berry\\"}",' +
                '"get":"story.trade.readyLine.item {\\"count\\":3,\\"item\\":\\"Apple\\"}","name":"Teddiursa"}',
        );
        tradeView.set(view({ mine: [] }));
        await settle();
        expect(description()).toContain('"give":"story.trade.readyLine.nothing"');
    });

    it('says beside Ready, before a press, why the day’s limit holds it back, and which side has to offer fewer', async () => {
        const ready = el.querySelector<HTMLButtonElement>('.ready')!;
        const limit = el.querySelector<HTMLElement>('.limit')!;
        expect(limit.getAttribute('role')).toBe('status');
        expect(text(limit)).toBe('');
        expect(ready.getAttribute('aria-disabled')).toBeNull();
        expect(ready.getAttribute('aria-describedby')!.split(' ')).toContain(limit.id);

        const cases = [
            [{ side: 'mine', items: 9, room: 4 }, 'story.trade.limit.mine '],
            [{ side: 'mine', items: 9, room: 0 }, 'story.trade.limit.mineNone '],
            [{ side: 'theirs', items: 9, room: 4 }, 'story.trade.limit.theirs '],
            [{ side: 'theirs', items: 9, room: 0 }, 'story.trade.limit.theirsNone '],
        ] as const;
        for (const [overLimit, key] of cases) {
            tradeView.set(view({ overLimit }));
            await settle();
            expect(text(limit).startsWith(key), key).toBe(true);
            expect(text(limit)).toContain('"max":50');
            expect(ready.getAttribute('aria-disabled')).toBe('true');
            ready.click();
        }
        expect(actions.toggleReady).not.toHaveBeenCalled();

        tradeView.set(view());
        await settle();
        expect(text(limit)).toBe('');
        ready.click();
        expect(actions.toggleReady).toHaveBeenCalledOnce();
    });

    it('draws their side as read-only named tiles', async () => {
        const rows = [...el.querySelectorAll<HTMLElement>('.their-pane li.their-row')];
        expect(rows).toHaveLength(1);
        expect(text(rows[0].querySelector('.name'))).toBe('Apple');
        expect(text(rows[0].querySelector('.qty'))).toBe('×3');
        expect(rows[0].getAttribute('aria-label')).toBe('story.tradeSummary.line.item {"name":"Apple","qty":3}');
        expect(rows[0].querySelector('button')).toBeNull();

        tradeView.set(view({ theirs: [] }));
        await settle();
        expect(text(el.querySelector('.their-pane .row.empty'))).toBe('story.trade.theirs.empty {"name":"Teddiursa"}');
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
        const live = liveText();
        expect(live).toContain('story.trade.live.added');
        expect(live).toContain('"name":"Teddiursa"');
        expect(live).toContain('"count":2');
        expect(live).toContain('"item":"Oran Berry"');
        expect(live).toContain('story.trade.live.theirChangeClearedReady');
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

    it('hides Cancel once the hand-over starts, parks focus on the summary, and offers Done when it settles', async () => {
        expect(el.querySelector('.cancel')).not.toBeNull();
        el.querySelector<HTMLButtonElement>('.cancel')!.click();
        expect(actions.cancel).toHaveBeenCalledTimes(1);

        const ready = el.querySelector<HTMLButtonElement>('.ready')!;
        ready.focus();
        tradeView.set(view({
            phase: 'escrowed', canEdit: false, canCancel: false, handingOver: true,
            myReady: true, theirReady: true,
        }));
        await settle();
        expect(el.querySelector('.cancel')).toBeNull();
        expect(el.querySelector('.ready')).toBeNull();
        expect(el.querySelector('.done')).toBeNull();
        await vi.waitFor(() => expect(document.activeElement).toBe(el.querySelector('app-pmd-trade-summary')));

        tradeView.set(view({
            phase: 'done', canEdit: false, canCancel: false, myReady: true, theirReady: true,
        }));
        await settle();
        expect(el.querySelector('.cancel')).toBeNull();
        const done = el.querySelector<HTMLButtonElement>('.done')!;
        await vi.waitFor(() => expect(document.activeElement).toBe(done));
        done.click();
        expect(actions.done).toHaveBeenCalledTimes(1);
    });

    it('locks my side while I cannot edit', async () => {
        tradeView.set(view({ phase: 'asking', canEdit: false }));
        await settle();
        tiles()[0].click();
        await settle();
        expect(spin()).toBeNull();
        expect(el.querySelector('.panel-actions .put')).toBeNull();
        expect(el.querySelector('.panel-actions .remove')).toBeNull();
        expect(text(el.querySelector('.panel-sub'))).toContain('story.trade.pane.locked');
        expect(actions.setOffer).not.toHaveBeenCalled();
        expect(el.querySelector('.ready')!.getAttribute('aria-disabled')).toBe('true');
    });

    it('names the items in Spanish on both sides, and still offers them by id', async () => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('es', ES_PACK as Record<string, string>);
        translate.use('es');
        bag.set([...BAG]);
        tradeView.set(view({
            theirs: [['oran_berry', 2]],
            lastChange: {
                seq: 1,
                change: { c: 'theirOffer', delta: [{ itemId: 'oran_berry', from: 0, to: 2 }], clearedReady: false },
            },
        }));
        await settle();
        expect(tiles()[0].textContent).toContain('Baya Aranja');
        expect(text(el.querySelector('app-pmd-trade-summary [data-field="get"]'))).toContain('Baya Aranja ×2');
        const ready = el.querySelector('.ready')!.getAttribute('aria-describedby')!.split(' ')[1];
        expect(text(el.querySelector(`[id="${ready}"]`))).toContain('4 Baya Aranja');
        expect(liveText()).toContain('Baya Aranja');
        expect(el.textContent).not.toContain('Oran Berry');

        tiles()[0].click();
        await settle();
        el.querySelector<HTMLButtonElement>('.panel-actions .put')!.click();
        expect(actions.setOffer.mock.lastCall![0].map(([itemId]) => itemId)).toEqual(['oran_berry']);
    });

    // ─── the home's furniture (doc 54 §12) ───

    const shelfButton = (which: 'bag' | 'home') => el.querySelector<HTMLButtonElement>(`[data-shelf="${which}"]`);

    it('has the home’s furniture on a shelf of its own, with its pictures, and offers it beside the bag’s', async () => {
        expect(shelfButton('bag')!.getAttribute('aria-pressed')).toBe('true');
        pressActivationKey(shelfButton('home')!, ' ');
        await settle();
        expect([shelfButton('bag')!.getAttribute('aria-pressed'), shelfButton('home')!.getAttribute('aria-pressed')]).toEqual(['false', 'true']);
        expect(tiles()).toHaveLength(2);
        expect(tiles()[0].textContent).toContain('Chair');
        expect(tiles()[0].querySelector('img')!.getAttribute('src')).toBe('https://packs/1/R1_Chair_1.webp');
        tiles()[1].click();
        await settle();
        el.querySelector<HTMLButtonElement>('.panel-actions .put')!.click();
        expect(actions.setOffer.mock.lastCall![0]).toEqual([['oran_berry', 4], ['pack:Wall/500', 1]]);
    });

    it('names furniture of both sides in the summary, and keeps what is offered on the shelf when it is no longer free', async () => {
        pieces.set([]);
        tradeView.set(view({ mine: [['pack:1/R1_Chair_1', 1]], theirs: [['pack:Floor/3', 2]] }));
        shelfButton('home')!.click();
        await settle();
        expect(tiles()).toHaveLength(1);
        expect(text(el.querySelector('app-pmd-trade-summary [data-field="get"]'))).toContain('"name":"name of Floor/3","qty":2');
        expect(text(el.querySelector('app-pmd-trade-summary [data-field="give"]'))).toContain('name of 1/R1_Chair_1');
    });

    it('says why there is no furniture to give: an older game, no lists, nothing free', async () => {
        shelfButton('home')!.click();
        const empty = async (over: Partial<TradeView>, free: readonly TradePiece[] | null): Promise<string> => {
            pieces.set(free);
            tradeView.set(view({ mine: [], ...over }));
            await settle();
            return text(el.querySelector('.cell.empty'));
        };
        expect(await empty({ furniture: 'theirs' }, [{ ware: '1/R1_Chair_1', name: 'Chair', free: 2 }])).toContain('furniture.theirGame {"name":"Teddiursa"}');
        expect(await empty({}, null)).toContain('furniture.unreachable');
        expect(await empty({}, [])).toContain('furniture.none');
        tradeView.set(view({ furniture: 'mine' }));
        await settle();
        expect(shelfButton('home')).toBeNull();
        expect(tiles()[0].textContent).toContain('Oran');
    });

    it('finds a piece by its name once there are many', async () => {
        pieces.set(Array.from({ length: 20 }, (_, i) => ({ ware: `1/R1_Lamp_${i}`, name: i === 7 ? "Children's Drawing" : `Lamp ${i}`, free: 1 })));
        shelfButton('home')!.click();
        await settle();
        const search = el.querySelector<HTMLInputElement>('lib-game-search input')!;
        search.value = 'children’s';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
        expect(tiles().map(tile => tile.textContent)).toEqual([expect.stringContaining("Children's Drawing")]);
    });

    it.each(['unknown', 'full'] as const)('holds Ready back, and says why, while their furniture is %s here', async stop => {
        tradeView.set(view({ theirs: [['pack:1/R1_Chair_1', 1]], stop }));
        await settle();
        const ready = el.querySelector<HTMLButtonElement>('.ready')!;
        expect(ready.getAttribute('aria-disabled')).toBe('true');
        ready.click();
        expect(actions.toggleReady).not.toHaveBeenCalled();
        expect(el.textContent).toContain(`story.trade.furniture.stop.${stop}`);
    });
});
