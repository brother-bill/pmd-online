import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SeededChoiceDialogComponent, askSeededChoice, type SeededChoice, type SeededChoiceData } from './seeded-choice-dialog.component';

/** The Weekly Trial's question (doc 87 §10.3): every answer a button, and leaving is none of them. */

const DATA: SeededChoiceData = {
    title: 'Rewarded attempt or practice?',
    body: 'One a week.',
    choices: [
        { id: 'rewarded', label: 'Rewarded attempt' },
        { id: 'practice', label: 'Practice' },
    ],
};

afterEach(() => TestBed.resetTestingModule());

describe('SeededChoiceDialogComponent', () => {
    it('offers each answer as a libGameBtn, in order, focus on the first, and closes with the one pressed', () => {
        const close = vi.fn();
        TestBed.configureTestingModule({
            imports: [SeededChoiceDialogComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: DATA },
                { provide: DialogRef, useValue: { close, config: {} } },
            ],
        });
        const fixture = TestBed.createComponent(SeededChoiceDialogComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const buttons = [...host.querySelectorAll<HTMLButtonElement>('[data-testid^="seeded-choice-"]')].filter(el => el.tagName === 'BUTTON');
        expect(buttons.map(button => button.textContent!.trim())).toEqual(['Rewarded attempt', 'Practice']);
        expect(buttons.every(button => button.hasAttribute('libgamebtn'))).toBe(true);
        expect(buttons.map(button => button.hasAttribute('cdkFocusInitial'))).toEqual([true, false]);
        expect(host.querySelector('[data-testid="seeded-choice-body"]')!.textContent).toBe('One a week.');
        buttons[1].click();
        expect(close).toHaveBeenCalledWith('practice');
    });

    it('answers undefined when it is left, and opens as a prompt so the press that raised it cannot answer', async () => {
        const closed = new Subject<SeededChoice | undefined>();
        const open = vi.fn((..._args: unknown[]) => ({ closed }));
        const answer = askSeededChoice({ open } as unknown as DialogService, DATA);
        expect(open).toHaveBeenCalledWith(SeededChoiceDialogComponent, { data: DATA }, { prompt: true });
        closed.next(undefined);
        expect(await answer).toBeUndefined();
    });
});
