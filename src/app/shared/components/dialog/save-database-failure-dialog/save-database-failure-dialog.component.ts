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
import { LibGameButtonDirective } from '@singularity/ngx-ui';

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
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame label="Your save couldn't be opened">
            <h2 class="title">Your save couldn't be opened</h2>
            <p class="body" id="save-db-failure-body">
                The game couldn't open the save stored on this device, so it can't start.
                Reloading often fixes this. If it doesn't, you can restore your cloud save
                instead.
            </p>
            <p class="code">
                Error code: <strong>{{ failure.code }}</strong>
                @if (failure.collection) {
                    <span> ({{ failure.collection }})</span>
                }
            </p>
            @if (failure.storageDeleted) {
                <p class="body">
                    Your browser deleted this site's data while the game was opening your save.
                    Clearing site data, a privacy setting or a cleaner app can do this. Reload
                    to start with a fresh save on this device, or restore your cloud save.
                </p>
            }
            @if (otherTab) {
                <p class="body">
                    The game may be open in another tab or window. Close the others, then
                    reload.
                </p>
            }
            @if (storageFailed()) {
                <p class="body">
                    Your browser couldn't open this site's storage at all, so the game can't
                    fix this from here. Close every browser window, open the browser again
                    and check that this device has free space. In a private window, try a
                    normal one.
                </p>
                <p class="body">
                    If it still fails, clear this site's data in your browser's settings,
                    then sign in to get your cloud save back. Anything not yet saved to the
                    cloud will be lost.
                </p>
            }
            <details class="details">
                <summary>Technical details</summary>
                <p class="detail-text">{{ failure.detail }}</p>
            </details>

            <div class="step" role="status" aria-live="polite">
                @switch (step()) {
                    @case ('sign-in') {
                        <p class="message">
                            Your cloud save belongs to your account. Sign in to restore it.
                        </p>
                        @if (!auth.signInAvailable) {
                            <p class="message">Sign-in isn't available right now.</p>
                        }
                    }
                    @case ('fetching') {
                        <p class="message">Looking for your cloud save…</p>
                    }
                    @case ('confirm') {
                        <p class="message">
                            Found a cloud save for <strong>{{ cloudTeam() }}</strong>, last saved
                            {{ cloudSavedAt() }}.
                        </p>
                        <p class="message">
                            Restoring replaces the save on this device. Anything played on this
                            device since then is lost.
                        </p>
                    }
                    @case ('none') {
                        <p class="message">
                            No cloud save could be fetched for this account. Check your
                            connection and try again, or reload to try this device's save.
                        </p>
                    }
                    @case ('restoring') {
                        <p class="message">Restoring your cloud save…</p>
                    }
                    @case ('restored') {
                        <p class="message">Restored. Reloading…</p>
                    }
                    @case ('failed') {
                        <p class="message">
                            The restore didn't finish{{ restoreCode() ? ' (error code ' + restoreCode() + ')' : '' }}.
                            Your cloud save is unchanged — reload to try again.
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
                            Replace this device's save
                        </button>
                        <button type="button" libGameBtn variant="secondary" class="action" (click)="back()">
                            Back
                        </button>
                    }
                    @case ('restoring') {
                        <button type="button" libGameBtn variant="secondary" class="action" disabled>
                            Restoring…
                        </button>
                    }
                    @case ('restored') {
                        <button type="button" libGameBtn variant="secondary" class="action" disabled>
                            Reloading…
                        </button>
                    }
                    @default {
                        <button type="button" libGameBtn variant="secondary" class="action" (click)="reload()">
                            Reload
                        </button>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [disabled]="step() === 'fetching' || (step() === 'sign-in' && !auth.isSignedIn())"
                            (click)="fetchCloudSave()">
                            @if (step() === 'none' || step() === 'failed') {
                                Try the cloud save again
                            } @else {
                                Restore from your cloud save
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
                font-size: calc(16px * var(--ui-font-scale, 1));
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
