import { describe, expect, it } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { EN_PACK } from '../../../../../../testing/en-pack';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import {
    OnlineConsentDialogComponent,
    type OnlineConsentAcceptResult,
    type OnlineConsentChoice,
    type OnlineConsentDialogData,
} from './online-consent-dialog.component';

/**
 * The online-play notice as the player meets it: the owner's text, word for
 * word; Accept that closes only once api-time recorded it and says why when
 * it did not; Stay offline; and, opened the way the gate opens it, an
 * alertdialog that holds focus and gives it back.
 */

const NOTICE =
    'Online saves are scanned for unusual activity; a failed scan can lead to items/progress being rolled back or the account reset.';

function useEnglish(): void {
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN_PACK as Record<string, string>);
    translate.use('en');
}

async function render(accept: () => Promise<OnlineConsentAcceptResult>) {
    const close = vi.fn();
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
        imports: [OnlineConsentDialogComponent, TranslateModule.forRoot()],
        providers: [
            { provide: DialogRef, useValue: { close, config: {} } },
            { provide: DIALOG_DATA, useValue: { accept } satisfies OnlineConsentDialogData },
        ],
    }).compileComponents();
    useEnglish();
    const fixture = TestBed.createComponent(OnlineConsentDialogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const button = (id: string) => el.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!;
    const status = () => el.querySelector('[data-testid="online-consent-status"]')!;
    const settle = async () => {
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return { el, close, button, status, settle };
}

describe('OnlineConsentDialogComponent', () => {
    it('shows the owner\'s notice, word for word, as the text that describes the dialog', async () => {
        const { el } = await render(async () => 'accepted');
        const notice = el.querySelector('#online-consent-notice');
        expect(notice?.textContent?.trim()).toBe(NOTICE);
        expect(el.querySelector('h2.title')?.textContent).toContain('Before you play online');
    });

    it('closes accepted once Accept is recorded', async () => {
        const accept = vi.fn(async (): Promise<OnlineConsentAcceptResult> => 'accepted');
        const { button, close, settle } = await render(accept);
        button('online-consent-accept').click();
        await settle();
        expect(accept).toHaveBeenCalledTimes(1);
        expect(close).toHaveBeenCalledWith('accepted');
    });

    it('stays open and says so when Accept did not land, and can be pressed again', async () => {
        const results: OnlineConsentAcceptResult[] = ['failed', 'outdated', 'accepted'];
        const accept = vi.fn(async () => results.shift()!);
        const { button, close, status, settle } = await render(accept);
        expect(status().getAttribute('role')).toBe('status');
        expect(status().textContent?.trim()).toBe('');

        button('online-consent-accept').click();
        await settle();
        expect(close).not.toHaveBeenCalled();
        expect(status().textContent).toContain('could not be saved');

        button('online-consent-accept').click();
        await settle();
        expect(close).not.toHaveBeenCalled();
        expect(status().textContent).toContain('Reload the game');

        button('online-consent-accept').click();
        await settle();
        expect(close).toHaveBeenCalledWith('accepted');
    });

    it('sends one Accept while one is out, and says it is busy', async () => {
        let land!: (result: OnlineConsentAcceptResult) => void;
        const accept = vi.fn(() => new Promise<OnlineConsentAcceptResult>(resolve => (land = resolve)));
        const { button, close, settle } = await render(accept);
        button('online-consent-accept').click();
        await settle();
        expect(button('online-consent-accept').getAttribute('aria-busy')).toBe('true');
        button('online-consent-accept').click();
        expect(accept).toHaveBeenCalledTimes(1);
        land('accepted');
        await settle();
        expect(close).toHaveBeenCalledWith('accepted');
    });

    it('closes declined for Stay offline, and for a ban (which the service shows)', async () => {
        const stay = await render(async () => 'accepted');
        stay.button('online-consent-decline').click();
        expect(stay.close).toHaveBeenCalledWith('declined');

        const banned = await render(async () => 'banned');
        banned.button('online-consent-accept').click();
        await banned.settle();
        expect(banned.close).toHaveBeenCalledWith('declined');
    });

    it('opened as the gate opens it: an alertdialog that holds focus, closes on Escape, and gives focus back', async () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ imports: [TranslateModule.forRoot()] });
        useEnglish();
        const opener = document.createElement('button');
        opener.textContent = 'Create a party';
        document.body.appendChild(opener);
        opener.focus();
        const dialogs = TestBed.inject(DialogService);
        const ref = dialogs.open<OnlineConsentDialogComponent, OnlineConsentDialogData, OnlineConsentChoice>(
            OnlineConsentDialogComponent,
            { role: 'alertdialog', ariaDescribedBy: 'online-consent-notice', data: { accept: async () => 'accepted' } },
            { prompt: true },
        );
        try {
            TestBed.inject(ApplicationRef).tick();
            await vi.waitFor(() => {
                const container = document.querySelector('cdk-dialog-container')!;
                expect(container.contains(document.activeElement)).toBe(true);
            });
            const container = document.querySelector<HTMLElement>('cdk-dialog-container')!;
            expect(container.getAttribute('role')).toBe('alertdialog');
            expect(container.getAttribute('aria-label')).toBe('Online play notice');
            expect(container.getAttribute('aria-describedby')).toBe('online-consent-notice');
            expect(container.querySelector('#online-consent-notice')?.textContent?.trim()).toBe(NOTICE);
            // The CDK's focus trap: its tab anchors sit around the content.
            expect(document.querySelectorAll('.cdk-focus-trap-anchor').length).toBeGreaterThanOrEqual(2);

            const closed = firstValueFrom(ref.closed);
            document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
            await expect(closed).resolves.toBeUndefined();
            await vi.waitFor(() => expect(document.activeElement).toBe(opener));
        } finally {
            dialogs.closeAll();
            opener.remove();
            document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        }
    });
});
