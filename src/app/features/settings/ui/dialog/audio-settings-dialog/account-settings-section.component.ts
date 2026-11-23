import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { PlayerAliasService } from '../../../../../core/services/alias/player-alias.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SignInDialogComponent } from '../../../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component';
import { OnlineUnavailableComponent } from '../../../../../shared/components/online-unavailable/online-unavailable.component';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';

/**
 * What the section says about this device's account.
 *
 * - `signed-out`: no session. Progress lives on this device only.
 * - `checking`: a stored session whose profile is still being fetched at boot.
 * - `signed-in`: a session and its profile (the email is shown).
 * - `unreachable`: a session whose profile could not be fetched. The service
 *   keeps a session it could not validate (an unreachable api-time is not
 *   evidence against it), so the player is still signed in. The account
 *   details are what is missing.
 * - `signing-out`: Sign out was pressed and api-time has not answered yet.
 *   Still signed in: the session cookies are cleared by that answer.
 * - `sign-out-failed`: api-time could not be reached, so the cookies are
 *   still set and a reload would sign the player straight back in. Said
 *   plainly, with the one button turned into the retry (review of #1386: a
 *   screen saying "signed out" over a live session is the failure that
 *   matters on a shared computer).
 */
export type AccountSectionState = 'signed-out' | 'checking' | 'signed-in' | 'unreachable' | 'signing-out' | 'sign-out-failed';

/**
 * Settings → Account (owner, 2026-11-10), the dialog's FIRST section, so a
 * player can see at a glance whether this device is signed in. Before this,
 * the main menu's sign-in button was the only place that said so. Sessions
 * moving to cookies (#3928) will sign every player out once, and this is
 * where they will see it.
 *
 * It reads `PmdAuthService` through its public signals and calls
 * `signOut()`, nothing else, so the port to the ngx-auth cookie session only
 * has to keep those names. Signing IN is the existing sign-in dialog,
 * stacked over Settings, which owns Google, Twitch and the save sync that
 * follows. The account line is that dialog's own (`authSignIn.signedInAs`):
 * the email, shown to its owner only, never a provider's display name.
 *
 * One button, whose words and action follow the state. Focus therefore stays
 * on it across a sign-out, or a sign-in finished in the stacked dialog, and
 * the line it is described by is a polite live region, so the change is
 * spoken. Being first in the dialog, it is also where the dialog's initial
 * focus lands, so Sign out asks first: an A or Enter carried in from the
 * menu that opened Settings must not sign anybody out. A sign-out api-time
 * never confirmed turns it into Try again, which does not ask again (the
 * player already said yes); while one is in flight it is `aria-disabled`,
 * never `disabled`, so it keeps focus.
 *
 * Screen space inside a CDK pane, so real px, like the dialog's own rows.
 */
@Component({
    selector: 'app-account-settings-section',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, OnlineUnavailableComponent],
    template: `
        <section aria-labelledby="account-section-title">
            <h2 id="account-section-title" class="title">{{ t('story.settings.account.title') }}</h2>
            @if (!online) {
            <app-online-unavailable class="account-row" data-state="unavailable" />
            } @else {
            <div class="account-row">
                <p
                    id="account-section-state"
                    class="account-state"
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                    [attr.data-state]="state()">
                    {{ statusText() }}
                </p>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="account-action"
                    data-testid="settings-account-action"
                    aria-describedby="account-section-state"
                    [attr.aria-disabled]="state() === 'signing-out' ? 'true' : null"
                    (click)="onAction()">
                    {{ actionLabel() }}
                </button>
            </div>
            }
        </section>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            /* The first heading in the dialog: no rule above it. */
            .title {
                margin: 0 0 calc(14px * var(--ui-chrome, 1));
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .account-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: calc(10px * var(--ui-chrome, 1));
                margin-bottom: var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .account-state {
                flex: 1;
                min-width: 0;
                margin: 0;
                overflow-wrap: anywhere;
            }

            .account-action {
                flex: none;
            }
        `,
    ],
})
export class AccountSettingsSectionComponent {
    protected readonly auth = inject(PmdAuthService);
    /** False in the community build: no account to show, only the notice. */
    protected readonly online = inject(ONLINE_FEATURES);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly aliases = inject(PlayerAliasService);

    protected readonly signedIn = computed(() => this.auth.isSignedIn());

    readonly state = computed<AccountSectionState>(() => {
        if (!this.auth.isSignedIn()) return 'signed-out';
        const logout = this.auth.logoutState();
        if (logout === 'signing-out') return 'signing-out';
        if (logout === 'failed') return 'sign-out-failed';
        if (this.auth.user()) return 'signed-in';
        return this.auth.resolving() ? 'checking' : 'unreachable';
    });

    /** A method, like the dialog's own lines: the language is not a signal. */
    protected statusText(): string {
        switch (this.state()) {
            case 'signed-in':
                return this.trans.instant('authSignIn.signedInAs', { email: this.auth.user()?.email ?? '' }) as string;
            case 'checking':
                return this.t('story.settings.account.checking');
            case 'unreachable':
                return this.t('story.settings.account.unreachable');
            case 'signed-out':
                return this.t('story.settings.account.signedOut');
            case 'signing-out':
                return this.t('story.settings.account.signingOut');
            case 'sign-out-failed':
                return this.t('story.settings.account.signOutFailed');
        }
    }

    protected actionLabel(): string {
        switch (this.state()) {
            case 'signed-out':
                return this.t('story.settings.account.signIn');
            case 'sign-out-failed':
                return this.t('story.settings.account.retrySignOut');
            default:
                return this.t('authSignIn.signOut');
        }
    }

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }

    protected onAction(): void {
        switch (this.state()) {
            case 'signed-out':
                this.signIn();
                return;
            case 'signing-out':
                return; // api-time has not answered the press yet
            case 'sign-out-failed':
                // Already confirmed once: this is the same sign-out, again.
                this.auth.signOut();
                return;
            default:
                void this.signOut();
        }
    }

    /** The existing sign-in dialog, over Settings, so closing it lands back here. */
    private signIn(): void {
        this.dialogs.open(SignInDialogComponent);
    }

    private async signOut(): Promise<void> {
        const confirmed = await this.dialogs.confirm({
            title: this.t('story.settings.account.signOutTitle'),
            body: this.t('story.settings.account.signOutBody'),
            confirmLabel: this.t('authSignIn.signOut'),
            cancelLabel: this.t('authSignIn.cancel'),
            defaultTo: 'cancel',
        });
        if (!confirmed || !this.auth.isSignedIn()) return;
        this.auth.signOut();
        // As the sign-in dialog's own Sign out: the next account on this
        // device is another player, and a stale pseudonym would be the wrong
        // name on the right email.
        this.aliases.reset();
    }
}
