import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import type { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import type { ShortcutOffer } from '../../../lib/rescue-shortcut/rescue-shortcut';
import { STORY_DIALOG_BACKDROP } from '../../../scenes/story-dialog-backdrop';

/** Down the shortcut, down the ordinary stairs, or neither. */
export type ShortcutAnswer = 'shortcut' | 'stairs' | 'stay';

/**
 * "A shortcut!": what the floor's own stairs ask instead of Proceed / Cancel
 * when the rescue has a shortcut there (doc 105 §10).
 *
 * Its own small dialog because a confirm has two answers. Focus opens on
 * "Stay here", as it does on the stairs' own Cancel: the floors cannot be
 * come back to, so a press already on its way must cost nothing. No time
 * limit, and only its three answers close it.
 */
@Component({
    selector: 'app-shortcut-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="title">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            <p class="body">{{ t('story.dungeon.shortcut.body', { floor: offer.landing, count: offer.skipped }) }}</p>
            <p class="note">{{ t('story.dungeon.shortcut.target', { target: offer.targetFloor }) }}</p>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" data-testid="shortcut-take" (click)="dialogRef.close('shortcut')">
                    {{ t('story.dungeon.shortcut.take', { floor: offer.landing }) }}
                </button>
                <button type="button" libGameBtn variant="secondary" data-testid="shortcut-stairs" (click)="dialogRef.close('stairs')">
                    {{ t('story.dungeon.shortcut.stairs') }}
                </button>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    data-testid="shortcut-stay"
                    cdkFocusInitial
                    (click)="dialogRef.close('stay')"
                >
                    {{ t('story.dungeon.shortcut.stay') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 400px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0 0 calc(10px * var(--ui-chrome, 1));
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .note {
                margin: 0 0 calc(14px * var(--ui-chrome, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                opacity: 0.85;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-4);
                justify-content: flex-end;
            }
        `,
    ],
})
export class ShortcutDialogComponent {
    protected readonly dialogRef = inject<DialogRef<ShortcutAnswer>>(DialogRef);
    protected readonly offer = inject<ShortcutOffer>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    protected readonly title = this.t('story.dungeon.shortcut.title');

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}

/**
 * Ask it, with the open dialog beside its answer, for a floor that may have to
 * take the question away (as `DialogService.ask`). Closed any other way than
 * by an answer, it is "Stay here".
 */
export function askShortcut(
    dialogs: DialogService,
    offer: ShortcutOffer,
): { readonly ref: { close(): void }; readonly answer: Promise<ShortcutAnswer> } {
    const ref = dialogs.open<ShortcutDialogComponent, ShortcutOffer, ShortcutAnswer>(
        ShortcutDialogComponent,
        { ...STORY_DIALOG_BACKDROP, data: offer, role: 'alertdialog', disableClose: true },
        // The step onto the stairs must not answer it (`ConfirmGrace`).
        { prompt: true },
    );
    return { ref: { close: () => ref.close('stay') }, answer: firstValueFrom(ref.closed).then(answer => answer ?? 'stay') };
}
