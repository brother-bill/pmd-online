import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { UI_TEXT } from '../../../../../core/services/i18n/ui-text';
import { enInstant } from '../../../../../../testing/en-pack';
import { SparResultDialogComponent } from './spar-result-dialog.component';
import type { SparResultData } from './spar-result-dialog.component';

describe('SparResultDialogComponent', () => {
    it('titles itself with the outcome in the frame’s header, and still announces it', () => {
        const data = {
            result: { winnerTeam: 'a', reason: 'ko' },
            match: { ruleset: { bestOf: 1 }, wins: { a: 1 } },
            myTeam: 'a',
            canRematch: false,
        } as unknown as SparResultData;
        TestBed.configureTestingModule({
            imports: [SparResultDialogComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: UI_TEXT, useValue: enInstant },
                { provide: DialogRef, useValue: { close: vi.fn(), config: { disableClose: true } } },
                { provide: DIALOG_DATA, useValue: data },
            ],
        });
        const fixture = TestBed.createComponent(SparResultDialogComponent);
        fixture.detectChanges();
        const el: HTMLElement = fixture.nativeElement;
        // On a phone the header's band covers the top of the body, and hid it there.
        const title = el.querySelector('.frame-head h2');
        expect(title?.textContent?.trim()).toBe(enInstant('story.dojo.result.win-you'));
        expect(title?.closest('[role="status"][aria-live="polite"]')).not.toBeNull();
        expect(el.querySelectorAll('.outcome')).toHaveLength(1);
    });
});
