import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { injectText } from '../../../../../core/services/i18n/inject-text';
import { webPageToShow } from '../../../../../shared/config/community-links.config';
import { CommunityLinksService } from '../../../services/community-links/community-links.service';

/** One page the row links, with the words that name it. */
interface MinecraftPage {
    readonly id: 'modpack' | 'wiki';
    readonly url: string;
    /** Its label's key, spelled out so the key spec can see it. */
    readonly labelKey: string;
    /** The host the link leaves the game for, said in its accessible name. */
    readonly site: string;
}

/**
 * Options → Minecraft, under the server's address (owner, 2026-11-29: "a link
 * to the minecraft server wiki so that users can get the server modpack
 * easily"): tahatime.com's page with the modpack download first, then the
 * server's wiki. The modpack is on Play, not on the wiki (see
 * `COMMUNITY_LINKS_CONFIG`), so both are shown, each under its own name.
 * The URLs are the build's `COMMUNITY_LINKS`, read through
 * `CommunityLinksService` like the address beside them; a page whose URL is
 * empty (or not an https page) is left out, and with neither the row
 * renders nothing.
 *
 * The Discord row's pattern: real links (`<a href>`) wearing `libGameBtn`
 * for the button look, its tap floor and the one focus ring, each a stop in
 * the dialog's roving walk (`[href]`), where A or Enter follows it. Another
 * site, so a new tab, and the accessible name says which site it opens.
 * The row wraps, so a phone held upright stacks the two links.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-minecraft-pages-row',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (pages().length > 0) {
            <div class="pages-row">
                @for (page of pages(); track page.id) {
                    <a libGameBtn variant="secondary" class="minecraft-page"
                        [attr.data-testid]="'settings-minecraft-' + page.id"
                        [href]="page.url" target="_blank" rel="noopener noreferrer"
                        aria-describedby="minecraft-pages-hint"
                        >{{ t(page.labelKey) }}<span class="sr-only"> {{ newTabText(page.site) }}</span></a
                    >
                }
            </div>
            <p id="minecraft-pages-hint" class="chat-hint account-hint">{{ t('minecraftLink.pages.hint') }}</p>
        }
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .pages-row {
                line-height: 1.5;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: calc(10px * var(--ui-chrome, 1));
                margin-bottom: var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .minecraft-page {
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
export class MinecraftPagesRowComponent {
    protected readonly t = injectText();
    private readonly trans = inject(TranslationService);
    private readonly community = inject(CommunityLinksService);

    /** The modpack page first: getting the pack is why the row is here. */
    protected readonly pages = computed<readonly MinecraftPage[]>(() => {
        const links = this.community.links();
        const candidates = [
            { id: 'modpack', labelKey: 'minecraftLink.pages.modpack', url: webPageToShow(links.minecraftModpackUrl) },
            { id: 'wiki', labelKey: 'minecraftLink.pages.wiki', url: webPageToShow(links.minecraftWikiUrl) },
        ] as const;
        return candidates.flatMap(({ id, labelKey, url }) =>
            url ? [{ id, labelKey, url, site: new URL(url).hostname }] : [],
        );
    });

    constructor() {
        void this.community.load();
    }

    /** "(opens tahatime.com in a new tab)". A method, like the dialog's lines: the language is not a signal. */
    protected newTabText(site: string): string {
        return this.trans.instant('minecraftLink.pages.newTab', { site }) as string;
    }
}
