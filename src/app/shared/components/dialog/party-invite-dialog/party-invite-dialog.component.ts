import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/** What the invitee chose. ESC, B or a scene handoff closes with neither, which reads as a decline. */
export type PartyInviteAnswer = 'accept' | 'decline';

export type PartyInviteDialogData =
    /** The question (doc 50 §7a.2). `inviter` is a pseudonym, never a team name (§9). */
    | { kind: 'ask'; inviter: string; leavesParty: boolean }
    /** After Accept, when the party refused us as full: today's `story.party.full`. */
    | { kind: 'full'; message: string };

/**
 * A world peer's invite to their party (doc 50 §7a.2). A dialog rather than
 * a toast, so keyboard, pad and touch all reach it: two native buttons in
 * the dialog frame, which `DialogService` drives from a pad. It opens
 * unasked, mid-play, so it is opened as a prompt (`ConfirmGrace`) and its
 * focus starts on Decline: a press that reaches it unread must not move
 * anybody out of their party.
 *
 * The same pane says "that party is full" when an Accept comes back
 * refused, so the invitee is told where they were asked.
 */
@Component({
    selector: 'app-party-invite-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        @switch (data.kind) {
            @case ('ask') {
            <app-pmd-dialog-frame [label]="t('story.zosma.invite.title')">
                <h2 class="title" pmdDialogHeader>{{ t('story.zosma.invite.title') }}</h2>
                <p class="body">{{ t('story.zosma.invite.body', { name: inviter }) }}</p>
                @if (leavesParty) {
                <p class="body warn">{{ t('story.zosma.invite.leaves-party') }}</p>
                }
                <div class="actions" pmdDialogFooter>
                    <button type="button" libGameBtn variant="secondary" class="accept" (click)="answer('accept')">
                        {{ t('story.zosma.invite.accept') }}
                    </button>
                    <button type="button" libGameBtn variant="secondary" class="decline" cdkFocusInitial (click)="answer('decline')">
                        {{ t('story.zosma.invite.decline') }}
                    </button>
                </div>
            </app-pmd-dialog-frame>
            }
            @case ('full') {
            <app-pmd-dialog-frame [label]="t('story.zosma.invite.title')">
                <h2 class="title" pmdDialogHeader>{{ t('story.zosma.invite.title') }}</h2>
                <p class="body">{{ fullMessage }}</p>
                <div class="actions" pmdDialogFooter>
                    <button type="button" libGameBtn variant="secondary" class="close" (click)="dialogRef.close()">
                        {{ t('story.status.close') }}
                    </button>
                </div>
            </app-pmd-dialog-frame>
            }
        }
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px and an explicit line-height
               for the body text; the heading's comes from styles.scss. */
            app-pmd-dialog-frame {
                width: 380px;
            }

            .body {
                margin: 0 0 10px;
                font-size: 13px;
                line-height: 1.5;
            }

            .warn {
                color: var(--pmd-warn);
            }

            .actions {
                display: flex;
                gap: 8px;
                justify-content: flex-end;
            }
        `,
    ],
})
export class PartyInviteDialogComponent {
    private readonly trans = inject(TranslationService);
    protected readonly dialogRef = inject<DialogRef<PartyInviteAnswer>>(DialogRef);
    protected readonly data = inject<PartyInviteDialogData>(DIALOG_DATA);

    protected get inviter(): string {
        return this.data.kind === 'ask' ? this.data.inviter : '';
    }

    protected get leavesParty(): boolean {
        return this.data.kind === 'ask' && this.data.leavesParty;
    }

    protected get fullMessage(): string {
        return this.data.kind === 'full' ? this.data.message : '';
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected answer(answer: PartyInviteAnswer): void {
        this.dialogRef.close(answer);
    }
}
