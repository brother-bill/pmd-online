import { TestBed } from '@angular/core/testing';
import type { CafeOrder } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { enText } from '../../../../../../testing/en-pack';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { ZosmaCafeOrderBoardComponent } from './zosma-cafe-order-board.component';

/**
 * The visitor's order board (doc 75 §2.5): an Angular Aria listbox of the
 * menu whose choice follows the cursor (so the d-pad chooses), Order naming
 * the dish, one order at a time with Cancel while it is only placed, and a
 * pad that can walk out of the list at either end.
 */

const trans = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`)),
};

function render(
    opts: {
        myOrder?: CafeOrder | null;
        canOrder?: boolean;
        money?: number | null;
        lastMeal?: { order: string; outcome: 'eaten' | 'short' | 'failed' } | null;
    } = {},
) {
    const walkFocus = vi.fn();
    TestBed.configureTestingModule({
        imports: [ZosmaCafeOrderBoardComponent],
        providers: [
            { provide: TranslationService, useValue: trans },
            { provide: DialogService, useValue: { walkFocus } },
        ],
    });
    const fixture = TestBed.createComponent(ZosmaCafeOrderBoardComponent);
    fixture.componentRef.setInput('menu', ['steak', 'hotcakes', 'apple_slices']);
    fixture.componentRef.setInput('myOrder', opts.myOrder ?? null);
    fixture.componentRef.setInput('canOrderDish', () => opts.canOrder ?? true);
    fixture.componentRef.setInput('money', opts.money === undefined ? 500 : opts.money);
    fixture.componentRef.setInput('lastMeal', opts.lastMeal ?? null);
    const ordered: string[] = [];
    const canceled: string[] = [];
    fixture.componentInstance.order.subscribe(dish => ordered.push(dish));
    fixture.componentInstance.cancelOrder.subscribe(id => canceled.push(id));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const options = () => Array.from(root.querySelectorAll<HTMLElement>('[role="option"]'));
    const key = (target: HTMLElement, k: string) => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
        fixture.detectChanges();
    };
    return { fixture, root, options, key, ordered, canceled, walkFocus };
}

describe('ZosmaCafeOrderBoardComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('lists the menu as a labelled listbox, the first dish chosen and named on Order', () => {
        const { root, options } = render();
        const list = root.querySelector('[role="listbox"]')!;
        expect(list.getAttribute('aria-labelledby')).toBe(root.querySelector('h3')!.id);
        expect(list.hasAttribute('data-pmd-arrow-owner')).toBe(true);
        expect(options().map(o => o.textContent?.trim().slice(1).trim())).toEqual(['Steak', 'Hotcakes', 'Apple Slices']);
        expect(options()[0].getAttribute('aria-selected')).toBe('true');
        expect(root.querySelector('button.order')?.textContent?.trim()).toBe('Order Steak');
    });

    it('moves the choice with the arrows, and orders what is chosen', () => {
        const { root, options, key, ordered } = render();
        options()[0].focus();
        key(options()[0], 'ArrowDown');
        expect(options()[1].getAttribute('aria-selected')).toBe('true');
        expect(root.querySelector('button.order')?.textContent?.trim()).toBe('Order Hotcakes');
        root.querySelector<HTMLButtonElement>('button.order')!.click();
        expect(ordered).toEqual(['hotcakes']);
    });

    it('lets the pad walk out of the list at either end', () => {
        const { options, key, walkFocus } = render();
        const last = options()[2];
        last.focus();
        key(options()[0], 'ArrowUp');
        expect(walkFocus).toHaveBeenLastCalledWith(-1);
        key(last, 'ArrowDown');
        expect(walkFocus).toHaveBeenLastCalledWith(1);
    });

    it('takes no order the café would refuse, and says so on the button', () => {
        const { root, ordered } = render({ canOrder: false });
        const button = root.querySelector<HTMLButtonElement>('button.order')!;
        expect(button.getAttribute('aria-disabled')).toBe('true');
        button.click();
        expect(ordered).toEqual([]);
    });

    it('holds one order at a time: its state in words, Cancel only while placed', () => {
        const placed = render({ myOrder: { id: 'o1', from: 'w-me', dish: 'steak', st: 'placed' } });
        expect(placed.root.querySelector('.status')?.textContent).toContain('Your Steak: Ordered.');
        expect(placed.root.querySelector('.status')?.textContent).toContain('One order at a time.');
        expect(placed.root.querySelector('button.order')).toBeNull();
        expect(placed.root.querySelector('[role="listbox"]')?.getAttribute('aria-describedby')).toBe(
            placed.root.querySelector('.status')!.id,
        );
        placed.root.querySelector<HTMLButtonElement>('button.cancel')!.click();
        expect(placed.canceled).toEqual(['o1']);
        TestBed.resetTestingModule();
        const cooking = render({ myOrder: { id: 'o1', from: 'w-me', dish: 'steak', st: 'cooking' } });
        expect(cooking.root.querySelector('.status')?.textContent).toContain('Your Steak: Cooking.');
        expect(cooking.root.querySelector('button.cancel')).toBeNull();
    });

    it('offers a new order once the last was served', () => {
        const { root } = render({ myOrder: { id: 'o1', from: 'w-me', dish: 'steak', st: 'served' } });
        expect(root.querySelector('.status')?.textContent).toContain('Your Steak was served.');
        expect(root.querySelector('button.order')).not.toBeNull();
    });

    describe('the price and the meal (doc 75 §2.6, §4.3)', () => {
        it('says the price up front, paid on serve, and what the chosen dish’s meal does', () => {
            const { root, options, key } = render();
            expect(root.querySelector('.price')?.textContent?.trim()).toBe(
                `Every dish is ${BALANCE.cafeMeal.price} Poké, paid when it is served.`,
            );
            expect(root.querySelector('.meal')?.textContent).toContain('Steak is a hearty meal');
            expect(root.querySelector('.meal')?.textContent).toContain(`for the first ${BALANCE.cafeMeal.floors} floors`);
            options()[0].focus();
            key(options()[0], 'ArrowDown');
            key(options()[1], 'ArrowDown');
            expect(root.querySelector('.meal')?.textContent).toContain('Apple Slices is a bright meal');
        });

        it('offers no Order the carried Poké does not cover, and says what is needed', () => {
            const { root, ordered } = render({ money: BALANCE.cafeMeal.price - 1 });
            const button = root.querySelector<HTMLButtonElement>('button.order')!;
            expect(button.getAttribute('aria-disabled')).toBe('true');
            button.click();
            expect(ordered).toEqual([]);
            expect(root.querySelector('.short')?.textContent?.trim()).toBe(
                `You have ${BALANCE.cafeMeal.price - 1} Poké. You need ${BALANCE.cafeMeal.price} to order.`,
            );
        });

        it('offers no Order before the carried Poké is known, without claiming it is short', () => {
            const { root } = render({ money: null });
            expect(root.querySelector('button.order')?.getAttribute('aria-disabled')).toBe('true');
            expect(root.querySelector('.short')).toBeNull();
        });

        it('says what became of a served meal: eaten and paid, unpaid, or handed back', () => {
            const served = { id: 'o1', from: 'w-me', dish: 'steak', st: 'served' as const };
            const eaten = render({ myOrder: served, lastMeal: { order: 'o1', outcome: 'eaten' } });
            expect(eaten.root.querySelector('.status')?.textContent).toContain(`You paid ${BALANCE.cafeMeal.price} Poké.`);
            TestBed.resetTestingModule();
            const short = render({ myOrder: served, lastMeal: { order: 'o1', outcome: 'short' } });
            expect(short.root.querySelector('.status')?.textContent).toContain('the meal went uneaten');
            TestBed.resetTestingModule();
            const other = render({ myOrder: served, lastMeal: { order: 'o0', outcome: 'eaten' } });
            expect(other.root.querySelector('.status')?.textContent?.trim()).toBe('Your Steak was served. Enjoy!');
        });
    });
});
