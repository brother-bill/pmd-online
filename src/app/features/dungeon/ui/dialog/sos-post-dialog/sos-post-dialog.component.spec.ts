import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { enText } from '../../../../../../testing/en-pack';
import type { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SosPostDialogComponent, askBoardSos } from './sos-post-dialog.component';

/**
 * The signed-in SOS prompt with its Friends only choice (#5810, owner
 * 2026-12-06), against the REAL en.json.
 */

const transStub = { instant: (key: string) => enText(key) };

function render() {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [SosPostDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { body: 'Your team collapsed on B3F of Tiny Woods.' } },
            { provide: DialogRef, useValue: { close, config: { disableClose: true } } },
            { provide: TranslationService, useValue: transStub },
        ],
    });
    const fixture = TestBed.createComponent(SosPostDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const button = (selector: string) => host.querySelector<HTMLButtonElement>(`.actions ${selector}`)!;
    const box = host.querySelector<HTMLInputElement>('[data-testid="sos-friends-only"]')!;
    return { close, host, button, box, fixture };
}

afterEach(() => TestBed.resetTestingModule());

describe('SosPostDialogComponent', () => {
    it('asks the board question with the collapse, and names the choice and what it means', () => {
        const { host, box } = render();
        expect(host.querySelector('.title')!.textContent!.trim()).toBe('Send an SOS?');
        expect(host.querySelector('.body')!.textContent!.trim()).toBe('Your team collapsed on B3F of Tiny Woods.');
        // A real checkbox in ngx-ui's choice row, labeled by the row and described by the hint
        expect(box.type).toBe('checkbox');
        expect(box.hasAttribute('libgamecheckbox')).toBe(true);
        expect(box.closest('label')!.hasAttribute('libgamechoice')).toBe(true);
        expect(box.closest('label')!.textContent!.trim()).toBe('Friends only');
        const hint = host.querySelector(`#${box.getAttribute('aria-describedby')}`)!;
        expect(hint.textContent).toContain('Only your friends see this SOS');
    });

    it('is off by default, so Post SOS posts to anyone', () => {
        const { box, button, close } = render();
        expect(box.checked).toBe(false);
        button('.post').click();
        expect(close).toHaveBeenCalledWith({ friendsOnly: false });
    });

    it('posts to friends only once the box is ticked, and back to anyone when unticked', () => {
        const { box, button, close } = render();
        box.click();
        button('.post').click();
        expect(close).toHaveBeenLastCalledWith({ friendsOnly: true });
        box.click();
        button('.post').click();
        expect(close).toHaveBeenLastCalledWith({ friendsOnly: false });
    });

    it('opens on Post SOS, as the yes/no prompt did, and Abandon answers false', () => {
        const { button, close } = render();
        const buttons = [button('.post'), button('.abandon')];
        expect(buttons.map(b => b.textContent!.trim())).toEqual(['Post SOS', 'Abandon run']);
        expect(buttons.every(b => b.hasAttribute('libgamebtn'))).toBe(true);
        expect(button('.post').hasAttribute('cdkfocusinitial')).toBe(true);
        button('.abandon').click();
        expect(close).toHaveBeenCalledWith(false);
    });
});

describe('askBoardSos', () => {
    function dialogs(answer: unknown) {
        const open = vi.fn(() => ({ closed: of(answer) }));
        return { open, service: { open } as unknown as DialogService };
    }

    it('opens a prompt that must be answered, as an alertdialog', async () => {
        const { open, service } = dialogs({ friendsOnly: true });
        expect(await askBoardSos(service, { body: 'b' })).toEqual({ friendsOnly: true });
        expect(open).toHaveBeenCalledWith(
            SosPostDialogComponent,
            { role: 'alertdialog', disableClose: true, data: { body: 'b' } },
            { prompt: true },
        );
    });

    it.each([false, undefined])('reads %s as Abandon', async answer => {
        expect(await askBoardSos(dialogs(answer).service, { body: 'b' })).toBeNull();
    });
});
