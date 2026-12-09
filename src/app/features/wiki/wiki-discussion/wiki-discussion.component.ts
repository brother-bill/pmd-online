import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import {
    COMMUNITY_LINKS,
    DISCORD_FEEDBACK_FORUM_URL,
    discordInviteToShow,
} from '../../../shared/config/community-links.config';
import { OnlineUnavailableComponent } from '../../../shared/components/online-unavailable/online-unavailable.component';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { WikiPatchNotesComponent } from '../wiki-patch-notes/wiki-patch-notes.component';
import { PatchNotesService } from '../wiki-patch-notes/patch-notes.service';

/**
 * The foot of `/wiki`: **Discuss on Discord**, then **Patch notes**.
 *
 * The page had its own comment section until 2026-12-09, when the owner
 * retired it for the #feedback forum on the game's Discord server: every
 * open comment was answered first, and all of them are kept in
 * `docs/wiki-comments/`. The patch notes stay here, so the game's history
 * does not depend on Discord.
 *
 * Both parts are plain sections with an h2 each, so a screen reader's heading
 * list finds them, and their headings are the fragment targets the header and
 * the nav link to. The Discord section keeps the old `comments` id, so a link
 * someone shared to the comments still lands where the conversation went.
 *
 * The Discord links need no server and show in every build. The patch notes
 * are api-time's: the community build (no server) shows its notice in their
 * place. Their first page is warmed on mount, so they usually draw at once.
 */
@Component({
    selector: 'app-wiki-discussion',
    imports: [LibGameButtonDirective, OnlineUnavailableComponent, WikiPatchNotesComponent],
    templateUrl: './wiki-discussion.component.html',
    styleUrl: './wiki-discussion.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WikiDiscussionComponent {
    private readonly trans = inject(TranslationService);
    private readonly links = inject(COMMUNITY_LINKS);

    protected readonly online = inject(ONLINE_FEATURES);
    protected readonly forumUrl = DISCORD_FEEDBACK_FORUM_URL;
    /** The server's invite, for a reader not on it yet; null hides the line. */
    protected readonly invite = discordInviteToShow(this.links);
    protected readonly serverName = this.links.discordServerName;

    constructor() {
        // Warm the Patch notes' first page, so they usually open drawn.
        if (this.online) void inject(PatchNotesService).listNotes();
    }

    protected get lang(): string {
        return this.trans.getCurrentLang() || 'en';
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.trans.instant(key, params) as string;
    }
}
