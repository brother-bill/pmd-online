import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { JournalDialogComponent } from './journal-dialog.component';
import { keyEchoTranslation } from '../../../../../../testing/fakes/translation';

describe('Journal modal input and focus', () => {
    it('opens on the frame\'s X and pad B releases the dialog and restores focus', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        TestBed.configureTestingModule({ providers: [
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: LibGamepadService, useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
        ] });
        const previousInverse = document.documentElement.style.getPropertyValue('--ui-dialog-zoom-inv');
        document.documentElement.style.setProperty('--ui-dialog-zoom-inv', '0.333333');
        const origin = document.createElement('button'); document.body.append(origin); origin.focus();
        const restoreFocus = vi.spyOn(origin, 'focus');
        const dialogs = TestBed.inject(DialogService);
        const ref = dialogs.open(JournalDialogComponent, { data: { section: 'multiplayer' }, autoFocus: '[data-pmd-frame-close]' }, { scaled: false });
        const closed = firstValueFrom(ref.closed);
        TestBed.inject(ApplicationRef).tick();
        try {
            await vi.waitFor(() => expect(document.querySelector('app-journal-dialog [data-pmd-frame-close]')).not.toBeNull());
            const button = document.querySelector<HTMLButtonElement>('app-journal-dialog [data-pmd-frame-close]')!;
            // The X is the one Close: no footer button of the journal's own.
            expect(document.querySelector('app-journal-dialog [pmdDialogFooter]')).toBeNull();
            expect(button.disabled).toBe(false);
            await vi.waitFor(() => expect(document.activeElement).toBe(button));
            const journal = document.querySelector<HTMLElement>('app-journal-dialog')!;
            expect(getComputedStyle(journal).getPropertyValue('--ui-dialog-zoom-inv').trim()).toBe('1');
            expect(document.documentElement.style.getPropertyValue('--ui-dialog-zoom-inv')).toBe('0.333333');
            // The frame draws its title and header in this: the wiki's plain face, not the game's.
            expect(getComputedStyle(journal).getPropertyValue('--font-family-base').trim()).toBe('system-ui, sans-serif');
            const region = document.querySelector('app-journal-dialog .journal-scroll')!;
            expect(region.hasAttribute('data-pmd-scroll-region')).toBe(true);
            expect(region.querySelector('app-wiki')?.getAttribute('lang')).toBe('en');
            expect(region.querySelector('app-wiki-discussion')).toBeNull();
            // Nor the header's and nav's links to it (#4263): they would
            // name a section this reader does not have.
            expect(region.querySelector('a[href="/wiki#comments"], a[href="/wiki#patch-notes"]')).toBeNull();
            expect(region.querySelector('.discussion-links, .nav-discussion')).toBeNull();
            button.focus();
            pad.next({ type: 'down', action: 'pmdDialogCancel' });
            await closed;
            expect(dialogs.hasOpenDialogs()).toBe(false);
            await vi.waitFor(() => expect(document.activeElement).toBe(origin));
            expect(restoreFocus).toHaveBeenCalledTimes(1);
        } finally {
            ref.close(); origin.remove();
            if (previousInverse) document.documentElement.style.setProperty('--ui-dialog-zoom-inv', previousInverse);
            else document.documentElement.style.removeProperty('--ui-dialog-zoom-inv');
        }
    }, 30_000);
});
