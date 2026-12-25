import { Injectable, computed, inject, signal } from '@angular/core';
import { gameWeekKey, type PlayerCard } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { FriendsService } from '../../../multiplayer/services/friends.service';
import { guildWeekNumber, homeOfTheWeek } from '../../lib/guild-corner/guild-homes';
import { GuildmateHomeService } from '../player-card/guildmate-home.service';
import type { GuildHome } from '../../lib/guild-corner/guild-homes.route';
import { GuildRollService } from './guild-roll.service';
import { hiddenGuildmates } from './hidden-guildmates';

/** One guildmate's open home, as a row says it. */
export interface GuildHomeRow {
    readonly player: PlayerCard;
    /** Its owner has changed it since this player last visited from here. False for one never visited. */
    readonly changed: boolean;
}

export interface GuildHomesView {
    /** The home of the week; null when no home is open to everyone. `own`: it is this player's. */
    readonly week: (GuildHomeRow & { readonly own: boolean }) | null;
    /** The other guildmates' homes open to this player, by name. */
    readonly others: readonly GuildHomeRow[];
}

interface Loaded {
    readonly guildId: number;
    readonly selfId: number;
    readonly week: number;
    readonly homes: readonly GuildHome[];
}

/**
 * The Guild's home of the week and its members' open homes (doc 102 §4
 * idea 6), for the hall's corner and the Guild's card.
 *
 * Which doors are open to this player is api-time's answer, never worked out
 * here. A guildmate the player blocked or muted is not shown, so there is
 * nothing until the block list has been read. A read that failed shows
 * nothing either: a door is only offered on a fresh answer.
 */
@Injectable({ providedIn: 'root' })
export class GuildHomesService {
    private readonly guilds = inject(GuildRollService);
    private readonly friends = inject(FriendsService);
    private readonly chat = inject(ChatService);
    private readonly auth = inject(PmdAuthService);
    private readonly clock = inject(GAME_CLOCK);
    private readonly guildmateHomes = inject(GuildmateHomeService);

    private readonly loaded = signal<Loaded | null>(null);
    private asked = 0;

    /** Null with no Guild, and until the homes of this account's Guild have been read. */
    readonly view = computed<GuildHomesView | null>(() => {
        const loaded = this.loaded();
        const blocks = this.friends.blocks();
        if (!loaded || !blocks || loaded.guildId !== this.guildId() || loaded.selfId !== this.auth.user()?.id) return null;
        const { selfId } = loaded;
        const isHidden = hiddenGuildmates(blocks, this.chat);
        const hidden = (home: GuildHome) => home.owner.userId !== selfId && isHidden(home.owner);
        const week = homeOfTheWeek({ ...loaded, hidden });
        return {
            week: week && { ...this.rowOf(week), own: week.owner.userId === selfId },
            others: loaded.homes
                .filter(home => home !== week && home.owner.userId !== selfId && !hidden(home))
                .map(home => this.rowOf(home))
                .sort((a, b) => a.player.alias.localeCompare(b.player.alias) || a.player.userId - b.player.userId),
        };
    });

    /** Read the open homes again. Asks nothing with no Guild known. Never rejects. */
    async load(): Promise<void> {
        const guildId = this.guildId();
        const selfId = this.auth.user()?.id;
        if (guildId === null || selfId === undefined) return;
        const asked = ++this.asked;
        const [read] = await Promise.all([
            this.guilds.loadHomes(),
            this.clock.ensureSynced(),
            this.friends.blocks() === null ? this.friends.refreshBlocks() : null,
        ]);
        if (asked !== this.asked) return;
        const week = guildWeekNumber(gameWeekKey(this.clock.now()));
        this.loaded.set(read.ok && week !== null ? { guildId, selfId, week, homes: read.data.homes } : null);
    }

    /** Walk home and on to theirs. */
    visit(player: PlayerCard): Promise<void> {
        return this.guildmateHomes.visit(player);
    }

    private guildId(): number | null {
        return this.guilds.mine()?.membership?.guild.id ?? null;
    }

    private rowOf(home: GuildHome): GuildHomeRow {
        return { player: home.owner, changed: this.guildmateHomes.changedSinceVisit(home.owner, home.updatedAt) };
    }
}
