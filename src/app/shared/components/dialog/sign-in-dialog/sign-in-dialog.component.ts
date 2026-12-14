import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    DestroyRef,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { AuthFlowResult, AuthProviderName } from '@singularity/auth-contract';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import type { SignInDialogData } from '../../../../core/services/auth/sign-in-dialog-data';
import { PlayerAliasService } from '../../../../core/services/alias/player-alias.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { PortraitLoaderService } from '../../../lib/portraits/portrait-loader.service';
import { loadSpeciesPortraitUrl, speciesPortrait } from '../../../lib/portraits/species-portrait';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { OnlineUnavailableComponent } from '../../online-unavailable/online-unavailable.component';
import { PmdAccountMenuComponent } from '../../account-menu/pmd-account-menu.component';
import { ONLINE_FEATURES } from '../../../lib/http/online-features';

/**
 * Sign-in (Google, and Twitch and Discord when api-time offers them:
 * `twitchAvailable` and `discordAvailable` follow `GET /auth/providers`) +
 * save sync (doc 09 §2).
 *
 * Discord is the game's own button (`libGameBtn`), so it wears the one focus
 * ring and answers Enter, Space and the pad's A like every other button. A
 * Discord flow that comes back (`data.fromDiscord`) has its own words for an
 * account with no verified email (sign in another way, then link Discord in
 * Settings), for a Discord account that is another player's, and for a link
 * that worked.
 *
 * It is no longer a menu entry of its own: the main menu's Account row was
 * folded into Settings → Account on 2026-11-28 (`AccountSettingsSectionComponent`,
 * which carries the player card, Sign out and its Try again). This dialog is
 * what a Sign in button opens over whatever asked for it: that section, the
 * Post Vault, the Zosma row, and a sign-in flow
 * returning from a redirect (`AuthFlowHostService`). After a successful INTERACTIVE
 * sign-in the restore/push/fork resolution runs from here and the silent
 * cases are narrated in the notice line.
 *
 * It is no longer the only trigger, and it no longer owns the fork choice.
 * Every account session reconciles without this dialog ever opening
 * (`SyncService`, on `PmdAuthService.sessionStarted$`; this dialog's call
 * joins that pass), and the two-save choice is a shared,
 * app-wide prompt (`save-conflict-dialog`) so that a conflict raised where
 * no dialog is open — boot, or a 409 on a checkpoint push — still reaches
 * the player.
 */
/** A provider's own name, the same in every language. */
const PROVIDER_NAMES: Record<AuthProviderName, string> = { google: 'Google', twitch: 'Twitch', discord: 'Discord' };

@Component({
    selector: 'app-sign-in-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, OnlineUnavailableComponent, PmdAccountMenuComponent, PmdDialogFrameComponent, TranslatePipe],
    template: `
        <app-pmd-dialog-frame [label]="'authSignIn.label' | translate">
            <h2 class="title" pmdDialogHeader>{{ 'authSignIn.title' | translate }}</h2>
            <div class="panel">
                <p class="notice" role="status" aria-live="polite" aria-atomic="true">
                    @if (auth.flowResult(); as result) {
                    {{ flowKey(result) | translate: flowParams() }}
                    }
                </p>
                @if (auth.pendingLink(); as pending) {
                @for (provider of pending.existingProviders; track provider) {
                <button type="button" libGameBtn variant="secondary" class="action"
                    [disabled]="auth.flowBusy()" (click)="auth.continuePendingLink(provider)">
                    {{ 'authSignIn.continue' | translate: { provider: providerName(provider) } }}
                </button>
                }
                <button type="button" libGameBtn variant="secondary" class="action"
                    [disabled]="auth.flowBusy()" (click)="cancelLink()">
                    {{ 'authSignIn.cancel' | translate }}
                </button>
                } @else if (auth.flowBusy()) {
                <p class="body">{{ 'authSignIn.loadingLink' | translate }}</p>
                }

                @if (!online) {
                <app-online-unavailable class="body" />
                } @else if (!auth.pendingLink() && !auth.flowBusy()) {
                @if (!auth.signInAvailable && !auth.twitchAvailable() && !auth.discordAvailable()) {
                <p class="body">
                    {{ 'authSignIn.unconfigured' | translate }}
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
                    <span class="account">{{ 'authSignIn.signedInAs' | translate: { email: user.email } }}</span>
                </p>
                <!-- The account menu: Switch account and Sign out. -->
                <app-pmd-account-menu class="account-menu" (switchAccount)="switchAccount()" (signOut)="signOut()" />
                } @else {
                <p class="body" role="status">
                    {{ 'authSignIn.fetchingAccount' | translate }}
                </p>
                <!-- No email yet, so no menu to show it in: Sign out alone. -->
                <button type="button" libGameBtn variant="secondary" class="action" (click)="signOut()">
                    {{ 'authSignIn.signOut' | translate }}
                </button>
                }
                } @else {
                <p class="body">
                    {{ (switching() ? 'authSignIn.switchIntro' : 'authSignIn.intro') | translate }}
                </p>
                @if (auth.signInAvailable) {
                <div #gsiButton class="gsi-host"></div>
                @if (!buttonReady()) {
                <p class="hint">{{ 'authSignIn.loadingGoogle' | translate }}</p>
                } }
                @if (auth.twitchAvailable()) {
                <button type="button" class="twitch-button" (click)="auth.signInWithTwitch()">
                    <img src="twitch-glitch-white.svg" alt="" />
                    {{ 'authSignIn.twitch' | translate }}
                </button>
                }
                @if (auth.discordAvailable()) {
                <button type="button" libGameBtn variant="secondary" class="discord-button"
                    data-testid="sign-in-discord" (click)="auth.signInWithDiscord()">
                    {{ 'authSignIn.discord' | translate }}
                </button>
                }
                } } @if (shownNotice(); as key) {
                <p class="notice" role="status">{{ key | translate }}</p>
                }
            </div>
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
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.75;
            }

            .hint {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.7;
            }

            .gsi-host {
                min-height: calc(44 * var(--ui-real-px, 1px));
                display: flex;
                justify-content: center;
            }

            /* Match GIS large pill: 300 x 40, 14px medium text. White on
               Twitch Purple is 4.64:1 (WCAG relative luminance). */
            .twitch-button {
                align-self: center;
                width: 300px;
                max-width: 100%;
                min-height: 40px;
                border: 0;
                border-radius: 20px;
                background: #9146ff;
                color: #fff;
                font: 500 14px / 1.2 Roboto, Arial, sans-serif;
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 12px;
                cursor: pointer;
            }

            .twitch-button img {
                width: 18px;
                height: 21px;
            }

            /* The same width as the Google and Twitch pills above it. */
            .discord-button {
                align-self: center;
                width: 300px;
                max-width: 100%;
            }

            .action {
                padding: 8px 14px;
            }

            .account-menu {
                align-self: flex-start;
            }

            .notice {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }
        `,
    ],
})
export class SignInDialogComponent {
    protected readonly flowKeys: Record<AuthFlowResult, string> = {
        signed_in: 'authSignIn.signedInRedirect',
        linked: 'authSignIn.linked',
        link_required: 'authSignIn.linkRequired',
        email_unverified: 'authSignIn.emailUnverified',
        denied: 'authSignIn.denied',
        link_mismatch: 'authSignIn.linkMismatch',
        identity_in_use: 'authSignIn.identityInUse',
        not_configured: 'authSignIn.notConfigured',
        provider_unavailable: 'authSignIn.providerUnavailable',
    };

    /** A Discord flow's own notices, where Discord needs saying by name. */
    protected readonly discordFlowKeys: Partial<Record<AuthFlowResult, string>> = {
        linked: 'authSignIn.discordLinked',
        email_unverified: 'authSignIn.discordEmailUnverified',
        identity_in_use: 'authSignIn.discordIdentityInUse',
        not_configured: 'authSignIn.discordNotConfigured',
    };

    /**
     * The notice for a flow result. A Twitch sign-in that came back
     * `not_configured` (api-time's switch is off, or its Twitch credentials
     * are missing) says so by name and offers the two ways in that work. A
     * Discord sign-in or link names Discord the same way.
     */
    protected flowKey(result: AuthFlowResult): string {
        if (this.data?.fromDiscord) {
            const discordKey = this.discordFlowKeys[result];
            if (discordKey) return discordKey;
        }
        if (result === 'not_configured' && this.data?.fromTwitch) return 'authSignIn.twitchNotConfigured';
        return this.flowKeys[result];
    }

    protected providerName(provider: AuthProviderName): string {
        return PROVIDER_NAMES[provider];
    }

    protected flowParams(): { email: string; provider: string } {
        const pending = this.auth.pendingLink();
        return {
            email: pending?.emailHint ?? '',
            provider: pending ? pending.existingProviders.map(p => this.providerName(p)).join(', ') : '',
        };
    }

    protected async cancelLink(): Promise<void> {
        if (await this.auth.cancelPendingLink()) this.dialogRef.close();
    }

    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly data = inject<SignInDialogData | null>(DIALOG_DATA, { optional: true });
    protected readonly auth = inject(PmdAuthService);
    /** False in the community build: no server, so nothing here but the notice. */
    protected readonly online = inject(ONLINE_FEATURES);
    protected readonly alias = inject(PlayerAliasService);
    private readonly sync = inject(SyncService);
    private readonly portraits = inject(PortraitLoaderService);

    private readonly gsiButton = viewChild<ElementRef<HTMLElement>>('gsiButton');
    /** The host we already rendered into — renders exactly once per element. */
    private renderedHost: HTMLElement | null = null;

    protected readonly buttonReady = signal(false);
    protected readonly notice = signal('');
    /** Sign out was pressed here; the line below follows it until api-time answers. */
    private readonly signingOut = signal(false);
    /**
     * Switch account was chosen, here or in the account menu that opened
     * this dialog (`SignInDialogData.switchAccount`): signed out, the intro
     * asks for the account to sign in with.
     */
    protected readonly switching = signal(false);
    /**
     * The sign-out's own line while one pressed here is open: "Signing out…",
     * then "Signed out", or, when api-time could not be reached, that this
     * device is still signed in (the Sign out button above is the retry).
     */
    protected readonly shownNotice = computed(() => {
        if (this.signingOut()) {
            const logout = this.auth.logoutState();
            if (logout === 'failed') return 'authSignIn.signOutFailed';
            if (logout === 'signing-out') return 'authSignIn.signingOut';
            if (!this.auth.isSignedIn()) return 'authSignIn.signedOut';
        }
        return this.notice();
    });
    /** The pseudonym's portrait; null while loading, and if the art is missing. */
    protected readonly portraitUrl = signal<string | null>(null);

    constructor() {
        if (this.data?.switchAccount) this.switching.set(true);
        if (this.online) void this.auth.loadAuthProviders();
        const onSignedIn = () => void this.resolveSaves();
        this.auth.onSignedIn = onSignedIn;
        inject(DestroyRef).onDestroy(() => {
            if (this.auth.onSignedIn === onSignedIn) this.auth.onSignedIn = undefined;
            // Switch account that ends here with nobody signed in is a sign-out.
            this.auth.signInClosed();
        });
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
        if (this.auth.logoutState() === 'signing-out') return;
        this.switching.set(false);
        this.auth.signOut();
        this.afterSignOutStarted();
    }

    /**
     * Switch account, from the account menu: this session ends
     * (`PmdAuthService.switchAccount`), and once api-time confirmed that,
     * this dialog's signed-out view is the next sign-in: Google's button
     * opens Google's account picker, with auto-select already off
     * (`AuthFlowHostService.openSwitchAccount`, which sees this dialog open
     * and stacks no second one).
     */
    protected switchAccount(): void {
        if (this.auth.logoutState() === 'signing-out') return;
        this.switching.set(true);
        this.auth.switchAccount();
        this.afterSignOutStarted();
    }

    /** What Sign out and Switch account both leave behind on this dialog. */
    private afterSignOutStarted(): void {
        // The next account to sign in on this device is a different player
        // with a different pseudonym; a stale one on the account line would
        // be the wrong name on the right email.
        this.alias.reset();
        this.portraitUrl.set(null);
        this.buttonReady.set(false);
        this.notice.set('');
        this.signingOut.set(true);
        // No re-render here: the signed-out branch brings a fresh host with
        // it, and the effect above renders into whatever host it is handed.
    }

    /**
     * One static portrait, the partner-select pattern: best-effort, cached by
     * the loader, and a missing variant just leaves the byline unillustrated.
     */
    private async loadPortrait(species: string): Promise<void> {
        // No portrait: the name still reads. The pseudonym's avatar is a
        // species the player picked, not a Pokémon they have: no coat.
        const url = await loadSpeciesPortraitUrl(this.portraits, speciesPortrait(species));
        if (url) this.portraitUrl.set(url);
    }

    private async resolveSaves(): Promise<void> {
        this.signingOut.set(false);
        this.notice.set('authSignIn.checkingSaves');
        const result = await this.sync.resolveOnLogin();
        switch (result.action) {
            case 'push':
                this.notice.set('authSignIn.saveBackedUp');
                break;
            case 'restore-silent':
                this.notice.set('authSignIn.saveRestored');
                break;
            case 'in-sync':
                // The cloud already holds the snapshot this device agreed
                // with, and nothing has moved since — the case that used to
                // be mis-read as a conflict and asked about on every refresh.
                this.notice.set('authSignIn.saveUpToDate');
                break;
            case 'offer-adopt':
                // This device's save is another account's, and this one has
                // no cloud save: the app-wide prompt asks what to do with it.
                this.notice.set('authSignIn.saveOtherAccount');
                break;
            case 'offer-restore':
                // The choice itself belongs to the app-wide prompt, which is
                // already opening over this dialog: it shows both saves' team,
                // size, money and dates, and it is the SAME prompt a boot-time
                // conflict or a mid-session 409 raises. Two copies of a
                // destructive either/or is one copy too many.
                this.notice.set('authSignIn.saveConflict');
                break;
            case 'offline':
                this.notice.set('authSignIn.syncOffline');
                break;
        }
    }
}
