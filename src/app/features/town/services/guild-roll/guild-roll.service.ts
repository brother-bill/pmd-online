import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import {
    GUILD_ERROR_CODES,
    GuildBookPageSchema,
    GuildNightBoardSchema,
    GuildRollPageSchema,
    MyGuildResponseSchema,
    pmdGuilds,
    pmdHome,
    type FoundGuildRequest,
    type GuildBookPage,
    type GuildCard,
    type GuildNightBoard,
    type GuildNightComingRequest,
    type GuildRollPage,
    type GuildSummary,
    type MyGuildResponse,
    type SetGuildNightRequest,
    type UpdateGuildSettingsRequest,
} from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { pmdCall, type PmdCallSend } from '../../../../shared/lib/http/pmd-call';
import type { PmdRequestResult, PmdResponseSchema } from '../../../../shared/lib/http/pmd-request';
import { pmdRoute, pmdRouteSend } from '../../../../shared/lib/http/pmd-route';
import { GuildHomesResponseSchema, pmdListGuildHomes, type GuildHomesResponse } from '../../lib/guild-corner/guild-homes.route';
import { PennantGuildCardSchema, type PennantGuildCard } from '../../lib/guild-corner/guild-lamps.contract';
import {
    guildOutcomeOf,
    guildReportOutcomeOf,
    type GuildOutcome,
    type GuildReportOutcome,
} from './guild-roll.model';

/**
 * The Guild Roll (doc 87 §6; owner, 2026-12-09: there is no separate guild
 * hall, the Lampkeepers' hall is where every player guild is registered):
 * every `/pmd/guilds/*` call the hall's right-hand board makes, through the
 * route definitions in `@singularity/pmd-contracts` (`pmdRoute`) on the
 * cookie session, so a 401 renews once and retries once.
 *
 * Signed-in only, as api-time is: every route sits behind its session
 * guard, so a guest is answered `signed-out` without a request.
 *
 * It keeps one thing between calls: the caller's own standing
 * (`GET /pmd/guilds/mine`), which the dialog reads for its top rows and the
 * player's own card reads for its guild line (`myGuild`). That belongs to
 * the account that asked: a sign-out or an account switch drops it.
 *
 * Never rejects: every way a call ends is a value.
 */

/** A read's answer: the data, or why there is none. */
export type GuildRead<T> = { ok: true; data: T } | { ok: false; outcome: GuildOutcome };

/** Which account session `mine` belongs to. */
interface Owner { version: number; userId: number | null; signedIn: boolean }

/** The night routes' refusals that mean what was read of the guild is old. */
const STALE_NIGHT: ReadonlySet<GuildOutcome> = new Set<GuildOutcome>([
    GUILD_ERROR_CODES.nightChanged,
    GUILD_ERROR_CODES.nightChangeWait,
    GUILD_ERROR_CODES.notPermitted,
    GUILD_ERROR_CODES.notInGuild,
]);

@Injectable({ providedIn: 'root' })
export class GuildRollService {
    private readonly auth = inject(PmdAuthService);
    private readonly http = inject(HttpClient);

    private readonly state = signal<{ owner: Owner; mine: MyGuildResponse | null }>({ owner: this.readOwner(), mine: null });

    /**
     * The caller's standing, as api-time last said it, for THIS account; null
     * before the first answer, signed out, or after an account change.
     */
    readonly mine = computed(() => {
        const state = this.state();
        return this.current(state.owner) ? state.mine : null;
    });

    /** How many times a night route has answered: an older `loadMine` must not undo one. */
    private nightAnswers = 0;

    /** The caller's guild, for their own card's guild line; null when none (or not known). */
    readonly myGuild = computed<GuildSummary | null>(() => this.mine()?.membership?.guild ?? null);

    /** Is there an account to ask with? A guest sees the hall's sign-in line instead. */
    signedIn(): boolean {
        return this.auth.isSignedIn();
    }

    /** `GET /pmd/guilds/mine`: the caller's guild (its lamps this week, its night, when each member was last online), invites and applications. Kept for `mine`. */
    async loadMine(): Promise<GuildRead<MyGuildResponse>> {
        const owner = this.syncOwner();
        const answers = this.nightAnswers;
        const read = await this.read(pmdRouteSend(this.http, pmdGuilds.pmdGetMyGuild, {}), MyGuildResponseSchema);
        if (read.ok && this.current(owner)) {
            const night = answers === this.nightAnswers ? undefined : this.mine()?.membership?.night;
            this.state.set({ owner, mine: night ? withNight(read.data, night) : read.data });
        }
        return read;
    }

    /** `GET /pmd/guilds`: one page of the roll, after `cursor` (null: the first page). */
    loadRoll(cursor: string | null): Promise<GuildRead<GuildRollPage>> {
        const query = {
            limit: String(BALANCE.guildRoll.pageSize),
            ...(cursor === null ? {} : { cursor }),
        };
        return this.read(pmdRouteSend(this.http, pmdGuilds.pmdListGuilds, { query }), GuildRollPageSchema);
    }

    /** `GET /pmd/guilds/{id}`: a guild's card. */
    loadGuild(id: number): Promise<GuildRead<PennantGuildCard>> {
        return this.read(pmdRouteSend(this.http, pmdGuilds.pmdGetGuild, { params: { id: String(id) } }), PennantGuildCardSchema);
    }

    /** `GET /pmd/guilds/mine/homes`: the homes in the caller's guild that are open to them. */
    loadHomes(): Promise<GuildRead<GuildHomesResponse>> {
        return this.read(pmdRouteSend(this.http, pmdListGuildHomes, {}), GuildHomesResponseSchema);
    }

    /** `GET /pmd/guilds/mine/book`: one week of the guild's book, this week's without `week`. */
    loadBookPage(week?: string): Promise<GuildRead<GuildBookPage>> {
        return this.read(pmdRouteSend(this.http, pmdGuilds.pmdGetGuildBook, { query: week === undefined ? {} : { week } }), GuildBookPageSchema);
    }

    /** `POST /pmd/guilds`: found a guild, the caller its leader. */
    found(request: FoundGuildRequest): Promise<GuildOutcome> {
        return this.write(pmdRouteSend(this.http, pmdGuilds.pmdFoundGuild, { body: request }));
    }

    /** `POST /pmd/guilds/{id}/applications`: apply (or accept that guild's invite). */
    apply(guildId: number): Promise<GuildOutcome> {
        return this.write(pmdRouteSend(this.http, pmdGuilds.pmdApplyToGuild, { params: { id: String(guildId) } }));
    }

    /** `POST /pmd/guilds/mine/invites`: invite a mutual friend. */
    invite(userId: number): Promise<GuildOutcome> {
        return this.write(pmdRouteSend(this.http, pmdGuilds.pmdInviteToGuild, { body: { userId } }));
    }

    /** `POST /pmd/guilds/requests/{id}/accept`: an invite to me, or an application to my guild. */
    accept(requestId: number): Promise<GuildOutcome> {
        return this.write(pmdRouteSend(this.http, pmdGuilds.pmdAcceptGuildRequest, { params: { id: String(requestId) } }));
    }

    /** `POST /pmd/guilds/requests/{id}/decline`, for good with `dontAskAgain`. */
    decline(requestId: number, dontAskAgain: boolean): Promise<GuildOutcome> {
        return this.write(pmdRouteSend(this.http, pmdGuilds.pmdDeclineGuildRequest, { params: { id: String(requestId) }, body: { dontAskAgain } }));
    }

    /** `POST /pmd/guilds/mine/leave`. */
    leave(): Promise<GuildOutcome> {
        return this.write(pmdRouteSend(this.http, pmdGuilds.pmdLeaveGuild, {}));
    }

    /** `DELETE /pmd/guilds/mine/members/{userId}`. */
    remove(userId: number): Promise<GuildOutcome> {
        return this.write(pmdRouteSend(this.http, pmdGuilds.pmdRemoveGuildMember, { params: { userId: String(userId) } }));
    }

    /** `POST /pmd/guilds/mine/members/{userId}/promote`. */
    promote(userId: number): Promise<GuildOutcome> {
        return this.write(pmdRouteSend(this.http, pmdGuilds.pmdPromoteGuildMember, { params: { userId: String(userId) } }));
    }

    /** `POST /pmd/guilds/mine/members/{userId}/demote`. */
    demote(userId: number): Promise<GuildOutcome> {
        return this.write(pmdRouteSend(this.http, pmdGuilds.pmdDemoteGuildMember, { params: { userId: String(userId) } }));
    }

    /** `PUT /pmd/guilds/mine/name`: the leader, once a week. */
    rename(name: string): Promise<GuildOutcome> {
        return this.write(pmdRouteSend(this.http, pmdGuilds.pmdRenameGuild, { body: { name } }));
    }

    /** `PATCH /pmd/guilds/mine/settings`: the leader; a setting left out stays as it is. */
    updateSettings(change: UpdateGuildSettingsRequest): Promise<GuildOutcome> {
        return this.write(pmdRouteSend(this.http, pmdGuilds.pmdUpdateGuildSettings, { body: change }));
    }

    /** `PUT /pmd/guilds/mine/mark`: whether other players see the caller's guild on them. */
    setMarkShown(shown: boolean): Promise<GuildOutcome> {
        return this.write(pmdRouteSend(this.http, pmdGuilds.pmdSetGuildMark, { body: { shown } }));
    }

    /** `PUT /pmd/guilds/mine/night`: pick the guild's evening and what to do on it. */
    setNight(request: SetGuildNightRequest): Promise<GuildOutcome> {
        return this.writeNight(pmdRouteSend(this.http, pmdGuilds.pmdSetGuildNight, { body: request }));
    }

    /** `DELETE /pmd/guilds/mine/night`: no guild night until one is picked again. */
    stopNight(): Promise<GuildOutcome> {
        return this.writeNight(pmdRouteSend(this.http, pmdGuilds.pmdStopGuildNight, {}));
    }

    /** `PUT /pmd/guilds/mine/night/coming`: "I'll come" to the night that starts at `startsAt`, or not after all. */
    answerNight(request: GuildNightComingRequest): Promise<GuildOutcome> {
        return this.writeNight(pmdRouteSend(this.http, pmdGuilds.pmdAnswerGuildNight, { body: request }));
    }

    /**
     * Report a guild's name, tag or emblem (`POST /pmd/players/report`, reason
     * `guild`): the report names the guild's leader, whom an admin's reset
     * or disband answers through. A record for a person to read, never a
     * sanction; nobody in the guild is told.
     */
    async report(guild: GuildCard): Promise<GuildReportOutcome> {
        const owner = this.syncOwner();
        if (!owner.signedIn) return 'signed-out';
        const leader = guild.members.find(member => member.role === 'leader');
        if (!leader) return 'player-gone';
        const answer = await pmdRoute(
            pmdHome.pmdReportPlayer,
            { body: { userId: leader.player.userId, reason: 'guild' } },
            { http: this.http, timeoutMs: BALANCE.guildRoll.requestTimeoutMs, session: this.auth },
        );
        if (!this.current(owner)) return this.auth.isSignedIn() ? 'unavailable' : 'signed-out';
        return answer.ok ? 'sent' : guildReportOutcomeOf(answer);
    }

    private async read<T>(send: PmdCallSend, schema: PmdResponseSchema<T>): Promise<GuildRead<T>> {
        const owner = this.syncOwner();
        if (!owner.signedIn) return { ok: false, outcome: 'signed-out' };
        const answer = await this.call(send, schema);
        if (!this.current(owner)) return { ok: false, outcome: this.ownerMoved() };
        return answer.ok ? { ok: true, data: answer.data } : { ok: false, outcome: guildOutcomeOf(answer) };
    }

    /** A write, then the caller's standing read again (a write can move it), before answering. */
    private async write(send: PmdCallSend): Promise<GuildOutcome> {
        const owner = this.syncOwner();
        if (!owner.signedIn) return 'signed-out';
        const answer = await this.call(send);
        if (!this.current(owner)) return this.ownerMoved();
        if (!answer.ok) return guildOutcomeOf(answer);
        await this.loadMine();
        return 'ok';
    }

    /** A night write, which answers the guild's night: `mine` has it when this resolves, or the guild read again when a refusal says it is old. */
    private async writeNight(send: PmdCallSend): Promise<GuildOutcome> {
        const answer = await this.read(send, GuildNightBoardSchema);
        if (!answer.ok) {
            if (STALE_NIGHT.has(answer.outcome)) await this.loadMine();
            return answer.outcome;
        }
        this.nightAnswers++;
        this.state.update(state => (state.mine ? { ...state, mine: withNight(state.mine, answer.data) } : state));
        return 'ok';
    }

    /** One `/pmd/guilds/*` route, with the cookie session. */
    private call<T>(send: PmdCallSend, schema?: PmdResponseSchema<T>): Promise<PmdRequestResult<T>> {
        return pmdCall(send, { schema, timeoutMs: BALANCE.guildRoll.requestTimeoutMs, session: this.auth });
    }

    /** The account changed under a call: whatever it got belongs to nobody here. */
    private ownerMoved(): GuildOutcome {
        return this.auth.isSignedIn() ? 'unavailable' : 'signed-out';
    }

    private readOwner(): Owner {
        return { version: this.auth.accountVersion, userId: this.auth.user()?.id ?? null, signedIn: this.auth.isSignedIn() };
    }

    private current(owner: Owner): boolean {
        const now = this.readOwner();
        return owner.version === now.version && owner.userId === now.userId && owner.signedIn === now.signedIn;
    }

    /** A new account session forgets the last one's standing. */
    private syncOwner(): Owner {
        const state = this.state();
        if (this.current(state.owner)) return state.owner;
        const owner = this.readOwner();
        this.state.set({ owner, mine: null });
        return owner;
    }
}

function withNight(mine: MyGuildResponse, night: GuildNightBoard): MyGuildResponse {
    return mine.membership ? { ...mine, membership: { ...mine.membership, night } } : mine;
}
