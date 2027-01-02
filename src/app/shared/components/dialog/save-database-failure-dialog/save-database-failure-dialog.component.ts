import {
    ChangeDetectionStrategy,
    Component,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { PAGE_RELOAD } from '../../../lib/page/page-reload';
import {
    OTHER_TAB_CODES,
    type SaveDatabaseOpenError,
} from '../../../../core/services/database/open-save-database';
import { isQuotaExceededError } from '../../../../core/services/database/save-storage-unavailable';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * Where the "Restore from your cloud save" branch is.
 *
 * - `choose` — the two actions, nothing started.
 * - `sign-in` — no session on this device; a cloud save needs one.
 * - `fetching` — pulling the snapshot. Nothing local has been touched.
 * - `confirm` — the snapshot is in hand; the player sees whose and how old
 *   before agreeing to replace this device's save with it.
 * - `none` — no snapshot could be fetched (none stored, or unreachable).
 * - `restoring` — the local database is being recreated and filled.
 * - `restored` — done; the page is reloading.
 * - `failed` — the restore itself failed after the local save was removed.
 */
export type RecoveryStep =
    | 'choose'
    | 'sign-in'
    | 'fetching'
    | 'confirm'
    | 'none'
    | 'restoring'
    | 'restored'
    | 'failed';

/**
 * The screen a player gets instead of a dead Play button when the save
 * database will not open (2026-09-28: every returning player's boot died on
 * a migration, and the only sign was a menu that did nothing).
 *
 * It says so, shows the error code and the collection (what support needs,
 * and what the tracker files it under), and offers the ways out:
 *
 * - **Reload** — most failures are transient (another tab mid-migration, a
 *   migration a previous boot left in ERROR, which the next open resets).
 * - **Reload, when the browser deleted the save while it opened**
 *   (`storageDeleted`, PMD-ONLINE-15): the dialog says so, and the reload
 *   opens a fresh save.
 * - **Neither, when the browser's storage itself is broken** — both lead back
 *   here, so the dialog adds what to do in the browser (`storageFailed`).
 * - **Free up space, then reload, when the device's storage is full**
 *   (`storageFull`, #8456): a line of its own instead of the general one, and
 *   never the advice to clear the site's data, which is where the save is.
 * - **Restore from your cloud save** — fetch the `pmd/save` snapshot FIRST,
 *   show whose save it is and when it was made, and only on a second, explicit
 *   yes delete the local database and import it
 *   (`SyncService.restoreIntoRecreatedDatabase`), then reload. A player with
 *   no session is offered Google sign-in in place, since the title menu's
 *   sign-in is behind this dialog.
 *
 * `alertdialog` with no dismiss: there is nothing behind it that works.
 * Focus moves to the first action of every new step, and each step's message
 * is a live region, so a screen reader hears what changed and a pad or a
 * keyboard is never left on a button that just disappeared.
 */
@Component({
    selector: 'app-save-database-failure-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, TranslatePipe],
    template: `
        <app-pmd-dialog-frame [label]="'save_recovery.db_failure.title' | translate">
            <h2 class="title" pmdDialogHeader>{{ 'save_recovery.db_failure.title' | translate }}</h2>
            <p class="body" id="save-db-failure-body">
                @if (storageFull()) {
                    {{ 'save_recovery.db_failure.body_storage_full' | translate }}
                } @else {
                    {{ 'save_recovery.db_failure.body' | translate }}
                }
            </p>
            <p class="code">
                {{ 'save_recovery.db_failure.error_code' | translate }} <strong>{{ failure.code }}</strong>
                @if (failure.collection) {
                    <span> ({{ failure.collection }})</span>
                }
            </p>
            @if (failure.storageDeleted) {
                <p class="body">
                    {{ 'save_recovery.db_failure.storage_deleted' | translate }}
                </p>
            }
            @if (otherTab) {
                <p class="body">
                    {{ 'save_recovery.db_failure.other_tab' | translate }}
                </p>
            }
            @if (storageFailed()) {
                <p class="body">
                    {{ 'save_recovery.db_failure.storage_failed' | translate }}
                </p>
                @if (!storageFull()) {
                    <p class="body">
                        {{ 'save_recovery.db_failure.storage_failed_last_resort' | translate }}
                    </p>
                }
            }
            <details class="details">
                <summary>{{ 'save_recovery.db_failure.technical_details' | translate }}</summary>
                <p class="detail-text">{{ failure.detail }}</p>
            </details>

            <div class="step" role="status" aria-live="polite">
                @switch (step()) {
                    @case ('sign-in') {
                        <p class="message">
                            {{ 'save_recovery.db_failure.sign_in_needed' | translate }}
                        </p>
                        @if (!auth.signInAvailable) {
                            <p class="message">{{ 'save_recovery.db_failure.sign_in_unavailable' | translate }}</p>
                        }
                    }
                    @case ('fetching') {
                        <p class="message">{{ 'save_recovery.db_failure.fetching' | translate }}</p>
                    }
                    @case ('confirm') {
                        <p class="message">
                            {{ 'save_recovery.db_failure.found' | translate: { team: cloudTeam(), time: cloudSavedAt() } }}
                        </p>
                        <p class="message">
                            {{ 'save_recovery.db_failure.replace_warning' | translate }}
                        </p>
                    }
                    @case ('none') {
                        <p class="message">
                            {{ 'save_recovery.db_failure.none' | translate }}
                        </p>
                    }
                    @case ('restoring') {
                        <p class="message">{{ 'save_recovery.db_failure.restoring' | translate }}</p>
                    }
                    @case ('restored') {
                        <p class="message">{{ 'save_recovery.db_failure.restored' | translate }}</p>
                    }
                    @case ('failed') {
                        <p class="message">
                            @if (restoreCode(); as code) {
                                {{ 'save_recovery.db_failure.failed_with_code' | translate: { code } }}
                            } @else {
                                {{ 'save_recovery.db_failure.failed' | translate }}
                            }
                        </p>
                    }
                }
            </div>

            <!-- Kept in the DOM while signed out, not rendered by an if block:
                 Google's button is drawn into this element. -->
            <div
                #gsiButton
                class="gsi-host"
                [hidden]="step() !== 'sign-in' || auth.isSignedIn()"></div>

            <div class="actions" pmdDialogFooter #actions>
                @switch (step()) {
                    @case ('confirm') {
                        <button type="button" libGameBtn variant="secondary" class="action" (click)="restore()">
                            {{ 'save_recovery.db_failure.replace' | translate }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" class="action" (click)="back()">
                            {{ 'save_recovery.db_failure.back' | translate }}
                        </button>
                    }
                    @case ('restoring') {
                        <button type="button" libGameBtn variant="secondary" class="action" disabled>
                            {{ 'save_recovery.db_failure.restoring_button' | translate }}
                        </button>
                    }
                    @case ('restored') {
                        <button type="button" libGameBtn variant="secondary" class="action" disabled>
                            {{ 'save_recovery.db_failure.reloading' | translate }}
                        </button>
                    }
                    @default {
                        <button type="button" libGameBtn variant="secondary" class="action" (click)="reload()">
                            {{ 'save_recovery.db_failure.reload' | translate }}
                        </button>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [disabled]="step() === 'fetching' || (step() === 'sign-in' && !auth.isSignedIn())"
                            (click)="fetchCloudSave()">
                            @if (step() === 'none' || step() === 'failed') {
                                {{ 'save_recovery.db_failure.retry_cloud' | translate }}
                            } @else {
                                {{ 'save_recovery.db_failure.restore_cloud' | translate }}
                            }
                        </button>
                    }
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 480px;
            }

            .title {
                margin: 0 0 8px;
            }

            .body,
            .code,
            .message {
                margin: 0 0 10px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .details {
                margin: 0 0 10px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }

            .details summary {
                cursor: pointer;
            }

            /* The detail is RxDB's message, which can be one long unbroken
               token; wrap it anywhere rather than widen the pane. */
            .detail-text {
                margin: 4px 0 0;
                overflow-wrap: anywhere;
                opacity: 0.8;
            }

            .step:empty {
                display: none;
            }

            .gsi-host {
                min-height: calc(44 * var(--ui-real-px, 1px));
                margin: 0 0 10px;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
            }

            .action {
                padding: 8px 12px;
                /* WCAG 2.5.8: a comfortable target on touch as well. */
                min-height: calc(44 * var(--ui-real-px, 1px));
            }
        `,
    ],
})
export class SaveDatabaseFailureDialogComponent {
    protected readonly failure = inject<SaveDatabaseOpenError>(DIALOG_DATA);
    protected readonly otherTab = OTHER_TAB_CODES.includes(this.failure.code);
    protected readonly auth = inject(PmdAuthService);
    private readonly sync = inject(SyncService);
    private readonly db = inject(DatabaseService);
    private readonly reloadPage = inject(PAGE_RELOAD);
    private readonly crashReports = inject(CrashReportService);
    private readonly injector = inject(Injector);

    private readonly gsiButton = viewChild.required<ElementRef<HTMLElement>>('gsiButton');
    private readonly actions = viewChild.required<ElementRef<HTMLElement>>('actions');

    protected readonly step = signal<RecoveryStep>('choose');
    private readonly cloud = signal<PmdSaveBlob | null>(null);
    protected readonly restoreCode = signal<string | null>(null);
    private renderedSignIn = false;

    /**
     * The browser's storage never came up, at boot or on the restore's own
     * open. Reload and restore both end here again, so the dialog has to
     * name the way out that is outside the game (2026-10-12: a player was
     * left with two buttons that each led back to this screen).
     */
    protected readonly storageFailed = computed(
        () => this.failure.storageFailed || (this.db.openFailure()?.storageFailed ?? false),
    );

    /**
     * The device had no room to open the save, and the save is still on it.
     * Read off the browser's error, not the code: a fold's failure
     * (`FOLD_FAILED`) has the full storage inside it. Not once the browser
     * deleted the save, or a restore from here began replacing it
     * (`DatabaseService.recreated`): the line says the save is still there.
     */
    protected readonly storageFull = computed(
        () => !this.failure.storageDeleted && !this.db.recreated() && isQuotaExceededError(this.failure.source),
    );

    protected readonly cloudTeam = () => this.cloud()?.profile.teamName ?? '';
    protected readonly cloudSavedAt = () => {
        const savedAt = this.cloud()?.savedAt;
        return savedAt ? new Date(savedAt).toLocaleString() : '';
    };

    constructor() {
        // Signed in from inside this dialog: carry straight on to the fetch
        // the player asked for, rather than making them press Restore twice.
        effect(() => {
            if (this.step() === 'sign-in' && this.auth.isSignedIn()) void this.fetchCloudSave();
        });
    }

    protected reload(): void {
        this.reloadPage();
    }

    protected back(): void {
        this.cloud.set(null);
        this.go('choose');
    }

    protected async fetchCloudSave(): Promise<void> {
        if (!this.auth.isSignedIn()) {
            this.go('sign-in');
            if (!this.renderedSignIn) {
                this.renderedSignIn = true;
                void this.auth.renderSignInButton(this.gsiButton().nativeElement);
            }
            return;
        }
        this.go('fetching');
        const blob = await this.sync.pullSnapshot();
        this.cloud.set(blob);
        this.go(blob ? 'confirm' : 'none');
    }

    protected async restore(): Promise<void> {
        const blob = this.cloud();
        if (!blob) return;
        this.go('restoring');
        let restored = false;
        try {
            restored = await this.sync.restoreIntoRecreatedDatabase(blob);
        } catch (error) {
            // Reported, not just logged: the open failure that brought this
            // dialog up is already filed (`DatabaseService`), and a restore
            // that fails after it is the one outcome that leaves a player
            // with no save at all. Reporting cannot throw into the dialog, so
            // the failed step below still shows.
            this.crashReports.reportRejection('save-db-recovery/restore')(error);
        }
        if (restored) {
            this.go('restored');
            this.reloadPage();
            return;
        }
        this.restoreCode.set(this.db.openFailure()?.code ?? null);
        this.go('failed');
    }

    /** Change step, then put focus on the new step's first action. */
    private go(step: RecoveryStep): void {
        this.step.set(step);
        afterNextRender(
            () => {
                const first = this.actions().nativeElement.querySelector<HTMLButtonElement>(
                    'button:not([disabled])',
                );
                first?.focus();
            },
            { injector: this.injector },
        );
    }
}
