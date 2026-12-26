import { Injectable, computed, effect, inject, untracked } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { encodeTownGuildMark } from '../../../multiplayer/lib/guild-mark.contract';
import { PartySessionService, type PeerPresence } from '../../../multiplayer/services/party-session.service';
import type { GhostGuild } from '../../../multiplayer/lib/town-peers';
import type { GuildOutcome } from './guild-roll.model';
import { GuildRollService } from './guild-roll.service';

/**
 * The Guild's mark (doc 102 §4 idea 5): what stands by another player's name
 * in town, and the switch for the player's own.
 *
 * A peer's mark is the relay's word (`PartySessionService.guildMarkOf`), and
 * the player's own is api-time's, so nothing here can put a mark on anybody.
 */
@Injectable({ providedIn: 'root' })
export class GuildMarkService {
    private readonly guilds = inject(GuildRollService);
    private readonly session = inject(PartySessionService);
    private readonly auth = inject(PmdAuthService);
    private readonly trans = inject(TranslationService);

    /** Whether others see my mark; null in no Guild, and while the server does not say. */
    readonly shown = computed(() => this.guilds.mine()?.membership?.markShown ?? null);

    /** The mark the server puts on me now, `''` for none; null while it does not say. */
    private readonly own = computed(() => {
        const mine = this.guilds.mine();
        const membership = mine?.membership;
        if (!mine || (membership && membership.markShown === undefined)) return null;
        return membership?.markShown ? encodeTownGuildMark(membership.guild) : '';
    });
    /** What `own` last was, and for which account session. */
    private worn: { account: number; mark: string } | null = null;
    /** The account session whose Guild was asked for here. */
    private askedFor: number | null = null;

    constructor() {
        // The world ticket carries the mark for as long as its session lasts,
        // so a mark that changed needs a new one, as a new display name does.
        effect(() => {
            const mark = this.own();
            untracked(() => {
                if (mark === null) return;
                const account = this.auth.accountVersion;
                const changed = this.worn?.account === account && this.worn.mark !== mark;
                this.worn = { account, mark };
                if (changed) this.session.renewWorldName();
            });
        });
    }

    /** What to put by this peer's name, or null when they wear no mark. */
    of(peer: PeerPresence): GhostGuild | null {
        const mark = this.session.guildMarkOf(peer);
        if (!mark) return null;
        this.askOnce();
        return { tag: mark.tag, emblem: mark.emblem, note: this.isMine(mark.id) ? this.guildmate() : '' };
    }

    /** The word by a guildmate's name. */
    guildmate(): string {
        const text: unknown = this.trans.instant('story.player-card.guildmate');
        return typeof text === 'string' ? text : '';
    }

    isMine(guildId: number): boolean {
        return this.guilds.myGuild()?.id === guildId;
    }

    /** Show or hide my own mark, for everybody. */
    show(shown: boolean): Promise<GuildOutcome> {
        return this.guilds.setMarkShown(shown);
    }

    /** Which Guild is mine is read on entering the square; a player who came another way is asked about once. */
    private askOnce(): void {
        const account = this.auth.accountVersion;
        if (this.askedFor === account || this.guilds.mine() !== null || !this.guilds.signedIn()) return;
        this.askedFor = account;
        void this.guilds.loadMine();
    }
}
