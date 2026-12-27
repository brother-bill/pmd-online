import { HttpClient } from '@angular/common/http';
import { Injectable, inject, type Provider } from '@angular/core';
import {
    GUILD_ERROR_CODES,
    WORLD_CARD_TOKEN_TTL_S,
    pmdGuilds,
    type GuildNightActivity,
    type GuildNightPartRequest,
} from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { BALANCE } from '../../../../shared/config/balance.config';
import { pmdRoute } from '../../../../shared/lib/http/pmd-route';
import { retryAfterDelayMs } from '../../../../shared/lib/http/retry-after';
import { GUILD_NIGHT_REPORT, type GuildNightReport } from '../../../multiplayer/services/guild-night-report';
import {
    nextOwed,
    parseNightPart,
    partAt,
    sameNight,
    withAccepted,
    withAmount,
    withoutOwed,
    type NightPart,
} from '../../lib/guild-night/guild-night-part';
import { guildOutcomeOf, type GuildOutcome } from './guild-roll.model';
import { GuildRollService } from './guild-roll.service';

/** This account's part in its last guild night, on this device (`NightPart`). */
const PART_KEY = 'pmd.guild.night-part.';

/** A pass as it is sent before it runs out: one request's time is kept back. */
const PASS_USABLE_MS = WORLD_CARD_TOKEN_TTL_S * 1000 - BALANCE.guildRoll.requestTimeoutMs;

/** The relay's pass for one guildmate in the same room. */
export interface NightMeeting {
    /** Their world id. */
    readonly peerId: string;
    readonly pass: string;
    /** When it was asked for, by `GAME_CLOCK`. */
    readonly askedAt: number;
}

/**
 * What the server hears about a guild night from this player (doc 107 §3,
 * §4): "I finished it" (`did`, the `GUILD_NIGHT_REPORT` every activity
 * calls) and "we met" (`send`, from `GuildNightMeetingsService`).
 *
 * - Nothing is sent for a guest, with no Guild, outside the night's hours, or
 *   while the server says nothing about a reward. Somebody who has this
 *   week's reward still reports: they are company for a guildmate.
 * - What got no answer is kept, per account and device, and sent again while
 *   the night counts. A refusal is not.
 * - Nothing waits for a report and nothing is shown. An accepted one reads
 *   the Guild again (`GuildRollService.mine`), which is where the card looks.
 *
 * It must not reach for the party session: a dungeon run holds this, and the
 * session holds the run.
 */
@Injectable({ providedIn: 'root' })
export class GuildNightReportService implements GuildNightReport {
    private readonly http = inject(HttpClient);
    private readonly guilds = inject(GuildRollService);
    private readonly auth = inject(PmdAuthService);
    private readonly clock = inject(GAME_CLOCK);

    /** The part as last written, kept here too for a device that stores nothing. */
    private kept: { userId: number; part: NightPart | null } | null = null;
    /** Nothing leaves for this account before `until`: the last report got no answer. */
    private hold: { userId: number; until: number } | null = null;
    /** One report at a time, in the order asked for. */
    private line: Promise<void> = Promise.resolve();
    private reading: Promise<unknown> | null = null;

    did(activity: GuildNightActivity, amount = 1): void {
        void this.note(activity, amount);
    }

    /** The player's part in the night a report could be sent about now; null when none could. */
    tonight(): NightPart | null {
        const userId = this.userId();
        if (userId === null || (this.hold?.userId === userId && this.now() < this.hold.until)) return null;
        const part = this.partNow(this.now());
        return part?.over ? null : part;
    }

    /** Tell the server of `meetings` and of whatever is still owed, if anything. Never rejects. */
    send(meetings: readonly NightMeeting[] = []): Promise<void> {
        const userId = this.userId();
        if (userId === null) return Promise.resolve();
        this.line = this.line.then(() => this.sendNow(userId, meetings));
        return this.line;
    }

    private async note(activity: GuildNightActivity, amount: number): Promise<void> {
        const userId = this.userId();
        if (userId === null || !(amount > 0)) return;
        const at = this.now();
        // Read on entering the square; a player who came another way is asked about here.
        if (this.guilds.mine() === null) await (this.reading ??= this.guilds.loadMine().finally(() => (this.reading = null)));
        if (this.userId() !== userId) return;
        const part = this.partNow(at);
        if (!part || part.over) return;
        const noted = withAmount(part, activity, amount, at);
        if (noted === part) return;
        this.keep(userId, noted);
        if (nextOwed(noted)) await this.send();
    }

    private async sendNow(userId: number, meetings: readonly NightMeeting[]): Promise<void> {
        if (this.userId() !== userId) return;
        const part = this.tonight();
        if (!part) return;
        const activity = nextOwed(part);
        const live = meetings.filter(({ askedAt }) => this.now() - askedAt < PASS_USABLE_MS);
        if (!activity && live.length === 0) return;
        const body: GuildNightPartRequest = {
            startsAt: part.startsAt,
            ...(live.length > 0 ? { passes: live.map(({ pass }) => pass) } : {}),
            ...(activity ? { activity } : {}),
        };
        const answer = await pmdRoute(pmdGuilds.pmdReportGuildNightPart, { body }, {
            http: this.http,
            timeoutMs: BALANCE.guildRoll.requestTimeoutMs,
            session: this.auth,
        });
        // The account changed under it: the part stays as it was, for when that player is back.
        if (this.userId() !== userId) return;
        // A 2xx this build cannot read was still taken: the Guild is read again below.
        if (answer.ok || answer.refusal === 'malformed') {
            this.update(userId, part, now => withAccepted(now, activity, live.map(({ peerId }) => peerId)));
            await this.guilds.loadMine();
            await this.sendNow(userId, []);
        } else if (answer.refusal === 'refused') {
            await this.refused(userId, part, activity, guildOutcomeOf(answer));
        } else {
            this.wait(userId, retryAfterDelayMs(answer.retryAfter, 0));
        }
    }

    private async refused(userId: number, part: NightPart, activity: GuildNightActivity | undefined, why: GuildOutcome): Promise<void> {
        await this.guilds.loadMine();
        if (this.userId() !== userId) return;
        const next = this.guilds.mine()?.membership?.night?.next;
        if (why === GUILD_ERROR_CODES.nightNotOn && next && sameNight(next.startsAt, part.startsAt)) {
            // Still the Guild's night: the two clocks may differ by a moment as
            // it opens, so whom the player met is asked again a little later.
            this.update(userId, part, now => (activity ? withoutOwed(now, activity) : now));
            this.wait(userId);
            return;
        }
        this.update(userId, part, now => ({ ...now, over: true }));
        // The leader moved it: what was finished in the new hours belongs to the new night.
        if (why === GUILD_ERROR_CODES.nightNotOn) await this.sendNow(userId, []);
    }

    private wait(userId: number, atLeastMs = 0): void {
        this.hold = { userId, until: this.now() + Math.max(atLeastMs, BALANCE.guildNight.retryMs) };
    }

    private now(): number {
        return this.clock.now().getTime();
    }

    private userId(): number | null {
        return this.auth.isSignedIn() ? this.auth.user()?.id ?? null : null;
    }

    // ── the part, as noted ──

    /** The part in the night that counts at `at`, written down once it is a new night. */
    private partNow(at: number): NightPart | null {
        const userId = this.userId();
        if (userId === null) return null;
        const kept = this.read(userId);
        const part = partAt(this.guilds.mine(), kept, at);
        if (part && part !== kept) this.keep(userId, part);
        return part;
    }

    /** Change the part noted for `of`'s night, as it is by now. */
    private update(userId: number, of: NightPart, change: (part: NightPart) => NightPart): void {
        const now = this.read(userId);
        if (now?.guildId === of.guildId && sameNight(now.startsAt, of.startsAt)) this.keep(userId, change(now));
    }

    private keep(userId: number, part: NightPart): void {
        this.kept = { userId, part };
        try {
            localStorage.setItem(`${PART_KEY}${userId}`, JSON.stringify(part));
        } catch {
            /* storage full or blocked: `kept` still holds it for this session */
        }
    }

    private read(userId: number): NightPart | null {
        if (this.kept?.userId !== userId) this.kept = { userId, part: stored(userId) };
        return this.kept.part;
    }
}

function stored(userId: number): NightPart | null {
    try {
        return parseNightPart(JSON.parse(localStorage.getItem(`${PART_KEY}${userId}`) ?? 'null'));
    } catch {
        return null;
    }
}

/** What the activities report to is the town's. Called once, in `app.config.ts`. */
export function provideGuildNightReport(): Provider {
    return { provide: GUILD_NIGHT_REPORT, useExisting: GuildNightReportService };
}
