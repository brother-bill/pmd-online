import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';

import { ConfirmDialogComponent, type ConfirmData } from './confirm-dialog.component';

function render(data: ConfirmData) {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [ConfirmDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close, config: { disableClose: false } } },
            // The frame's X reads its name through the translation service.
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const fixture = TestBed.createComponent(ConfirmDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const footer = [...host.querySelectorAll<HTMLButtonElement>('.actions button')];
    return { close, footer };
}

afterEach(() => TestBed.resetTestingModule());

describe('ConfirmDialogComponent', () => {
    it('asks a question with both answers by default', () => {
        const { close, footer } = render({ title: 'T', body: 'B', confirmLabel: 'Go', cancelLabel: 'Stay' });
        expect(footer.map(b => b.textContent?.trim())).toEqual(['Go', 'Stay']);
        footer[1]!.click();
        expect(close).toHaveBeenCalledWith(false);
    });

    it('a notice keeps only OK; the X and Escape stay the way out (owner 2026-11-04)', () => {
        const { close, footer } = render({ title: 'T', body: 'B', confirmLabel: 'OK', cancelLabel: 'Close', notice: true });
        expect(footer.map(b => b.textContent?.trim())).toEqual(['OK']);
        footer[0]!.click();
        expect(close).toHaveBeenCalledWith(true);
    });
});
