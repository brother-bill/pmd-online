import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DialogPageInputService } from '../../../core/services/input/dialog-page-input.service';
import { pullPageTrigger } from '../../../../testing/fake-gamepad';
import { PmdPagerDirective } from './pmd-pager.directive';

/**
 * `appPmdPager` — LT/RT and PgUp/PgDn for the pagers that are not a cursor
 * list: the Guild Register's roster, the Market's keyset pages, a dungeon
 * log. They page from anywhere in their dialog, because there is no cursor
 * to be inside of.
 */

/** A Market: a search field, a scrolling body, and a pager at the foot. */
@Component({
    standalone: true,
    imports: [PmdPagerDirective],
    template: `
        <input type="search" class="search" />
        <div class="region" data-pmd-scroll-region>
            <button type="button" class="buy">Buy</button>
        </div>
        <div class="pager" appPmdPager (pmdPageTurn)="turns.update(t => [...t, $event])">
            <button type="button" class="prev">Prev</button>
            <button type="button" class="next">Next</button>
        </div>
    `,
})
class MarketLikeComponent {
    readonly turns = signal<number[]>([]);
}

/** Something stacked over it. */
@Component({
    standalone: true,
    template: `<button type="button" class="ok">OK</button>`,
})
class StackedComponent {}

describe('appPmdPager', () => {
    let dialogs: DialogService;
    let restoreOffsetParent: () => void;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: () => undefined,
                        unregisterAction: () => undefined,
                        buttonEvents: () => new Subject(),
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
            ],
        });
        dialogs = TestBed.inject(DialogService);
        // `focusablesIn` filters on offsetParent, which jsdom pins to null.
        const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
            configurable: true,
            get(this: HTMLElement) {
                return this.parentElement;
            },
        });
        restoreOffsetParent = () => {
            if (original) Object.defineProperty(HTMLElement.prototype, 'offsetParent', original);
        };
    });

    afterEach(() => {
        restoreOffsetParent();
        dialogs.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    function openMarket(): { market: MarketLikeComponent; pane: HTMLElement } {
        const ref = dialogs.open(MarketLikeComponent);
        TestBed.tick();
        const pane = document.querySelector<HTMLElement>('cdk-dialog-container')!;
        // A body with a page to scroll, so "the pane did not also scroll" is
        // a claim with something behind it.
        const region = pane.querySelector<HTMLElement>('.region')!;
        let top = 0;
        Object.defineProperty(region, 'scrollHeight', { configurable: true, value: 1000 });
        Object.defineProperty(region, 'clientHeight', { configurable: true, value: 200 });
        Object.defineProperty(region, 'scrollTop', {
            configurable: true,
            get: () => top,
            set: (value: number) => (top = value),
        });
        return { market: ref.componentInstance as unknown as MarketLikeComponent, pane };
    }

    function press(key: string, target: Element): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event;
    }

    it('turns on LT/RT from anywhere in its dialog, and the body does not also scroll', () => {
        const { market, pane } = openMarket();
        pane.querySelector<HTMLElement>('.buy')!.focus();
        const pages = TestBed.inject(DialogPageInputService);
        pullPageTrigger(pages, 1);
        pullPageTrigger(pages, -1);
        expect(market.turns()).toEqual([1, -1]);
        expect(pane.querySelector<HTMLElement>('.region')!.scrollTop).toBe(0);
        expect(pane.querySelector('.pager')!.hasAttribute('data-pmd-page-owner')).toBe(true);
    });

    it('turns on PgUp/PgDn, but a text field keeps its keys', () => {
        const { market, pane } = openMarket();
        const buy = pane.querySelector<HTMLElement>('.buy')!;
        buy.focus();
        expect(press('PageDown', buy).defaultPrevented).toBe(true);
        expect(market.turns()).toEqual([1]);
        expect(pane.querySelector<HTMLElement>('.region')!.scrollTop).toBe(0);

        const search = pane.querySelector<HTMLElement>('.search')!;
        search.focus();
        expect(press('PageUp', search).defaultPrevented).toBe(false);
        expect(market.turns()).toEqual([1]);
    });

    it('stands down while another dialog is stacked over it', () => {
        const { market } = openMarket();
        dialogs.open(StackedComponent);
        TestBed.tick();
        const ok = document.querySelector<HTMLElement>('.ok')!;
        ok.focus();
        pullPageTrigger(TestBed.inject(DialogPageInputService), 1);
        press('PageDown', ok);
        expect(market.turns()).toEqual([]);
    });
});
