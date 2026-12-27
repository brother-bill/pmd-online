import { Injectable, computed, inject, signal } from '@angular/core';
import type { GuildBookPage } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { FriendsService } from '../../../multiplayer/services/friends.service';
import { guildBookLines, namesUnknownMember, type GuildBookLine } from '../../lib/guild-book/guild-book';
import { GuildRollService } from './guild-roll.service';
import { hiddenGuildmates } from './hidden-guildmates';

interface Loaded {
    readonly guildId: number;
    readonly selfId: number;
    readonly page: GuildBookPage;
}

/**
 * The Guild's book (doc 102 §4 idea 8), for the hall's corner and the dialog
 * it opens.
 *
 * The book is there once this week's page has been read. A server without
 * the route, a failed read or no connection is no book, and nothing said. It
 * names members, so it also waits for the block list, as the corner does.
 */
@Injectable({ providedIn: 'root' })
export class GuildBookService {
    private readonly guilds = inject(GuildRollService);
    private readonly friends = inject(FriendsService);
    private readonly chat = inject(ChatService);
    private readonly auth = inject(PmdAuthService);

    private readonly loaded = signal<Loaded | null>(null);
    private asked = 0;

    /** The page of the week it was when the book was last read; null while there is no book. */
    readonly newest = computed<GuildBookPage | null>(() => {
        const loaded = this.loaded();
        const here = loaded !== null && this.friends.blocks() !== null && loaded.guildId === this.guildId() && loaded.selfId === this.auth.user()?.id;
        return here ? loaded.page : null;
    });

    /** Look for the book again. Asks nothing with no Guild known. Never rejects. */
    async load(): Promise<void> {
        const guildId = this.guildId();
        const selfId = this.auth.user()?.id;
        if (guildId === null || selfId === undefined) return;
        const asked = ++this.asked;
        const page = await this.read();
        if (asked === this.asked) this.loaded.set(page && { guildId, selfId, page });
    }

    /**
     * The page of `week`, or of the week it is now; null when it could not be
     * read. When it names somebody who is not on the card, the card is read
     * again first: they joined since. Never rejects.
     */
    async read(week?: string): Promise<GuildBookPage | null> {
        const [read] = await Promise.all([
            this.guilds.loadBookPage(week),
            this.friends.blocks() === null ? this.friends.refreshBlocks() : null,
        ]);
        if (!read.ok) return null;
        const members = this.guilds.mine()?.membership?.guild.members;
        if (members && namesUnknownMember(read.data, members)) await this.guilds.loadMine();
        return read.data;
    }

    /** What `page` says to this player now; null while the Guild or the block list is not known. */
    lines(page: GuildBookPage): readonly GuildBookLine[] | null {
        const guild = this.guilds.mine()?.membership?.guild;
        const blocks = this.friends.blocks();
        if (!guild || !blocks) return null;
        const selfId = this.auth.user()?.id;
        const isHidden = hiddenGuildmates(blocks, this.chat);
        return guildBookLines({ page, guild, hidden: player => player.userId !== selfId && isHidden(player) });
    }

    private guildId(): number | null {
        return this.guilds.mine()?.membership?.guild.id ?? null;
    }
}
