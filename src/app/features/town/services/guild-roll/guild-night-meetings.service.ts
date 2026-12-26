import { DestroyRef, Injectable, Injector, computed, effect, inject } from '@angular/core';
import { GUILD_NIGHT_REWARD } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { BALANCE } from '../../../../shared/config/balance.config';
import { PartySessionService, type PeerPresence } from '../../../multiplayer/services/party-session.service';
import type { NightPart } from '../../lib/guild-night/guild-night-part';
import { GuildNightReportService, type NightMeeting } from './guild-night-report.service';
import { GuildRollService } from './guild-roll.service';

/**
 * "We met" (doc 107 §3): while a guild night counts, each guildmate in the
 * same room in Zosma is asked about once, by the pass the relay gives out for
 * a player card, and the passes go to api-time (`GuildNightReportService`).
 *
 * A guildmate is known by the mark the relay puts on them. One who hides it
 * looks like anybody else, so only a party-mate with no mark is asked about
 * too; the server leaves out a pass that names no guildmate. Nobody else is
 * ever asked about.
 *
 * Its clock is also the report's: each look sends again what got no answer.
 */
@Injectable({ providedIn: 'root' })
export class GuildNightMeetingsService {
    private readonly reports = inject(GuildNightReportService);
    private readonly guilds = inject(GuildRollService);
    private readonly session = inject(PartySessionService);
    private readonly auth = inject(PmdAuthService);
    private readonly clock = inject(GAME_CLOCK);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);

    /** In a Guild, on a server that has the reward on. */
    private readonly mayCount = computed(() => {
        const mine = this.guilds.mine();
        return !!mine?.membership && mine.nightReward !== undefined;
    });

    private started = false;
    private looking = false;
    /** When a pass for a world id was last asked for: one that came to nothing is asked for again, but not at once. */
    private readonly asked = new Map<string, number>();

    /** Look around while a night may count. Idempotent; the game host calls it at boot. */
    start(): void {
        if (this.started) return;
        this.started = true;
        let timer: ReturnType<typeof setInterval> | undefined;
        effect(() => {
            clearInterval(timer);
            if (this.mayCount()) timer = setInterval(() => void this.look(), BALANCE.guildNight.meetMs);
        }, { injector: this.injector });
        this.destroyRef.onDestroy(() => clearInterval(timer));
    }

    private async look(): Promise<void> {
        const part = this.reports.tonight();
        if (this.looking || !part) return;
        this.looking = true;
        try {
            const userId = this.auth.user()?.id;
            const met = await this.passesFor(part);
            // A pass names whoever asked for it.
            if (this.auth.user()?.id === userId) await this.reports.send(met);
        } finally {
            this.looking = false;
        }
    }

    private async passesFor(part: NightPart): Promise<NightMeeting[]> {
        const askedAt = this.clock.now().getTime();
        const due = this.session.worldPeersHere()
            .filter(({ peerId }) => !part.met.includes(peerId) && askedAt - (this.asked.get(peerId) ?? -Infinity) >= BALANCE.guildNight.retryMs)
            .filter(peer => this.mayBeGuildmate(peer, part.guildId))
            .slice(0, GUILD_NIGHT_REWARD.maxPassesPerReport);
        const passes = await Promise.all(due.map(async ({ peerId }) => {
            this.asked.set(peerId, askedAt);
            const pass = await this.session.requestWorldCard(peerId);
            return pass === null ? [] : [{ peerId, pass, askedAt }];
        }));
        return passes.flat();
    }

    private mayBeGuildmate(peer: PeerPresence, guildId: number): boolean {
        const mark = this.session.guildMarkOf(peer);
        return mark ? mark.id === guildId : this.session.partyPeerForWorldId(peer.peerId) !== null;
    }
}
