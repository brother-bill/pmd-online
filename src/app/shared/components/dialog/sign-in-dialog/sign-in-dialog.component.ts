import {
    ChangeDetectionStrategy,
    Component,
    effect,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { PlayerAliasService } from '../../../../core/services/alias/player-alias.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { getPMDSpriteInfo } from '../../../lib/pokemon-data';

/**
 * Google sign-in + save sync (doc 09 §2). After a successful INTERACTIVE
 * sign-in the restore/push/fork resolution runs from here and the silent
 * cases are narrated in the notice line.
 *
 * It is no longer the only trigger, and it no longer owns the fork choice.
 * A restored session reconciles at boot without this dialog ever opening
 * (`SyncService`'s constructor), and the two-save choice is a shared,
 * app-wide prompt (`save-conflict-dialog`) so that a conflict raised where
 * no dialog is open — boot, or a 409 on a checkpoint push — still reaches
 * the player.
 */
@Component({
    selector: 'app-sign-in-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame label="Account and cloud saves">
            <div class="panel">
                <h2 class="title">Account</h2>

                @if (!auth.signInAvailable) {
                <p class="body">
                    Sign-in isn't configured in this build (missing Google client id). Your save
                    lives safely on this device.
                </p>
                } @else if (auth.isSignedIn()) {
                <!-- Signed in is the session; the NAME is a separate fetch, so the
                 two are rendered as the two facts they are rather than one. -->
                @if (auth.user(); as user) {
                <p class="body">
                    <!-- The pseudonym is who other players see, so it leads; the
                     email is the account, and is shown to its owner only. -->
                    @if (alias.alias(); as me) {
                    <span class="me">
                        @if (portraitUrl(); as url) {
                        <img class="me-portrait" [src]="url" alt="" />
                        }
                        <strong>{{ me.name }}</strong>
                    </span>
                    }
                    <span class="account">Signed in as {{ user.email }}</span>
                </p>
                } @else {
                <p class="body" role="status">
                    Signed in on this device — still fetching your account details.
                </p>
                }
                <button type="button" class="pmd-button action" (click)="signOut()">
                    Sign out
                </button>
                } @else {
                <p class="body">
                    Sign in to back up your rescue team and enable rescues between players.
                </p>
                <div #gsiButton class="gsi-host"></div>
                @if (!buttonReady()) {
                <p class="hint">Loading Google sign-in…</p>
                } } @if (notice()) {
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

            .me {
                display: flex;
                align-items: center;
                gap: 8px;
            }

            .me-portrait {
                width: 32px;
                height: 32px;
                image-rendering: pixelated;
            }

            /* The account line is secondary to the pseudonym above it: the
               name other players read is the headline, the address that
               signs you in is the footnote. */
            .account {
                display: block;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.75;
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

            .action {
                padding: 8px 14px;
            }

            .action.close {
                align-self: flex-end;
                margin-top: 10px;
            }

            .notice {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: var(--pmd-info);
            }
        `,
    ],
})
export class SignInDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly auth = inject(PmdAuthService);
    protected readonly alias = inject(PlayerAliasService);
    private readonly sync = inject(SyncService);
    private readonly portraits = inject(PortraitLoaderService);

    private readonly gsiButton = viewChild<ElementRef<HTMLElement>>('gsiButton');
    /** The host we already rendered into — renders exactly once per element. */
    private renderedHost: HTMLElement | null = null;

    protected readonly buttonReady = signal(false);
    protected readonly notice = signal('');
    /** The pseudonym's portrait; null while loading, and if the art is missing. */
    protected readonly portraitUrl = signal<string | null>(null);

    constructor() {
        this.auth.onSignedIn = () => void this.resolveSaves();
        // The pseudonym is a fetch, and the account branch is the only place
        // it is shown — ask for it whenever this dialog is open and signed in,
        // which covers a session restored after the dialog was built.
        effect(() => {
            if (!this.auth.isSignedIn()) return;
            void this.alias.load().then(me => {
                if (me) void this.loadPortrait(me.avatar);
            });
        });
        // The host only exists in the signed-out branch, and that branch can
        // be entered long after the view first settles: a restored session
        // that the server rejects, or a sign-out from this very dialog. So
        // the button is rendered whenever a host appears, not once on init.
        effect(() => {
            const host = this.gsiButton()?.nativeElement ?? null;
            if (!host || this.auth.isSignedIn() || host === this.renderedHost) return;
            this.renderedHost = host;
            void this.auth.renderSignInButton(host).then(ok => this.buttonReady.set(ok));
        });
    }

    protected signOut(): void {
        this.auth.signOut();
        // The next account to sign in on this device is a different player
        // with a different pseudonym; a stale one on the account line would
        // be the wrong name on the right email.
        this.alias.reset();
        this.portraitUrl.set(null);
        this.buttonReady.set(false);
        this.notice.set('Signed out. Your save stays on this device.');
        // No re-render here: the signed-out branch brings a fresh host with
        // it, and the effect above renders into whatever host it is handed.
    }

    /**
     * One static portrait, the partner-select pattern: best-effort, cached by
     * the loader, and a missing variant just leaves the byline unillustrated.
     */
    private async loadPortrait(species: string): Promise<void> {
        try {
            const id = getPMDSpriteInfo(species).spriteId;
            const { variant } = await this.portraits.getTraitsForVariant(id);
            if (!variant || variant.traits.length === 0) return;
            const trait =
                variant.traits.find(t => t.toLowerCase() === 'normal') ?? variant.traits[0];
            await this.portraits.preloadTraits(id, variant, [trait]);
            this.portraitUrl.set(this.portraits.buildImageUrl(id, variant, trait));
        } catch {
            /* no portrait — the name still reads */
        }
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
            case 'in-sync':
                // The cloud already holds the snapshot this device agreed
                // with, and nothing has moved since — the case that used to
                // be mis-read as a conflict and asked about on every refresh.
                this.notice.set('Cloud save is already up to date.');
                break;
            case 'offer-restore':
                // The choice itself belongs to the app-wide prompt, which is
                // already opening over this dialog: it shows both saves' team,
                // size, money and dates, and it is the SAME prompt a boot-time
                // conflict or a mid-session 409 raises. Two copies of a
                // destructive either/or is one copy too many.
                this.notice.set('Two saves to choose between — see the prompt.');
                break;
            case 'offline':
                this.notice.set('Signed in — cloud sync will retry when reachable.');
                break;
        }
    }
}
