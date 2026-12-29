import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { HudIconComponent, type HudIconName } from '../../hud-icon/hud-icon.component';

export interface ConfirmData {
    title: string;
    /** A small icon before the title. Decoration only: the title says it in words. */
    icon?: HudIconName;
    body: string;
    /**
     * A secondary line under the body, in smaller type: context the answer
     * does not hinge on (a Pokémon's art status on Bring here).
     */
    note?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    /**
     * Which answer holds focus when the prompt opens. Defaults to the
     * confirm button (first in reading order).
     *
     * `'cancel'` for anything that spends an item or money, or cannot be
     * undone: the prompt opens mid-play, and a press that reaches it
     * unread must land on the answer that costs nothing (owner 2026-09-23,
     * the Reviver Seed). Only FOCUS moves — both buttons stay in the same
     * order, so Tab/arrow order and what a screen reader reads are unchanged.
     */
    defaultTo?: 'confirm' | 'cancel';
    /**
     * A notice to acknowledge, not a question: the footer holds only the
     * confirm button (OK), and `cancelLabel`/`defaultTo` are ignored. Use
     * it only where the dialog is opened closable (no `disableClose`), so
     * the frame's X and Escape remain the way out without picking OK (owner
     * 2026-11-04, the square's plot sign: "a close X button which is
     * intended, but then a close button in the footer and an Ok button
     * that also closes"). The one exception is a notice that must NOT be
     * left any other way: `confirm()`'s own `disableClose` makes its button
     * the only way out (the save closed under the tab, whose button reloads).
     */
    notice?: boolean;
}

/**
 * Small PMD-styled yes/no dialog; closes with true/false. A small window on
 * a phone too (`phoneLayout="keep"`), where other dialogs fill the screen:
 * a line and two buttons left it empty, over a dungeon the player still
 * wants to see (owner, 2026-12-29).
 */
@Component({
    selector: 'app-confirm-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudIconComponent, LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="data.title" phoneLayout="keep">
            <h2 class="title" pmdDialogHeader>@if (data.icon; as icon) {<app-hud-icon class="title-icon" [name]="icon" />}{{ data.title }}</h2>
            <p class="body">{{ data.body }}</p>
            @if (data.note) {
            <p class="note">{{ data.note }}</p>
            }
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" (click)="dialogRef.close(true)">
                    {{ data.confirmLabel ?? 'Yes' }}
                </button>
                @if (!data.notice) {
                <button
                    type="button"
                    libGameBtn variant="secondary"
                    [attr.cdkFocusInitial]="data.defaultTo === 'cancel' ? '' : null"
                    (click)="dialogRef.close(false)"
                >
                    {{ data.cancelLabel ?? 'No' }}
                </button>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 360px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            /* The title's line is shorter than its letters are tall: the
               margins keep the icon from stretching it. */
            .title-icon {
                margin-block: -0.3em;
                margin-inline-end: 0.35em;
                vertical-align: -0.22em;
            }

            .body {
                margin: 0 0 calc(14px * var(--ui-chrome, 1));
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .note {
                margin: calc(-1 * var(--ui-space-4)) 0 calc(14px * var(--ui-chrome, 1));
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
export class ConfirmDialogComponent {
    protected readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
    protected readonly data = inject<ConfirmData>(DIALOG_DATA);
}
