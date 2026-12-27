import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { InteractivityChecker } from '@angular/cdk/a11y';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { pressActivationKey } from '@singularity/ngx-ui';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import type { ShortcutOffer } from '../../../lib/rescue-shortcut/rescue-shortcut';
import { askShortcut, ShortcutDialogComponent, type ShortcutAnswer } from './shortcut-dialog.component';

const OFFER: ShortcutOffer = { stairsFloor: 18, landing: 30, skipped: 11, targetFloor: 50 };
const ANSWERS: readonly [ShortcutAnswer, string][] = [
    ['shortcut', 'Shortcut to B30F'],
    ['stairs', 'Take the stairs'],
    ['stay', 'Stay here'],
];

describe('the shortcut question (doc 105 §10)', () => {
    let close: ReturnType<typeof vi.fn>;
    let host: HTMLElement;

    beforeEach(() => {
        close = vi.fn();
        TestBed.configureTestingModule({
            imports: [ShortcutDialogComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: OFFER },
                { provide: DialogRef, useValue: { close, config: { disableClose: true } } },
                { provide: TranslationService, useValue: enTranslation() },
            ],
        });
        const fixture = TestBed.createComponent(ShortcutDialogComponent);
        fixture.detectChanges();
        host = fixture.nativeElement as HTMLElement;
    });
    afterEach(() => TestBed.resetTestingModule());

    const buttons = () => [...host.querySelectorAll<HTMLButtonElement>('button')];
    const words = (selector: string) => host.querySelector(selector)?.textContent?.trim();

    it('says where the tunnel comes out, what it costs and where the team waits', () => {
        expect(words('.title')).toBe('A shortcut!');
        expect(words('.body')).toBe(
            'A tunnel opens beside the stairs. It comes out on B30F and skips 11 floors. You will miss everything on them.',
        );
        expect(words('.note')).toBe('The team you are looking for is on B50F.');
    });

    it('offers its three answers and no other way out', () => {
        expect(buttons().map(button => button.textContent?.trim())).toEqual(ANSWERS.map(([, label]) => label));
    });

    it('opens with the focus meant for "Stay here", the answer that costs nothing', () => {
        expect(buttons().filter(button => button.hasAttribute('cdkFocusInitial')).map(button => button.textContent?.trim()))
            .toEqual(['Stay here']);
    });

    it.each(ANSWERS)('answers %s by a click, Enter and Space', (answer, label) => {
        const button = buttons().find(candidate => candidate.textContent?.trim() === label)!;
        button.click();
        for (const key of ['Enter', ' '] as const) pressActivationKey(button, key);
        expect(close.mock.calls).toEqual([[answer], [answer], [answer]]);
    });
});

describe('asking it', () => {
    beforeEach(() => TestBed.configureTestingModule({
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            // jsdom lays nothing out, so every element looks hidden to the CDK
            { provide: InteractivityChecker, useValue: { isFocusable: () => true, isTabbable: () => true } },
        ],
    }));
    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        TestBed.resetTestingModule();
    });

    const pane = () => document.querySelector<HTMLElement>('app-shortcut-dialog');

    it('opens as a question of its own, focused on "Stay here", that Escape does not close', async () => {
        const dialogs = TestBed.inject(DialogService);
        const { answer } = askShortcut(dialogs, OFFER);
        await vi.waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe('Stay here'));
        expect(pane()?.closest('[role="alertdialog"]')).not.toBeNull();
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
        expect(dialogs.hasOpenDialogs()).toBe(true);
        pane()!.querySelector<HTMLElement>('[data-testid="shortcut-take"]')!.click();
        await expect(answer).resolves.toBe('shortcut');
        expect(dialogs.hasOpenDialogs()).toBe(false);
    });

    it('is "Stay here" when it is taken away, or closed with everything else', async () => {
        const dialogs = TestBed.inject(DialogService);
        const taken = askShortcut(dialogs, OFFER);
        taken.ref.close();
        await expect(taken.answer).resolves.toBe('stay');
        const swept = askShortcut(dialogs, OFFER);
        dialogs.closeAll();
        await expect(swept.answer).resolves.toBe('stay');
    });
});
