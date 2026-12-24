import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../../../testing/en-pack';
import { weeklyShiftFor } from '../../../config/weekly-shift.config';
import { WEEKLY_ASSISTS_STORAGE_KEY } from '../../assists/weekly-assists';
import { WeeklyShiftDialogComponent } from './weekly-shift-dialog.component';
import type { WeeklyShiftDialogData } from './weekly-shift-dialog.component';

/** The Weekly Shift's start card (doc 45 §20.3), against the real en.json. */

const DAY_MS = 86_400_000;
const SHIFT = weeklyShiftFor('2026-W52')!;

function render(over: Partial<WeeklyShiftDialogData> = {}) {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [WeeklyShiftDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { shift: SHIFT, best: null, paid: false, msLeft: 4.5 * DAY_MS, ...over } },
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: { instant: enInstant } },
        ],
    });
    const fixture = TestBed.createComponent(WeeklyShiftDialogComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const text = (selector: string) => root.querySelector(selector)!.textContent!.replace(/\s+/g, ' ').trim();
    return { fixture, root, text, close };
}

describe('WeeklyShiftDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('names what the week fixes, the special in words beside its dish', () => {
        const { root, text } = render();
        expect(text('.layout')).toBe(enInstant(`story.restaurant.blueprint.${SHIFT.blueprintId}`));
        const dishes = [...root.querySelectorAll('.menu li')];
        expect(dishes).toHaveLength(SHIFT.menu.length);
        const special = dishes.filter(li => li.querySelector('.special'));
        expect(special.map(li => li.textContent)).toEqual([expect.stringContaining(enInstant(`story.restaurant.dish.${SHIFT.special}`))]);
        expect([...root.querySelectorAll('.upgrades li')].map(li => li.textContent!.trim())).toEqual(
            SHIFT.upgrades.map(id => enInstant(`story.restaurant.upgrade.${id}.name`)),
        );
    });

    it('says the time left, your best, and whether a try still pays', () => {
        const fresh = render();
        expect(fresh.text('.left')).toBe('A new shift comes in 5 days.');
        expect(fresh.text('.best')).toBe("You haven't finished this week's shift yet.");
        expect(fresh.text('.pay')).toBe('Your first finished shift this week pays.');
        TestBed.resetTestingModule();

        const played = render({ best: { takings: 640, served: 12 }, paid: true, msLeft: DAY_MS / 2 });
        expect(played.text('.left')).toBe('A new shift comes within a day.');
        expect(played.text('.best')).toBe('Your best this week: 640 takings, 12 served.');
        expect(played.text('.pay')).toContain('already paid');
    });

    it('starts under the assists picked, and offers them again next time', () => {
        const { fixture, root, close } = render();
        const patience = root.querySelector<HTMLButtonElement>('.assist')!;
        expect(patience.getAttribute('aria-label')).toBe('Customer patience: ×1');
        patience.click();
        fixture.detectChanges();
        expect(patience.getAttribute('aria-label')).toBe('Customer patience: ×1.5');
        root.querySelector<HTMLButtonElement>('.start')!.click();
        expect(close).toHaveBeenCalledWith({ patience: 1, speed: 0, burn: 0 });
        TestBed.resetTestingModule();

        const again = render();
        expect(again.root.querySelector('.assist')!.getAttribute('aria-label')).toBe('Customer patience: ×1.5');
    });

    it('reads a level this build has no name for as the standard one', () => {
        localStorage.setItem(WEEKLY_ASSISTS_STORAGE_KEY, '{"patience":9,"speed":1.5,"burn":2}');
        const { root } = render();
        expect([...root.querySelectorAll('.assist')].map(button => button.textContent!.trim())).toEqual(['×1', '×1', 'Off']);
    });

    it('Back closes with nothing', () => {
        const { root, close } = render();
        root.querySelector<HTMLButtonElement>('.back')!.click();
        expect(close).toHaveBeenCalledWith();
    });
});
