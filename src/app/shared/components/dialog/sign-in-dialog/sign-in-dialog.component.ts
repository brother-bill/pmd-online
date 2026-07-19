import {
    ChangeDetectionStrategy,
    Component,
    ViewChild,
    inject,
    signal,
} from '@angular/core';
import type { AfterViewInit, ElementRef } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { SyncService } from '../../../../core/services/sync/sync.service';

/**
 * Google sign-in + save sync (doc 09 §2). After a successful sign-in the
 * restore/push/fork resolution runs right here: silent cases narrate what
 * happened; a fork shows both saves and lets the player choose.
 */
@Component({
    selector: 'app-sign-in-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame role="dialog" aria-label="Account and cloud saves">
            <div class="panel">
            <h2 class="title">Account</h2>

            @if (!auth.signInAvailable) {
            <p class="body">
                Sign-in isn't configured in this build (missing Google client id). Your save
                lives safely on this device.
            </p>
            } @else if (auth.isSignedIn()) {
            <p class="body">
                Signed in as <strong>{{ auth.user()?.name }}</strong>
                <small>({{ auth.user()?.email }})</small>
            </p>
            @if (fork(); as blob) {
            <p class="body">
                A cloud save from <strong>{{ forkDate(blob) }}</strong> is newer than this
                device's save. Which one do you want to keep?
            </p>
            <div class="actions">
                <button type="button" class="pmd-button action primary" (click)="restoreCloud(blob)">
                    Use cloud save ({{ blob.profile.teamName }})
                </button>
                <button type="button" class="pmd-button action" (click)="keepLocal()">
                    Keep this device's save
                </button>
            </div>
            } @else {
            <button type="button" class="pmd-button action" (click)="signOut()">Sign out</button>
            } } @else {
            <p class="body">
                Sign in to back up your rescue team and enable rescues between players.
            </p>
            <div #gsiButton class="gsi-host"></div>
            @if (!buttonReady()) {
            <p class="hint">Loading Google sign-in…</p>
            } }

            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }
            </div>
            <button
                pmdDialogFooter
                type="button"
                class="pmd-button action close"
                (click)="dialogRef.close()">
                Close
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 400px;
            }

            .panel {
                display: flex;
                flex-direction: column;
                gap: 10px;
            }

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .hint {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.7;
            }

            .gsi-host {
                min-height: 44px;
                display: flex;
                justify-content: center;
            }

            .actions {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .action {
                padding: 8px 14px;
            }

            .action.primary {
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
            }

            .action.close {
                align-self: flex-end;
                margin-top: 10px;
            }

            .notice {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }
        `,
    ],
})
export class SignInDialogComponent implements AfterViewInit {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly auth = inject(PmdAuthService);
    private readonly sync = inject(SyncService);

    @ViewChild('gsiButton') gsiButton?: ElementRef<HTMLElement>;

    protected readonly buttonReady = signal(false);
    protected readonly notice = signal('');
    protected readonly fork = signal<PmdSaveBlob | null>(null);

    ngAfterViewInit(): void {
        this.auth.onSignedIn = () => void this.resolveSaves();
        if (!this.auth.isSignedIn() && this.gsiButton) {
            void this.auth
                .renderSignInButton(this.gsiButton.nativeElement)
                .then(ok => this.buttonReady.set(ok));
        }
    }

    protected forkDate(blob: PmdSaveBlob): string {
        return new Date(blob.savedAt).toLocaleString();
    }

    protected async restoreCloud(blob: PmdSaveBlob): Promise<void> {
        await this.sync.restoreFromServer(blob);
        this.fork.set(null);
        this.notice.set('Cloud save restored! Return to the main menu to continue.');
    }

    protected async keepLocal(): Promise<void> {
        this.fork.set(null);
        const pushed = await this.sync.pushSnapshot();
        this.notice.set(
            pushed
                ? 'Kept this device’s save and backed it up to the cloud.'
                : 'Kept this device’s save (cloud backup will retry later).',
        );
    }

    protected signOut(): void {
        this.auth.signOut();
        this.fork.set(null);
        this.notice.set('Signed out. Your save stays on this device.');
        // Re-render the button for a fresh sign-in
        setTimeout(() => {
            if (this.gsiButton) {
                void this.auth
                    .renderSignInButton(this.gsiButton.nativeElement)
                    .then(ok => this.buttonReady.set(ok));
            }
        });
    }

    private async resolveSaves(): Promise<void> {
        this.notice.set('Checking cloud saves…');
        const result = await this.sync.resolveOnLogin();
        switch (result.action) {
            case 'push':
                this.notice.set('Save backed up to the cloud.');
                break;
            case 'restore-silent':
                this.notice.set('Cloud save restored to this device!');
                break;
            case 'offer-restore':
                this.notice.set('');
                this.fork.set(result.serverBlob);
                break;
            case 'offline':
                this.notice.set('Signed in — cloud sync will retry when reachable.');
                break;
        }
    }
}
