import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGameCheckboxDirective, LibGameChoiceDirective } from '@singularity/ngx-ui';
import type { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';

export interface SosPostData {
    /** The collapse, said in words: floor and dungeon (`story.rescue.sos.body-board`). */
    body: string;
}

/** The player's "Post SOS", with who may answer it. Abandoning closes with false. */
export interface SosPostAnswer {
    /** Post to the player's friends only (#5810): only they see it on the board, and only they may take it. */
    friendsOnly: boolean;
}

/**
 * "Send an SOS?" for a signed-in player (#5810, owner 2026-12-06): the
 * collapse prompt that posts to the bulletin board, with one choice the
 * yes/no prompt could not carry, Friends only.
 *
 * Off by default, every time: an SOS is for anyone unless the player says
 * otherwise on this collapse, as it always was. On, the post carries the
 * contract's `friendsOnly`, and api-time shows it to the poster's friends
 * alone and lets only a friend claim it. The rescue code handed out beside
 * the post is the player's to give whoever they like either way.
 *
 * The signed-out prompt stays `DialogService.confirm`: a code SOS has no
 * board to narrow, so the box would mean nothing there.
 *
 * Keyboard and pad: the choice is ngx-ui's row (`libGameChoice` +
 * `libGameCheckbox`), the whole row the tap target, Space toggling it. Focus
 * opens on Post SOS, where the old prompt opened, so a player who never
 * looks at the box posts as before. It opens as a prompt (`ConfirmGrace`)
 * and cannot be dismissed: B, Escape and no X, the run needs an answer.
 */
@Component({
    selector: 'app-sos-post-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibGameChoiceDirective, LibGameCheckboxDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.rescue.sos.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.rescue.sos.title') }}</h2>
            <p class="body">{{ data.body }}</p>
            <label libGameChoice class="toggle-row">
                <input
                    type="checkbox"
                    libGameCheckbox
                    aria-describedby="sos-friends-only-hint"
                    data-testid="sos-friends-only"
                    [checked]="friendsOnly()"
                    (change)="onToggle($event)" />
                <span class="toggle-label">{{ t('story.rescue.sos.friends-only') }}</span>
            </label>
            <p id="sos-friends-only-hint" class="hint">{{ t('story.rescue.sos.friends-only-hint') }}</p>
            <div class="actions" pmdDialogFooter>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="post"
                    cdkFocusInitial
                    (click)="post()">
                    {{ t('story.rescue.sos.post') }}
                </button>
                <button type="button" libGameBtn variant="secondary" class="abandon" (click)="dialogRef.close(false)">
                    {{ t('story.rescue.sos.abandon') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px, the pane zoom magnifies.
               Explicit line-heights, the pane rule (CLAUDE.md, "Line boxes
               in screen space"). */
            app-pmd-dialog-frame {
                width: 380px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0 0 calc(14px * var(--ui-chrome, 1));
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .toggle-row {
                padding: 0 var(--ui-space-3);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .toggle-label {
                flex: 1;
                min-width: 0;
            }

            .hint {
                margin: var(--ui-space-2) 0 calc(14px * var(--ui-chrome, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                opacity: 0.85;
            }

            .actions {
                display: flex;
                gap: var(--ui-space-4);
                justify-content: flex-end;
            }
        `,
    ],
})
export class SosPostDialogComponent {
    protected readonly dialogRef = inject<DialogRef<SosPostAnswer | false>>(DialogRef);
    protected readonly data = inject<SosPostData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    protected readonly friendsOnly = signal(false);

    protected onToggle(event: Event): void {
        this.friendsOnly.set((event.target as HTMLInputElement).checked);
    }

    protected post(): void {
        this.dialogRef.close({ friendsOnly: this.friendsOnly() });
    }

    protected t(key: string): string {
        return String(this.trans.instant(key));
    }
}

/**
 * Ask a signed-in player whether to post an SOS, and to whom. Null is
 * Abandon. Opened as a prompt (`ConfirmGrace`) and an alertdialog that must
 * be answered, like `DialogService.confirm`.
 */
export async function askBoardSos(dialogs: DialogService, data: SosPostData): Promise<SosPostAnswer | null> {
    const ref = dialogs.open<SosPostDialogComponent, SosPostData, SosPostAnswer | false>(
        SosPostDialogComponent,
        { role: 'alertdialog', disableClose: true, data },
        { prompt: true },
    );
    const answer = await firstValueFrom(ref.closed);
    return answer ? { friendsOnly: answer.friendsOnly === true } : null;
}
