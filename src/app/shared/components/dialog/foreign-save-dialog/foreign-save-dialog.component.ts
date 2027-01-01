import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslatePipe } from '@ngx-translate/core';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogFootRowDirective } from '../pmd-dialog-frame/pmd-dialog-foot-row.directive';
import { COMMUNITY_LINKS } from '../../../config/community-links.config';
import { FACT_ROWS, summarise, type FactText } from '../save-conflict-dialog/save-conflict-dialog.component';
import { injectText } from '../../../../core/services/i18n/inject-text';
import type { ForeignSaveOffer } from '../../../../core/services/sync/sync.service';

/** Carry the save over to the account signed in, or start a new one there. */
export type ForeignSaveChoice = 'adopt' | 'new';

/**
 * A save that is not the account's own, offered to an account with no save
 * here or in the cloud (`SyncService.foreignSave`). Pushing such a save
 * silently is what used to happen, and it made one player's save another's
 * cloud save (review of #1388, item 1). So the player is asked, with the
 * save's facts in front of them, the way the restore-or-keep prompt does it.
 *
 * A `guest` offer (owner 2026-12-13, doc `account-management.md` §7) is the
 * guest's save: "Move your guest save into this account?", once per guest
 * save. Moving it makes it the account's; starting new leaves it kept on the
 * device for when the player signs out. Its facts are the player's own.
 *
 * A `privateSave` offer is another account's save the browser could not
 * keep a copy of. Another account's save is never shown to this one or
 * carried over to it, so the dialog names no facts and offers a new save
 * only, saying what that costs the other account.
 *
 * Without either, it is the question from before: another account's save,
 * on a device from before owners were recorded.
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
 *
 * The two offers that can be carried over say, before the buttons, how many
 * registered Pokémon would stay behind (`ForeignSaveOffer.registeredLeftBehind`,
 * player report 2026-12-12, owner 2026-12-16): their seals stay on the
 * account that registered them, and only the developer can move them, so the
 * line names where to ask. It names the forum in words rather than linking
 * it: a link above the buttons would take the dialog's first focus.
 */
@Component({
    selector: 'app-foreign-save-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFootRowDirective, PmdDialogFrameComponent, TranslatePipe],
    template: `
        <app-pmd-dialog-frame [label]="labelKey | translate">
            <h2 class="title" pmdDialogHeader>{{ titleKey | translate }}</h2>
            @if (data.guest) {
                <p class="body">
                    {{ 'save_recovery.foreign.body_guest' | translate }}
                    @if (data.kept) {
                        {{ 'save_recovery.foreign.kept_guest' | translate }}
                    } @else {
                        {{ 'save_recovery.foreign.not_kept_guest' | translate }}
                    }
                </p>

                <table class="facts">
                    <caption>{{ 'save_recovery.foreign.caption_guest' | translate }}</caption>
                    <tbody>
                        @for (row of rows; track row.key) {
                            <tr>
                                <th scope="row">{{ row.labelKey | translate }}</th>
                                <td>{{ local()[row.key] }}</td>
                            </tr>
                        }
                    </tbody>
                </table>

                @if (leftBehind > 0) {
                    <p class="left-behind" data-testid="registered-left-behind">
                        {{ leftBehindKey | translate: { count: leftBehind } }}
                        {{ 'save_recovery.left_behind.help' | translate: { server: serverName } }}
                    </p>
                }

                <div class="choices" appPmdDialogFootRow>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="dialogRef.close('adopt')">
                        {{ 'save_recovery.foreign.adopt_guest' | translate }}
                    </button>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="dialogRef.close('new')">
                        {{ 'save_recovery.foreign.start_new' | translate }}
                    </button>
                </div>
            } @else if (data.privateSave) {
                <p class="body">
                    {{ 'save_recovery.foreign.body_other_account' | translate }}
                    {{ 'save_recovery.foreign.not_kept' | translate }}
                </p>

                <div class="choices single" appPmdDialogFootRow>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="dialogRef.close('new')">
                        {{ 'save_recovery.foreign.start_new' | translate }}
                    </button>
                </div>
            } @else if (data.interrupted) {
                <p class="body">
                    {{ 'save_recovery.foreign.body_interrupted' | translate }}
                    @if (data.kept) {
                        {{ 'save_recovery.foreign.kept_interrupted' | translate }}
                    }
                </p>

                <div class="choices single" appPmdDialogFootRow>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="dialogRef.close('new')">
                        {{ 'save_recovery.foreign.start_new' | translate }}
                    </button>
                </div>
            } @else {
                <p class="body">
                    {{ 'save_recovery.foreign.body_other_account' | translate }}
                    @if (data.kept) {
                        {{ 'save_recovery.foreign.kept_other_account' | translate }}
                    } @else {
                        {{ 'save_recovery.foreign.not_kept' | translate }}
                    }
                </p>

                <table class="facts">
                    <caption>{{ 'save_recovery.foreign.caption' | translate }}</caption>
                    <tbody>
                        @for (row of rows; track row.key) {
                            <tr>
                                <th scope="row">{{ row.labelKey | translate }}</th>
                                <td>{{ local()[row.key] }}</td>
                            </tr>
                        }
                    </tbody>
                </table>

                @if (leftBehind > 0) {
                    <p class="left-behind" data-testid="registered-left-behind">
                        {{ leftBehindKey | translate: { count: leftBehind } }}
                        {{ 'save_recovery.left_behind.help' | translate: { server: serverName } }}
                    </p>
                }

                <div class="choices" appPmdDialogFootRow>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="dialogRef.close('adopt')">
                        {{ 'save_recovery.foreign.adopt' | translate }}
                    </button>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="dialogRef.close('new')">
                        {{ 'save_recovery.foreign.start_new' | translate }}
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

            /* The warning: words first, then the warn token (1.4.1). */
            .left-behind {
                margin: var(--ui-space-4, 8px) 0 0;
                padding: var(--ui-space-2, 4px) var(--ui-space-3, 6px);
                border-inline-start: calc(3px * var(--ui-chrome, 1)) solid var(--pmd-warn);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.35;
                color: var(--pmd-warn);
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
    private readonly t: FactText = injectText();
    protected readonly dialogRef = inject<DialogRef<ForeignSaveChoice>>(DialogRef);
    protected readonly rows = FACT_ROWS;
    protected readonly data = inject<ForeignSaveOffer>(DIALOG_DATA);

    /** The dialog's accessible name: which of the questions this is. */
    protected readonly labelKey = this.data.guest
        ? 'save_recovery.foreign.label_guest'
        : this.data.interrupted
          ? 'save_recovery.foreign.label_interrupted'
          : 'save_recovery.foreign.label_other_account';

    /** The heading. One for every branch, because only a top-level child of the frame reaches its header. */
    protected readonly titleKey = this.data.guest
        ? 'save_recovery.foreign.title_guest'
        : this.data.interrupted && !this.data.privateSave
          ? 'save_recovery.foreign.title_interrupted'
          : 'save_recovery.foreign.title_other_account';

    /** Registered Pokémon that would stay on the account that sealed them; 0 says nothing. */
    protected readonly leftBehind = this.data.registeredLeftBehind ?? 0;
    protected readonly leftBehindKey =
        this.leftBehind === 1 ? 'save_recovery.left_behind.count_one' : 'save_recovery.left_behind.count_other';
    protected readonly serverName = inject(COMMUNITY_LINKS).discordServerName;

    /** Dated by the profile's `updatedAt`, as the restore prompt's local column is. */
    protected readonly local = computed(() => summarise(this.data.local, this.data.local.profile.updatedAt, this.t));
}
