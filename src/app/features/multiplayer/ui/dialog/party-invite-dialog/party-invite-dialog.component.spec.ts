import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PartyInviteDialogComponent, type PartyInviteDialogData } from './party-invite-dialog.component';

/**
 * The invite prompt (doc 50 §7a.2): the inviter by pseudonym, the "you'll
 * leave your party" line only when it is true, and two native buttons whose
 * press is the typed answer, with focus starting on Decline. Opening it as a
 * prompt, replacing it and what an answer sends are `party-invite.service.spec.ts`.
 */

async function setup(data: PartyInviteDialogData) {
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [PartyInviteDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        params ? `${key} ${JSON.stringify(params)}` : key,
                },
            },
            { provide: DialogService, useValue: { walkFocus: vi.fn(), drivesInput: () => false } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject() },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PartyInviteDialogComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    return { root, close };
}

describe('PartyInviteDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('names the inviter by pseudonym and answers with the button pressed', async () => {
        const { root, close } = await setup({ kind: 'ask', inviter: 'Brave Charizard #4821', leavesParty: false });
        expect(root.textContent).toContain('story.zosma.invite.body {"name":"Brave Charizard #4821"}');
        expect(root.textContent).not.toContain('story.zosma.invite.leaves-party');
        root.querySelector<HTMLButtonElement>('button.accept')!.click();
        expect(close).toHaveBeenLastCalledWith('accept');
        root.querySelector<HTMLButtonElement>('button.decline')!.click();
        expect(close).toHaveBeenLastCalledWith('decline');
    });

    it('starts focus on Decline, so an unread press leaves nobody their party', async () => {
        const { root } = await setup({ kind: 'ask', inviter: 'Brave Charizard #4821', leavesParty: true });
        expect(root.querySelector('button.decline')?.hasAttribute('cdkFocusInitial')).toBe(true);
        expect(root.querySelector('button.accept')?.hasAttribute('cdkFocusInitial')).toBe(false);
        for (const button of root.querySelectorAll('button')) expect(button.getAttribute('type')).toBe('button');
    });

    it("warns that accepting leaves the party you're in", async () => {
        const { root } = await setup({ kind: 'ask', inviter: 'Brave Charizard #4821', leavesParty: true });
        expect(root.querySelector('.warn')?.textContent).toContain('story.zosma.invite.leaves-party');
    });

    it('says the party was full, with one way out', async () => {
        const { root, close } = await setup({ kind: 'full', message: 'Party QK7PW3 is full' });
        expect(root.textContent).toContain('Party QK7PW3 is full');
        // The frame's header X is the one way out; nothing of its own.
        expect(root.querySelectorAll('button:not([data-pmd-frame-close])')).toHaveLength(0);
        root.querySelector<HTMLButtonElement>('[data-pmd-frame-close]')!.click();
        expect(close).toHaveBeenCalledWith();
    });
});
