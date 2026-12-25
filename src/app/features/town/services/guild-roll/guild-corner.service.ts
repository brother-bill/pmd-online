import { DOCUMENT, Injectable, inject } from '@angular/core';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { documentLocale } from '../../../../shared/lib/util/intl-locale';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { FriendsService } from '../../../multiplayer/services/friends.service';
import { cornerGuildmates, type CornerGuildmate } from '../../lib/guild-corner/guild-corner';
import type { GuildLampRow, PennantGuildCard } from '../../lib/guild-corner/guild-lamps.contract';
import { nightPhase, nightWords } from '../../lib/guild-night/guild-night';
import { GuildBookService } from './guild-book.service';
import { GuildHomesService, type GuildHomesView } from './guild-homes.service';
import { GuildRollService } from './guild-roll.service';
import { hiddenGuildmates } from './hidden-guildmates';

/** The player's Guild's corner as it should stand now. */
export interface GuildCornerView {
    /** With its pennants (idea 2), when api-time sends them. */
    readonly guild: PennantGuildCard;
    readonly guildmates: readonly CornerGuildmate[];
    /** The Guild's home of the week (idea 6); null when there is none, or none known. */
    readonly weekHome: GuildHomesView['week'];
    /** This week's row of lamps (idea 2); null when there is none, or none known. */
    readonly lamps: GuildLampRow | null;
    /** The Guild's next night (idea 7), as words in the player's own time; null when there is none, or none known. */
    readonly night: { readonly day: string; readonly time: string } | null;
    /** The Guild's book (idea 8) can be read. */
    readonly book: boolean;
}

/**
 * What the hall's Guild corner shows (doc 102 §4 idea 1): the player's own
 * Guild as `GuildRollService.mine` holds it, today's guildmates, whose
 * home is the home of the week, the week's lamps, the Guild's night and
 * whether its book lies there.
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
    private readonly homes = inject(GuildHomesService);
    private readonly book = inject(GuildBookService);
    private readonly clock = inject(GAME_CLOCK);
    private readonly document = inject(DOCUMENT);

    private memo: { key: readonly unknown[]; view: GuildCornerView | null } | null = null;

    /** Read the Guild and the block list again, then its open homes and its book. A guest asks for nothing. Never rejects. */
    async load(): Promise<void> {
        if (!this.guilds.signedIn()) return;
        await Promise.all([this.guilds.loadMine(), this.friends.refreshBlocks()]);
        await Promise.all([this.homes.load(), this.book.load()]);
    }

    /**
     * The corner on game day `day`; null with no Guild (or none known yet).
     * The same object until something it reads changes, so a map asks every
     * frame and redraws only on a new one.
     */
    view(day: string): GuildCornerView | null {
        const membership = this.guilds.mine()?.membership;
        const guild = membership?.guild ?? null;
        const lamps = membership?.lamps ?? null;
        const blocks = this.friends.blocks();
        const selfId = this.auth.user()?.id ?? null;
        const weekHome = this.homes.view()?.week ?? null;
        const now = this.clock.now();
        const next = membership?.night?.next ?? null;
        const night = next && nightPhase(next, now) !== 'over' ? next : null;
        const book = this.book.newest() !== null;
        // The night's words go by the player's own date and language.
        const locale = night && documentLocale(this.document);
        const key = [guild, blocks, selfId, day, weekHome, lamps, this.chat.mutesKey(), night, night && now.toDateString(), locale, book];
        if (this.memo?.key.every((value, i) => value === key[i])) return this.memo.view;
        let view: GuildCornerView | null = null;
        if (guild) {
            view = {
                guild,
                guildmates: blocks === null || selfId === null ? [] : cornerGuildmates({
                    guild,
                    day,
                    selfId,
                    hidden: hiddenGuildmates(blocks, this.chat),
                }),
                weekHome,
                lamps,
                night: night && nightWords(night.startsAt, now, documentLocale(this.document)),
                book,
            };
        }
        this.memo = { key, view };
        return view;
    }
}
