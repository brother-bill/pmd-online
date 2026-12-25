import { Injectable, inject } from '@angular/core';
import type { GuildCard } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { FriendsService } from '../../../multiplayer/services/friends.service';
import { cornerGuildmates, type CornerGuildmate } from '../../lib/guild-corner/guild-corner';
import { GuildRollService } from './guild-roll.service';

/** The player's Guild's corner as it should stand now. */
export interface GuildCornerView {
    readonly guild: GuildCard;
    readonly guildmates: readonly CornerGuildmate[];
}

/**
 * What the hall's Guild corner shows (doc 102 §4 idea 1): the player's own
 * Guild as `GuildRollService.mine` holds it, and today's guildmates.
 *
 * A guildmate the player has blocked or muted is never one of them. So
 * nobody stands there until the block list has been read, and a block, a
 * mute, a new member or leaving the Guild shows on the next `view`.
 */
@Injectable({ providedIn: 'root' })
export class GuildCornerService {
    private readonly guilds = inject(GuildRollService);
    private readonly friends = inject(FriendsService);
    private readonly chat = inject(ChatService);
    private readonly auth = inject(PmdAuthService);

    private memo: { key: readonly unknown[]; view: GuildCornerView | null } | null = null;

    /** Read the Guild and the block list again. A guest asks for nothing. Never rejects. */
    async load(): Promise<void> {
        if (!this.guilds.signedIn()) return;
        await Promise.all([this.guilds.loadMine(), this.friends.refreshBlocks()]);
    }

    /**
     * The corner on game day `day`; null with no Guild (or none known yet).
     * The same object until something it reads changes, so a map asks every
     * frame and redraws only on a new one.
     */
    view(day: string): GuildCornerView | null {
        const guild = this.guilds.mine()?.membership?.guild ?? null;
        const blocks = this.friends.blocks();
        const selfId = this.auth.user()?.id ?? null;
        const key = [guild, blocks, selfId, day, this.chat.mutesKey()];
        if (this.memo?.key.every((value, i) => value === key[i])) return this.memo.view;
        let view: GuildCornerView | null = null;
        if (guild) {
            const blocked = new Set(blocks?.map(player => player.userId));
            view = {
                guild,
                guildmates: blocks === null || selfId === null ? [] : cornerGuildmates({
                    guild,
                    day,
                    selfId,
                    // A mute goes by the name it was made on: a pseudonym in Zosma, a team name in a party.
                    hidden: player => blocked.has(player.userId) || this.chat.isMuted(player.alias) ||
                        (!!player.teamName && this.chat.isMuted(player.teamName)),
                }),
            };
        }
        this.memo = { key, view };
        return view;
    }
}
