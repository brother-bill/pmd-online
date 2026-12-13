import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { FriendlyFireDialogComponent, type FriendlyFireWarningData } from './friendly-fire-dialog.component';

/**
 * The friendly-fire prompt, against the real en.json: the question, the
 * once-a-run note, and the "Don't ask again for 24 hours" box (owner
 * 2026-12-10), whose tick rides along with either answer. When the box
 * is honored is `FriendlyFireGuardService`'s spec.
 */
function render(data: FriendlyFireWarningData) {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [FriendlyFireDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close, config: { disableClose: true } } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(FriendlyFireDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const byId = <T extends HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`)!;
    const tick = () => {
        const box = byId<HTMLInputElement>('friendly-fire-snooze');
        box.checked = true;
        box.dispatchEvent(new Event('change'));
        fixture.detectChanges();
    };
    return { close, host, byId, tick };
}

afterEach(() => TestBed.resetTestingModule());

describe('FriendlyFireDialogComponent', () => {
    it('asks about the move and the teammates in its blast, and says it asks once a run', () => {
        const { host } = render({ move: 'Earthquake', alliesInBlast: 2 });
        const text = host.textContent!.replace(/\s+/g, ' ');
        expect(text).toContain('Mind the blast!');
        expect(text).toContain('Earthquake hits everything in range: 2 teammates would be caught in it.');
        expect(text).toContain("won't be asked again this run");
    });

    it('says "a teammate" for one', () => {
        const { host } = render({ move: 'Surf', alliesInBlast: 1 });
        expect(host.textContent).toContain('Surf hits everything in range: a teammate would be caught in it.');
    });

    it('offers "Don\'t ask again for 24 hours", unticked, as a labeled checkbox', () => {
        const { byId } = render({ move: 'Earthquake', alliesInBlast: 1 });
        const box = byId<HTMLInputElement>('friendly-fire-snooze');
        expect(box.type).toBe('checkbox');
        expect(box.checked).toBe(false);
        expect(box.closest('label')?.textContent?.trim()).toBe("Don't ask again for 24 hours");
    });

    it('opens with focus meant for Cancel, the answer that costs nothing', () => {
        const { byId } = render({ move: 'Earthquake', alliesInBlast: 1 });
        expect(byId('friendly-fire-cancel').hasAttribute('cdkFocusInitial')).toBe(true);
        expect(byId('friendly-fire-go').hasAttribute('cdkFocusInitial')).toBe(false);
    });

    it('Use it and Cancel answer without a snooze when the box is left alone', () => {
        const first = render({ move: 'Earthquake', alliesInBlast: 1 });
        first.byId('friendly-fire-go').click();
        expect(first.close).toHaveBeenCalledExactlyOnceWith({ go: true, snooze: false });
        TestBed.resetTestingModule();

        const second = render({ move: 'Earthquake', alliesInBlast: 1 });
        second.byId('friendly-fire-cancel').click();
        expect(second.close).toHaveBeenCalledExactlyOnceWith({ go: false, snooze: false });
    });

    it('a ticked box rides along with either answer', () => {
        const first = render({ move: 'Earthquake', alliesInBlast: 1 });
        first.tick();
        first.byId('friendly-fire-go').click();
        expect(first.close).toHaveBeenCalledExactlyOnceWith({ go: true, snooze: true });
        TestBed.resetTestingModule();

        const second = render({ move: 'Earthquake', alliesInBlast: 1 });
        second.tick();
        second.byId('friendly-fire-cancel').click();
        expect(second.close).toHaveBeenCalledExactlyOnceWith({ go: false, snooze: true });
    });
});
