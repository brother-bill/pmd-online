import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { FACT_ROWS, summarise } from '../save-conflict-dialog/save-conflict-dialog.component';
import type { ForeignSaveOffer } from '../../../../core/services/sync/sync.service';

/** Carry the save over to the account signed in, or start a new one there. */
export type ForeignSaveChoice = 'adopt' | 'new';

/**
 * "This save belongs to another account" (review of #1388, item 1).
 *
 * Raised when the account signed in has no cloud save and the save on this
 * device was played under a different account (`SyncService.foreignSave`).
 * Pushing it silently is what used to happen, and it made one player's save
 * another's cloud save. So the player is asked, with the save's facts in
 * front of them, the way the restore-or-keep prompt does it.
 *
 * Like that prompt it is an `alertdialog` with no dismiss: until it is
 * answered nothing is pushed (`SyncService.pushSnapshot`), and a silent
 * half-state is worse than a question. A sign-out or another account's
 * session withdraws it (`SaveConflictHostService`).
 *
 * An `interrupted` offer (review of #1399) is the same question about a
 * save a restore was cut short in: part of one save and part of another.
 * That is never carried over to an account, so it offers a new save only,
 * and shows no facts, because they would describe neither save.
 */
@Component({
    selector: 'app-foreign-save-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="data.interrupted ? 'A save that did not finish loading' : 'A save from another account'">
            @if (data.interrupted) {
                <h2 class="title">This save did not finish loading</h2>
                <p class="body">
                    A save was still being loaded onto this device when the game stopped, so what is
                    here now is incomplete. The account you signed in to has no cloud save yet, so it
                    starts a new save on this device.
                    @if (data.kept) {
                        The account that played here before keeps its copy on this device, and gets it
                        back when it signs in here again.
                    }
                </p>

                <div class="choices single">
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="dialogRef.close('new')">
                        Start a new save
                    </button>
                </div>
            } @else {
                <h2 class="title">This save is from another account</h2>
                <p class="body">
                    The account you signed in to has no cloud save yet. The save on this device was
                    played while signed in to a different account.
                    @if (data.kept) {
                        That account keeps its copy on this device, and gets it back when it signs in
                        here again.
                    } @else {
                        This device could not keep a copy for that account, so starting a new save
                        loses anything that account has not backed up yet.
                    }
                </p>

                <table class="facts">
                    <caption>The save on this device</caption>
                    <tbody>
                        @for (row of rows; track row.key) {
                            <tr>
                                <th scope="row">{{ row.label }}</th>
                                <td>{{ local()[row.key] }}</td>
                            </tr>
                        }
                    </tbody>
                </table>

                <div class="choices">
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="dialogRef.close('adopt')">
                        Use this save on this account
                    </button>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="dialogRef.close('new')">
                        Start a new save
                    </button>
                </div>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 480px;
            }

            .title {
                margin: 0 0 6px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0 0 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }

            .facts {
                width: 100%;
                table-layout: fixed;
                border-collapse: collapse;
                font-size: calc(12px * var(--ui-font-scale, 1));
                /* Explicit, never normal: this is screen space. */
                line-height: 1.3;
            }

            .facts caption {
                text-align: left;
                padding: var(--ui-space-2, 4px) var(--ui-space-3, 6px);
                font-size: calc(13px * var(--ui-font-scale, 1));
                color: var(--pmd-gold);
            }

            .facts th,
            .facts td {
                padding: var(--ui-space-2, 4px) var(--ui-space-3, 6px);
                text-align: left;
                vertical-align: top;
                overflow-wrap: anywhere;
            }

            /* White at 0.5 is >= 4.6:1 on the frame's navy (WCAG 1.4.11). */
            .facts tbody tr {
                border-top: calc(1px * var(--ui-chrome, 1)) solid rgba(255, 255, 255, 0.5);
            }

            .facts tbody th {
                width: 30%;
                font-weight: normal;
                opacity: 0.75;
            }

            .choices {
                display: grid;
                grid-template-columns: 1fr 1fr;
                padding-top: var(--ui-space-4, 8px);
            }

            .choices.single {
                grid-template-columns: 1fr;
            }

            /* A finger's 44 CSS px at every zoom (2.5.5). */
            .action {
                --lib-game-btn-font-size: calc(14px * var(--ui-font-scale, 1));
                min-height: calc(44 * var(--ui-real-px, 1px));
                margin-inline: var(--ui-space-3, 6px);
                padding: var(--ui-space-3, 6px);
            }

            @media (max-height: 500px) {
                .body {
                    margin-bottom: var(--ui-space-1, 2px);
                    line-height: 1.25;
                }

                .facts th,
                .facts td {
                    padding-block: var(--ui-space-1, 2px);
                }
            }
        `,
    ],
})
export class ForeignSaveDialogComponent {
    protected readonly dialogRef = inject<DialogRef<ForeignSaveChoice>>(DialogRef);
    protected readonly rows = FACT_ROWS;
    protected readonly data = inject<ForeignSaveOffer>(DIALOG_DATA);

    /** Dated by the profile's `updatedAt`, as the restore prompt's local column is. */
    protected readonly local = computed(() => summarise(this.data.local, this.data.local.profile.updatedAt));
}
