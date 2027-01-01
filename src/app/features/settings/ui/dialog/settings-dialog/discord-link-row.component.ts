import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { injectText } from '../../../../../core/services/i18n/inject-text';
import { discordInviteToShow } from '../../../../../shared/config/community-links.config';
import { CommunityLinksService } from '../../../services/community-links/community-links.service';

/**
 * Options → Discord, the section after Minecraft (owner, 2026-11-28): a link
 * to Bill's server, labeled with the server's own name. The invite is
 * `CommunityLinksService`'s: api-time's once it answers, the build's
 * `COMMUNITY_LINKS` until then or when it cannot. Renders nothing while there
 * is no invite.
 *
 * A real link (`<a href>`), not a button that opens a window, so a pointer,
 * a touch and the browser's own link handling all work on it. It wears
 * `libGameBtn` for the game's button look, its tap floor and the one focus
 * ring, and it is a stop in the dialog's roving walk (`[href]`), where A or
 * Enter follows it. Another site, so a new tab, said out loud in the name.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-discord-link-row',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (invite(); as invite) {
            <h2 class="title controls-title">{{ t('discordLink.title') }}</h2>
            <div class="account-row">
                <a libGameBtn variant="secondary" class="discord-link" data-testid="settings-discord-link"
                    [href]="invite" target="_blank" rel="noopener noreferrer"
                    aria-describedby="discord-link-hint"
                    >{{ linkText() }}<span class="sr-only"> {{ t('discordLink.newTab') }}</span></a
                >
            </div>
            <p id="discord-link-hint" class="chat-hint account-hint">{{ t('discordLink.hint') }}</p>
        }
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .title {
                margin: 0 0 calc(14px * var(--ui-chrome, 1));
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .controls-title {
                margin-top: var(--ui-space-4);
                padding-top: var(--ui-space-5);
                border-top: 1px solid rgba(255, 255, 255, 0.2);
            }

            .account-row {
                line-height: 1.5;
                display: flex;
                align-items: center;
                gap: calc(10px * var(--ui-chrome, 1));
                margin-bottom: var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .discord-link {
                max-width: 100%;
                overflow-wrap: anywhere;
                text-decoration: none;
            }

            .chat-hint {
                margin: calc(-1 * var(--ui-space-3)) 0 var(--ui-space-5);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }
        `,
    ],
})
export class DiscordLinkRowComponent {
    protected readonly t = injectText();
    private readonly trans = inject(TranslationService);
    private readonly community = inject(CommunityLinksService);

    protected readonly invite = computed(() => discordInviteToShow(this.community.links()));

    constructor() {
        void this.community.load();
    }

    /** "Join Bill's server on Discord." A method, like the dialog's lines: the language is not a signal. */
    protected linkText(): string {
        return this.trans.instant('discordLink.join', { name: this.community.links().discordServerName.trim() }) as string;
    }
}
