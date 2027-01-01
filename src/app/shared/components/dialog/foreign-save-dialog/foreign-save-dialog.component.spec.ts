import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { EN_PACK } from '../../../../../testing/en-pack';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import type { ForeignSaveOffer } from '../../../../core/services/sync/sync.service';
import { registeredLeftBehind } from '../../../../core/services/sync/save-owner';
import { ForeignSaveDialogComponent } from './foreign-save-dialog.component';

/**
 * "This save is from another account": the player must be able to tell
 * which save it is, and what each answer does to the other account's copy.
 */

function local(): PmdSaveBlob {
    return {
        profile: { id: 'profile', teamName: 'Team Elsewhere', money: 120, rankPoints: 0, storyFlags: {}, updatedAt: '2026-11-10T10:00:00.000Z' },
        roster: [],
        bag: [],
        storage: [],
        progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: ['tiny-woods'], updatedAt: '2026-11-10T10:00:00.000Z' },
        missions: [],
        savedAt: '2026-11-11T10:00:00.000Z',
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob;
}

async function render(offer: ForeignSaveOffer) {
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [ForeignSaveDialogComponent, TranslateModule.forRoot()],
        providers: [
            { provide: DialogRef, useValue: { close, config: { disableClose: true } } },
            { provide: DIALOG_DATA, useValue: offer },
        ],
    }).compileComponents();
    // The real English pack: the dialog's words are the ones that ship.
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN_PACK as Record<string, string>);
    translate.use('en');
    const fixture = TestBed.createComponent(ForeignSaveDialogComponent);
    fixture.detectChanges();
    return { el: fixture.nativeElement as HTMLElement, close };
}

describe('ForeignSaveDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('shows which save it is', async () => {
        const { el } = await render({ local: local(), kept: true });
        const text = el.textContent ?? '';
        expect(text).toContain('Team Elsewhere');
        expect(text).toContain('1 dungeons cleared');
        expect(text).toContain('120');
        expect(el.querySelector('caption')?.textContent).toContain('The save on this device');
    });

    it.each([
        ['another account’s save', {}, 'This save is from another account'],
        ['a save that could not be kept', { kept: false, privateSave: true as const }, 'This save is from another account'],
        ['a restore cut short', { interrupted: true }, 'This save did not finish loading'],
        ['the guest’s save', { guest: true as const }, 'Move your guest save into this account?'],
    ])('titles %s in the frame’s header, so a phone’s header band does not hide it', async (_, offer, title) => {
        const { el } = await render({ local: local(), kept: true, ...offer });
        expect([...el.querySelectorAll('h2')].map(h => h.textContent?.trim())).toEqual([title]);
        expect(el.querySelector('.frame-head h2.title')).not.toBeNull();
    });

    it('says the other account keeps its copy, or that it could not', async () => {
        const kept = await render({ local: local(), kept: true });
        expect(kept.el.textContent).toContain('keeps its copy on this device');
        TestBed.resetTestingModule();
        const lost = await render({ local: local(), kept: false });
        expect(lost.el.textContent).toContain('could not keep a copy');
    });

    it('answers with the choice each button names, and has no way to dismiss it unanswered', async () => {
        const { el, close } = await render({ local: local(), kept: true });
        const buttons = [...el.querySelectorAll('button')].filter(button => !button.closest('[aria-label="Close"]'));
        const named = (label: string) => buttons.find(button => button.textContent?.includes(label));
        named('Use this save on this account')?.click();
        expect(close).toHaveBeenLastCalledWith('adopt');
        named('Start a new save')?.click();
        expect(close).toHaveBeenLastCalledWith('new');
    });

    it('a save a restore was cut short in offers a new save only, and shows no facts', async () => {
        const { el, close } = await render({ local: local(), kept: true, interrupted: true });
        const text = el.textContent ?? '';
        expect(text).toContain('did not finish loading');
        expect(text).toContain('keeps its copy on this device');
        expect(text).not.toContain('Team Elsewhere');
        expect(el.querySelector('table')).toBeNull();
        const buttons = [...el.querySelectorAll('button')].filter(button => !button.closest('[aria-label="Close"]'));
        expect(buttons.map(button => button.textContent?.trim())).toEqual(['Start a new save']);
        buttons[0].click();
        expect(close).toHaveBeenLastCalledWith('new');
    });

    describe('the guest’s save, offered once to an account with none (owner 2026-12-13)', () => {
        it('asks to move it in, names the save, and says the guest keeps it on a new save', async () => {
            const { el } = await render({ local: local(), kept: true, guest: true });
            const text = el.textContent ?? '';
            expect(el.querySelector('h2')?.textContent).toContain('Move your guest save into this account?');
            expect(text).toContain('Team Elsewhere');
            expect(el.querySelector('caption')?.textContent).toContain('Your guest save');
            expect(text).toContain('stays on this device and comes back when you sign out');
            expect(text).not.toContain('another account');
        });

        it('says starting new loses the guest save when no copy could be kept', async () => {
            const { el } = await render({ local: local(), kept: false, guest: true });
            expect(el.textContent).toContain('starting a new save here loses it');
        });

        it('answers move or new from buttons named for what they do, and nothing dismisses it', async () => {
            const { el, close } = await render({ local: local(), kept: true, guest: true });
            const buttons = [...el.querySelectorAll('button')].filter(button => !button.closest('[aria-label="Close"]'));
            expect(buttons.map(button => button.textContent?.trim())).toEqual(['Move it into this account', 'Start a new save']);
            buttons[0].click();
            expect(close).toHaveBeenLastCalledWith('adopt');
            buttons[1].click();
            expect(close).toHaveBeenLastCalledWith('new');
        });
    });

    it('another account’s save the device could not keep shows nothing of it and offers a new save only', async () => {
        const { el, close } = await render({ local: local(), kept: false, privateSave: true });
        const text = el.textContent ?? '';
        expect(text).toContain('could not keep a copy');
        expect(text, 'never shown to this account').not.toContain('Team Elsewhere');
        expect(el.querySelector('table')).toBeNull();
        const buttons = [...el.querySelectorAll('button')].filter(button => !button.closest('[aria-label="Close"]'));
        expect(buttons.map(button => button.textContent?.trim())).toEqual(['Start a new save']);
        buttons[0].click();
        expect(close).toHaveBeenLastCalledWith('new');
    });

    describe('registered Pokémon whose seals stay on the account that registered them (player report 2026-12-12)', () => {
        /** `local()` with `sealed` registered rows and two unregistered ones. */
        function withSealed(sealed: number): PmdSaveBlob {
            const roster = [
                ...Array.from({ length: sealed }, (_, i) => ({ id: `s${i}`, registered: true })),
                { id: 'p0' },
                { id: 'p1', registered: false },
            ];
            return { ...local(), roster } as unknown as PmdSaveBlob;
        }

        /** The offer the sync raises for account 8: the count is `registeredLeftBehind`'s. */
        function offer(save: PmdSaveBlob, extra: Partial<ForeignSaveOffer> = {}): ForeignSaveOffer {
            return { local: save, kept: true, registeredLeftBehind: registeredLeftBehind(save, 8), ...extra };
        }

        const warning = (el: HTMLElement) => el.querySelector('[data-testid="registered-left-behind"]');

        it('says how many will not come along, where they stay and whom to ask, before the buttons', async () => {
            const { el } = await render(offer(withSealed(40)));
            const text = warning(el)?.textContent ?? '';
            expect(text).toContain('40 registered Pokémon in this save will not come along.');
            expect(text).toContain('They stay on the account they were registered on.');
            expect(text).toContain("#feedback forum on Bill's server");
            const adopt = [...el.querySelectorAll('button')].find(button => button.textContent?.includes('Use this save on this account'));
            expect(adopt).toBeDefined();
            expect(
                warning(el)!.compareDocumentPosition(adopt!) & Node.DOCUMENT_POSITION_FOLLOWING,
                'read before the answer',
            ).toBeTruthy();
            expect(warning(el)!.querySelector('a, button'), 'no control above the buttons to take first focus').toBeNull();
        });

        it('says one in the singular', async () => {
            const { el } = await render(offer(withSealed(1)));
            expect(warning(el)?.textContent).toContain('1 registered Pokémon in this save will not come along. It stays');
        });

        it('warns on the guest’s save too', async () => {
            const { el } = await render(offer(withSealed(3), { guest: true }));
            expect(warning(el)?.textContent).toContain('3 registered Pokémon');
        });

        it('shows no warning for a save with none registered', async () => {
            const { el } = await render(offer(withSealed(0)));
            expect(warning(el)).toBeNull();
            expect(el.textContent).not.toContain('registered Pokémon');
            TestBed.resetTestingModule();
            const guest = await render(offer(withSealed(0), { guest: true }));
            expect(warning(guest.el)).toBeNull();
        });

        it('shows no warning on the offers that cannot carry the save over', async () => {
            const interrupted = await render(offer(withSealed(5), { interrupted: true }));
            expect(warning(interrupted.el)).toBeNull();
            TestBed.resetTestingModule();
            const privateSave = await render(offer(withSealed(5), { kept: false, privateSave: true }));
            expect(warning(privateSave.el)).toBeNull();
        });
    });
});
