import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import type { DiscordLinkStart } from '../../../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';

/** The notice for a Link Discord press that did not leave the page. */
const LINK_START_KEYS: Record<Exclude<DiscordLinkStart, 'navigating'>, string> = {
    not_configured: 'accountMethods.discord.notConfigured',
    'signed-out': 'accountMethods.signedOut',
    offline: 'accountMethods.unavailable',
    identity_in_use: 'authSignIn.discordIdentityInUse',
    unavailable: 'accountMethods.unavailable',
};

/**
 * Settings → Account → Sign-in methods, the Discord row (#6137): link the
 * player's Discord account so its server roles (SOS Rescuer, Helper,
 * Playtester) show as badges on their player card, or unlink it.
 *
 * - Not linked: "Discord: not linked" and Link Discord, which asks api-time
 *   for Discord's authorize URL and leaves for it
 *   (`PmdAuthService.linkDiscord`). The flow comes back to the page with
 *   `?auth=`, and the sign-in dialog says how it went, in Discord's words
 *   (`SignInDialogData.fromDiscord`).
 * - Linked: "Discord: linked" and Unlink, which asks first (the shared
 *   confirm dialog, Cancel the default) because it removes the badges. When
 *   Discord is the account's only way to sign in, it says so instead of
 *   asking: api-time would refuse it (`last_identity`).
 *
 * Drawn only when there is something to do: Discord offered by api-time
 * (`discordAvailable`) or already linked, so a server with Discord switched
 * off still lets a linked player unlink it. The parent draws it only signed
 * in with the sign-in methods known.
 *
 * One button whose words and action follow the state, so focus stays on it
 * when an unlink lands, and the CDK confirm hands focus back to it on close.
 * It is described by the status and the explanation, and the result of a
 * press is spoken from the polite live region under it. While a press is in
 * flight the button is `aria-disabled`, never `disabled`, so it keeps focus.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-discord-account-row',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (shown()) {
            <div class="account-row" data-testid="settings-discord-account" [attr.data-linked]="linked()">
                <span id="discord-account-status" class="account-status" data-testid="settings-discord-account-status">{{
                    statusText()
                }}</span>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    data-testid="settings-discord-account-action"
                    aria-describedby="discord-account-status discord-account-hint"
                    [attr.aria-label]="linked() ? t('accountMethods.discord.unlinkLabel') : null"
                    [attr.aria-disabled]="busy() ? 'true' : null"
                    (click)="onAction()">
                    {{ linked() ? t('accountMethods.discord.unlink') : t('accountMethods.discord.link') }}
                </button>
            </div>
            <p id="discord-account-hint" class="chat-hint account-hint">{{ t('accountMethods.discord.hint') }}</p>
            <p
                class="chat-hint account-hint"
                data-testid="settings-discord-account-notice"
                role="status"
                aria-live="polite"
                aria-atomic="true">
                {{ notice() }}
            </p>
        }
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .account-row {
                line-height: 1.5;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: space-between;
                gap: calc(10px * var(--ui-chrome, 1));
                margin-bottom: var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .account-status {
                flex: 1 1 12em;
                min-width: 0;
                overflow-wrap: anywhere;
            }

            .chat-hint {
                margin: calc(-1 * var(--ui-space-3)) 0 var(--ui-space-5);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }
        `,
    ],
})
export class DiscordAccountRowComponent {
    private readonly auth = inject(PmdAuthService);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);

    /** Discord is one of this account's sign-in methods. */
    protected readonly linked = computed(() => this.auth.identities()?.some(identity => identity.provider === 'discord') === true);

    protected readonly shown = computed(() =>
        this.auth.isSignedIn() && this.auth.identities() !== null && (this.auth.discordAvailable() || this.linked()));

    /** A press is in flight (a link start, or an unlink and its confirm). */
    protected readonly busy = signal(false);
    /** What the last press came to; spoken from the live region. */
    protected readonly notice = signal('');

    /** A method, like the dialog's own lines: the language is not a signal. */
    protected statusText(): string {
        return this.t(this.linked() ? 'accountMethods.discord.linked' : 'accountMethods.discord.notLinked');
    }

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }

    protected onAction(): void {
        if (this.busy()) return;
        if (this.linked()) void this.unlink();
        else void this.link();
    }

    private async link(): Promise<void> {
        this.busy.set(true);
        this.notice.set('');
        const version = this.auth.accountVersion;
        let navigating = false;
        try {
            const outcome = await this.auth.linkDiscord();
            if (version !== this.auth.accountVersion) return;
            navigating = outcome === 'navigating';
            if (outcome !== 'navigating') this.notice.set(this.t(LINK_START_KEYS[outcome]));
        } finally {
            // Leaving the page: the button stays busy until it is gone.
            if (!navigating) this.busy.set(false);
        }
    }

    private async unlink(): Promise<void> {
        this.notice.set('');
        const identities = this.auth.identities();
        if (!identities) return;
        if (identities.length <= 1) {
            this.notice.set(this.t('accountMethods.discord.lastIdentity'));
            return;
        }
        this.busy.set(true);
        const version = this.auth.accountVersion;
        try {
            const confirmed = await this.dialogs.confirm({
                title: this.t('accountMethods.discord.confirmTitle'),
                body: this.t('accountMethods.discord.confirmBody'),
                confirmLabel: this.t('accountMethods.discord.unlink'),
                cancelLabel: this.t('authSignIn.cancel'),
                defaultTo: 'cancel',
            });
            if (!confirmed || version !== this.auth.accountVersion) return;
            const result = await this.auth.unlinkProvider('discord');
            if (version !== this.auth.accountVersion) return;
            switch (result) {
                case 'unlinked':
                    this.notice.set(this.t('accountMethods.discord.unlinked'));
                    break;
                case 'last_identity':
                    this.notice.set(this.t('accountMethods.discord.lastIdentity'));
                    break;
                case 'twitch_pokemon_away': // Twitch's refusal only; Discord carries no Pokémon
                case 'unavailable':
                    this.notice.set(this.t('accountMethods.unavailable'));
                    break;
                case 'stale':
                    break;
            }
        } finally {
            this.busy.set(false);
        }
    }
}
