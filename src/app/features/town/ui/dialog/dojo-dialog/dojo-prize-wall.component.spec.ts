import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { pressActivationKey } from '@singularity/ngx-ui';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { DOJO_PRIZES, getDojoPrize } from '../../../../../shared/config/dojo/dojo.config';
import { claimDojoPrize, emptyDojoRecord } from '../../../../../shared/lib/records/dojo-tickets';
import type { PmdDojoRecord } from '../../../../../shared/lib/records/dojo-tickets';
import { DojoPrizeService } from '../../../services/dojo-prize.service';
import type { DojoDelivery, DojoPurchase } from '../../../services/dojo-prize.service';
import { enInstant } from '../../../../../../testing/en-pack';
import { DojoPrizeWallComponent } from './dojo-prize-wall.component';

/**
 * Marowak's prize wall says everything in words: the balance, each price,
 * how many tickets are missing, what is owned, and where a bought prize
 * went. The rules behind the words are `dojo-prize.service.spec.ts`'s; the
 * stand-in here spends through the same `claimDojoPrize`.
 */

const HEADBAND = 'Dojo Headband';
const DUMMY = 'Training Dummy';

async function render(
    dojo: Partial<PmdDojoRecord>,
    { delivery = 'bag' as DojoDelivery, buyThrows = false } = {},
) {
    let record: PmdDojoRecord = { ...emptyDojoRecord(), ...dojo };
    const reconcile = vi.fn(async () => record);
    const buy = vi.fn(async (id: string): Promise<DojoPurchase> => {
        const prize = getDojoPrize(id)!;
        const owned = record.prizes?.includes(id) ?? false;
        const next = claimDojoPrize(record, id, prize.cost);
        if (!next) {
            const short = owned ? 0 : prize.cost - record.tickets;
            return { ok: false, reason: owned ? 'owned' : 'short', prize, record, short };
        }
        record = next;
        if (buyThrows) throw new Error('the delivery failed');
        return { ok: true, prize, record, delivery: prize.kind === 'accessory' ? 'wardrobe' : delivery };
    });
    const reported = vi.fn();
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
        imports: [DojoPrizeWallComponent],
        providers: [
            {
                provide: TranslationService,
                useValue: { instant: (key: string, params?: Record<string, unknown>) => enInstant(key, params) },
            },
            { provide: DialogService, useValue: { claimInput: () => () => undefined, walkFocus: () => undefined } },
            { provide: DojoPrizeService, useValue: { reconcile, buy, ledger: async () => record } },
            { provide: CrashReportService, useValue: { reportRejection: (where: string) => () => { reported(where); } } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(DojoPrizeWallComponent);
    fixture.componentRef.setInput('record', record);
    const el = fixture.nativeElement as HTMLElement;
    // Attached, so its buttons take real focus.
    document.body.appendChild(el);
    onTestFinished(() => { el.remove(); });
    const settle = async (): Promise<void> => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    await settle();
    const row = (name: string): HTMLElement =>
        [...el.querySelectorAll<HTMLElement>('li.row')].find(li => li.querySelector('.row-title')?.textContent?.includes(name))!;
    return {
        el, settle, reconcile, buy, reported, row,
        button: (name: string) => row(name).querySelector('button')!,
        state: (name: string) => row(name).querySelector('.row-state')!.textContent!.trim(),
        notice: () => el.querySelector('.notice')!,
        balance: () => el.querySelector('.balance')!.textContent!.trim(),
    };
}

describe('DojoPrizeWallComponent', () => {
    it('has a row for every prize in the table, each with a name and a line about it', async () => {
        const { el } = await render({});
        const rows = [...el.querySelectorAll('li.row')];
        expect(rows).toHaveLength(DOJO_PRIZES.length);
        for (const li of rows) {
            for (const part of ['.row-title', '.row-detail']) {
                expect(li.querySelector(part)!.textContent!.trim()).toMatch(/^(?!story\.).+/);
            }
        }
    });

    it('states the balance, each price and how many tickets are missing, in text', async () => {
        const wall = await render({ tickets: 20 });

        expect(wall.balance()).toBe('Dojo tickets: 20');
        expect(wall.state(DUMMY)).toBe('12 tickets');
        expect(wall.button(DUMMY).getAttribute('aria-disabled')).toBeNull();
        expect(wall.button(DUMMY).getAttribute('aria-label')).toBe('Trade 12 tickets for Training Dummy');
        expect(wall.state(HEADBAND)).toBe('24 tickets · 4 more needed');
        expect(wall.button(HEADBAND).getAttribute('aria-label')).toBe('Dojo Headband — 24 tickets · 4 more needed');
    });

    it('delivers what is still owed when it opens, and only then', async () => {
        const wall = await render({ tickets: 12 });
        expect(wall.reconcile).toHaveBeenCalledTimes(1);
        wall.button(DUMMY).click();
        await wall.settle();
        expect(wall.reconcile).toHaveBeenCalledTimes(1);
    });

    it('buys the headband: it goes to the Wardrobe, and the balance and the row follow', async () => {
        const wall = await render({ tickets: 30 });

        wall.button(HEADBAND).click();
        await wall.settle();

        expect(wall.buy).toHaveBeenCalledExactlyOnceWith('dojo-prize-headband');
        expect(wall.notice().getAttribute('role')).toBe('status');
        expect(wall.notice().textContent!.trim()).toBe('Dojo Headband is in your Wardrobe. Tickets left: 6.');
        expect(wall.balance()).toBe('Dojo tickets: 6');
        expect(wall.state(HEADBAND)).toBe('Already yours');
        expect(wall.state(DUMMY)).toBe('12 tickets · 6 more needed');
    });

    it.each<[DojoDelivery, string]>([
        ['bag', 'Training Dummy is in your bag. Place it from the home editor.'],
        ['storage', 'Training Dummy went to your storeroom. Place it from the home editor.'],
        ['home', 'Training Dummy is yours. It is waiting at home.'],
        ['owed', 'Training Dummy is yours, but your bag and storeroom are full. It will be offered again when you next return to town.'],
        ['delivered', 'Training Dummy is yours.'],
    ])('says where furniture went: %s', async (delivery, words) => {
        const wall = await render({ tickets: 12 }, { delivery });
        wall.button(DUMMY).click();
        await wall.settle();
        expect(wall.notice().textContent!.trim()).toBe(`${words} Tickets left: 0.`);
    });

    it('keeps the button focusable when it cannot buy, and answers a press with what is missing', async () => {
        const wall = await render({ tickets: 20 });
        const button = wall.button(HEADBAND);
        expect(button.getAttribute('aria-disabled')).toBe('true');
        expect(button.disabled).toBe(false);

        button.focus();
        expect(document.activeElement).toBe(button);
        button.click();
        await wall.settle();

        expect(wall.notice().textContent!.trim()).toBe('Not enough tickets: Dojo Headband needs 4 more.');
        expect(wall.balance()).toBe('Dojo tickets: 20');
        expect(document.activeElement).toBe(wall.button(HEADBAND));
    });

    it('marks an owned prize, keeps its button focusable, and refuses to sell it twice', async () => {
        const wall = await render({ tickets: 40, prizes: ['dojo-prize-dummy'] });
        const button = wall.button(DUMMY);
        expect(wall.state(DUMMY)).toBe('Already yours');
        expect(button.textContent!.trim()).toBe('Owned');
        expect(button.getAttribute('aria-disabled')).toBe('true');
        expect(button.disabled).toBe(false);

        button.click();
        await wall.settle();

        expect(wall.notice().textContent!.trim()).toBe('Training Dummy is already yours. You can get each prize once.');
        expect(wall.balance()).toBe('Dojo tickets: 40');
    });

    it('is one tab stop: the arrows move focus row by row, Enter or Space buys, and focus stays', async () => {
        const wall = await render({ tickets: 60 });
        const first = wall.button(HEADBAND);
        expect([first.tabIndex, wall.button(DUMMY).tabIndex]).toEqual([0, -1]);

        first.focus();
        // The pad's d-pad arrives as this same keydown (`forwardToArrowOwner`).
        first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        await wall.settle();
        expect(document.activeElement).toBe(wall.button(DUMMY));
        expect([wall.button(HEADBAND).tabIndex, wall.button(DUMMY).tabIndex]).toEqual([-1, 0]);

        pressActivationKey(wall.button(DUMMY), ' ');
        await wall.settle();
        expect(wall.state(DUMMY)).toBe('Already yours');
        expect(document.activeElement).toBe(wall.button(DUMMY));

        wall.button(DUMMY).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
        await wall.settle();
        pressActivationKey(wall.button(HEADBAND), 'Enter');
        await wall.settle();
        expect(wall.state(HEADBAND)).toBe('Already yours');
        expect(document.activeElement).toBe(wall.button(HEADBAND));
    });

    it('spends once for a double tap', async () => {
        const wall = await render({ tickets: 60 });
        wall.button(DUMMY).click();
        wall.button(DUMMY).click();
        await wall.settle();
        expect(wall.buy).toHaveBeenCalledTimes(1);
        expect(wall.notice().textContent).toContain('Training Dummy is in your bag.');
    });

    it('says a prize is paid for when its delivery fails, and reports the error', async () => {
        const wall = await render({ tickets: 12 }, { buyThrows: true });
        wall.button(DUMMY).click();
        await vi.waitFor(async () => {
            await wall.settle();
            expect(wall.notice().textContent!.trim()).not.toBe('');
        });
        expect(wall.reported).toHaveBeenCalledExactlyOnceWith('DojoPrizeWall.buy');
        expect(wall.notice().textContent!.trim()).toBe(
            'Training Dummy is paid for but has not arrived. Open this tab again to collect it.',
        );
        expect(wall.balance()).toBe('Dojo tickets: 0');
    });
});
