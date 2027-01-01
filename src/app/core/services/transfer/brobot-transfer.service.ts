import { HttpClient } from '@angular/common/http';
import { Injectable, InjectionToken, inject } from '@angular/core';
import {
    TRANSFER_ERRORS,
    TransferResponseSchema,
    TravellingListResponseSchema,
    pmdTransfer,
    pmdXpForLevel,
} from '@singularity/pmd-contracts';
import type {
    TransferDirection,
    TransferResponse,
    TravellingPokemon,
} from '@singularity/pmd-contracts';
import { TRANSFER } from '../../../shared/config/balance.config';
import { ARRIVAL_MOVES } from './arrival-moves.token';
import { newIdempotencyKey } from '../../../shared/lib/registry/registry-queue';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import type { PmdRosterEntry } from '../database/database.service';
import { TransferNoticeService } from './transfer-notice.service';
import { accountHoldIn, type AccountHold } from '../../../shared/lib/http/account-hold';
import { pmdCall, type PmdCallSend } from '../../../shared/lib/http/pmd-call';
import { pmdRouteSend } from '../../../shared/lib/http/pmd-route';
import {
    pmdRequest,
    type PmdRequestResult,
    type PmdResponseSchema,
} from '../../../shared/lib/http/pmd-request';
import { fusedWithWhom, fusionLinks } from '../../../shared/lib/pokemon-data/fusions';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * Where the page goes to link Twitch. A token rather than a bare
 * `location.assign`, because a spec cannot navigate jsdom and must be able
 * to see WHERE the flow would have gone.
 */
export const PAGE_NAVIGATOR = new InjectionToken<(url: string) => void>('PAGE_NAVIGATOR', {
    providedIn: 'root',
    factory: () => (url: string) => window.location.assign(url),
});

/**
 * Where the Twitch callback sends the player back to (doc 46 §4). The game's
 * one route, with the intro film skipped: a player who just came back from a
 * consent screen is mid-session, and nineteen seconds of film between them
 * and the menu's Continue is the opposite of "back to the hub". `twitchLink`
 * is appended by api-time.
 */
export const TWITCH_LINK_RETURN_PATH = '/?title=0';

/** The query parameter api-time's callback reports the link outcome in. */
export const TWITCH_LINK_PARAM = 'twitchLink';

/** What the storage pane can show, in the order it checks for them. */
export type TravellingListState =
    /** No api-time account on this device: the pane offers nothing to link. */
    | { kind: 'signed-out' }
    /** The request never got an answer — transfers need a connection. */
    | { kind: 'offline' }
    /** api-time answered but could not serve the list (brobot down, a 5xx). */
    | { kind: 'unavailable' }
    /** Signed in, no Twitch account linked yet: the link prompt. */
    | { kind: 'unlinked' }
    | { kind: 'linked'; pokemon: TravellingPokemon[] };

/**
 * Why a Bring or Send back did not happen. Each has its own line
 * (`refusalKey`), and the ones this client decides — `roster-full`,
 * `fused`, `in-party` — never reach the network at all.
 */
export type TransferRefusal =
    | 'signed-out'
    | 'offline'
    | 'unavailable'
    | 'roster-full'
    | 'fused'
    | 'in-party'
    | 'not-linked'
    | 'not-found'
    | 'refused'
    | 'in-progress'
    | 'held-by-market'
    | 'register-closed'
    | `account-${AccountHold}`
    | 'away-elsewhere'
    | 'in-minecraft'
    | 'daily-limit'
    | 'failed';

export type TransferOutcome =
    | {
          ok: true;
          /** The roster entry it arrived as (bring), or the one removed (send-back). */
          entry: PmdRosterEntry | null;
          travelling: TravellingPokemon;
      }
    | { ok: false; reason: TransferRefusal };

/** How starting the Twitch link went; `navigating` means the page is leaving. */
export type LinkStartOutcome = 'navigating' | 'signed-out' | 'offline' | 'unavailable';

/**
 * Travelling Pokémon, the client half (brobot migration plan §4, doc 46).
 *
 * A brobot Pokémon is usable in ONE game at a time, and brobot's own
 * `activeGame` is the single source of truth for which. So this service never
 * decides where a Pokémon is — it asks api-time, and changes the local roster
 * only after api-time has answered 200:
 *
 * - **Bring** adds the roster entry the response describes: the register
 *   uuid as its id, `origin: 'brobot'`, sealed, at the capped level, with its
 *   moves mapped onto PMD's (`arrivalMoves`). It lands in storage, like a
 *   Trade Post withdrawal.
 * - **Send back** removes the entry. A party member is refused here, before
 *   any request — it has to be benched at the team desk first, because a
 *   Pokémon the player is about to take into a dungeon vanishing from the
 *   party is a worse surprise than one more click. Either one of a fusion
 *   (doc 113 §3) is refused the same way, until the two are separated.
 *
 * The rest of the game never waits on any of this (the offline rule): the
 * only callers are the storage pane and the settings row, both of which say
 * "needs a connection" and carry on.
 *
 * Every write carries an `Idempotency-Key`, minted per logical attempt and
 * REUSED while the last answer was unknown (offline, timeout, 5xx), exactly as
 * the Trade Post does — a Bring whose reply was lost is replayed by the
 * server, not performed twice.
 */
@Injectable({ providedIn: 'root' })
export class BrobotTransferService {
    private readonly auth = inject(PmdAuthService);
    private readonly arrivalMoves = inject(ARRIVAL_MOVES);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly notices = inject(TransferNoticeService);
    private readonly navigate = inject(PAGE_NAVIGATOR);
    /** The transfer routes, through their route definitions (`pmdRouteSend`). */
    private readonly http = inject(HttpClient);

    /** Idempotency keys of writes whose outcome is still unknown, by attempt. */
    private readonly attempts = new Map<string, string>();

    // ── the list ────────────────────────────────────────────────────────────

    /** Every brobot Pokémon on the linked Twitch account, and where each is. */
    async list(): Promise<TravellingListState> {
        if (!this.auth.isSignedIn()) return { kind: 'signed-out' };

        const answer = await this.call(
            pmdRouteSend(this.http, pmdTransfer.pmdListBrobotTravellers, {}),
            TravellingListResponseSchema,
        );
        if (!answer.ok) {
            if (answer.status === null) return { kind: 'offline' };
            if (answer.refusal === 'signed-out') return { kind: 'signed-out' };
            if (answer.refusal === 'malformed') console.warn('[Transfer] unexpected list shape', answer.parseError);
            return { kind: 'unavailable' };
        }
        return answer.data.linked
            ? { kind: 'linked', pokemon: answer.data.pokemon }
            : { kind: 'unlinked' };
    }

    // ── bring: brobot → PMD ─────────────────────────────────────────────────

    async bring(pokemon: TravellingPokemon): Promise<TransferOutcome> {
        // The cap is asked BEFORE the request, so a full roster is a refusal
        // that names its remedy rather than a Pokémon the server moved and
        // this save cannot hold. A replay of a bring that already landed here
        // costs no room, so an entry already under that id is let through.
        const alreadyHere =
            pokemon.registerId !== null &&
            (await this.save.getRoster()).some(entry => entry.id === pokemon.registerId);
        if (!alreadyHere && !(await this.save.canAddToRoster())) {
            return { ok: false, reason: 'roster-full' };
        }

        const answer = await this.move(pokemon.brobotId, 'bring');
        if (!answer.ok) return answer;

        const row = answer.response.pokemon;
        const level = row.mirror?.level ?? answer.response.travelling.pmdLevel;
        const moves = await this.arrivalMoves(
            row.species,
            level,
            row.mirror?.moves ?? answer.response.travelling.moves,
        );
        const entry = await this.save.addToRoster(row.species, level, {
            id: row.id,
            origin: 'brobot',
            registeredAt: row.createdAt,
            shiny: row.shiny,
            gender: row.gender ?? undefined,
            moves,
            xp: row.mirror?.xp ?? pmdXpForLevel(level),
            iq: row.mirror?.iq,
            toStorage: true,
        });
        this.sync.markDirty();
        return { ok: true, entry, travelling: answer.response.travelling };
    }

    // ── send-back: PMD → brobot ─────────────────────────────────────────────

    async sendBack(pokemon: TravellingPokemon): Promise<TransferOutcome> {
        const roster = pokemon.registerId ? await this.save.getRoster() : [];
        const entry = roster.find(r => r.id === pokemon.registerId) ?? null;
        if (entry && fusedWithWhom(fusionLinks(roster), entry.id)) return { ok: false, reason: 'fused' };
        if (entry && entry.partySlot >= 0) return { ok: false, reason: 'in-party' };

        // brobot is handed the level the register MIRRORS, which is whatever
        // this device last pushed. Push first, so the levels earned since the
        // last checkpoint go with it — best effort: a push that cannot land
        // (offline, an unanswered restore prompt) leaves the last one standing,
        // and brobot keeps the higher level either way.
        if (entry) await this.sync.pushSnapshot();

        const answer = await this.move(pokemon.brobotId, 'send-back');
        if (!answer.ok) return answer;

        if (entry) {
            await this.save.removeFromRoster([entry.id]);
            this.sync.markDirty();
        }
        return { ok: true, entry, travelling: answer.response.travelling };
    }

    // ── the Twitch link ─────────────────────────────────────────────────────

    /**
     * Start linking a Twitch account (brobot migration plan §3). The game
     * asks api-time for the authorize URL as JSON, with the session cookies
     * (`pmdRequest`: pmd-contracts defines no route for it),
     * so a refused session is a 401 here rather than a page of api-time's,
     * and navigates itself — in
     * this window, not a popup, and api-time's callback brings the player
     * back to `TWITCH_LINK_RETURN_PATH` with the outcome on the query.
     */
    async startTwitchLink(): Promise<LinkStartOutcome> {
        if (!this.auth.isSignedIn()) return 'signed-out';

        const query = new URLSearchParams({
            origin: window.location.origin,
            returnUrl: TWITCH_LINK_RETURN_PATH,
        });
        const answer = await pmdRequest({
            path: `/auth/twitch/link?${query.toString()}`,
            headers: { Accept: 'application/json' },
            timeoutMs: TRANSFER.requestTimeoutMs,
            session: this.auth,
        });
        if (!answer.ok) {
            if (answer.status === null) return 'offline';
            return answer.refusal === 'signed-out' ? 'signed-out' : 'unavailable';
        }
        const url = isRecord(answer.data) ? answer.data['url'] : undefined;
        if (typeof url !== 'string') return 'unavailable';
        this.navigate(url);
        return 'navigating';
    }

    /**
     * Read — once — the outcome api-time's callback put on the URL, raise the
     * banner for it, and take it back off the address bar so a reload does
     * not announce it again. Called by the banner as it mounts.
     */
    consumeLinkResult(): void {
        const url = new URL(window.location.href);
        const outcome = url.searchParams.get(TWITCH_LINK_PARAM);
        if (outcome === null) return;
        url.searchParams.delete(TWITCH_LINK_PARAM);
        window.history.replaceState(window.history.state, '', url.toString());
        this.notices.show(linkResultKey(outcome));
    }

    // ── internals ───────────────────────────────────────────────────────────

    private async move(
        brobotId: string,
        direction: TransferDirection,
    ): Promise<{ ok: true; response: TransferResponse } | { ok: false; reason: TransferRefusal }> {
        if (!this.auth.isSignedIn()) return { ok: false, reason: 'signed-out' };

        const attempt = `${direction}:${brobotId}`;
        let key = this.attempts.get(attempt);
        if (!key) {
            key = newIdempotencyKey();
            this.attempts.set(attempt, key);
        }
        const route = direction === 'bring' ? pmdTransfer.pmdBringFromBrobot : pmdTransfer.pmdSendBackToBrobot;
        const answer = await this.call(
            pmdRouteSend(this.http, route, { params: { brobotId } }, { headers: { 'Idempotency-Key': key } }),
            TransferResponseSchema,
        );
        // No answer, or a 5xx: the server may have done it. Keep the key, so
        // the retry is a replay rather than a second move.
        if (!answer.ok && answer.status === null) return { ok: false, reason: 'offline' };
        if (!answer.ok && answer.refusal === 'unavailable') return { ok: false, reason: 'unavailable' };
        this.attempts.delete(attempt);

        if (answer.ok) return { ok: true, response: answer.data };
        if (answer.refusal === 'malformed') {
            // It moved (200), but not in a shape this build can place. Nothing
            // local changes; the list will show where it really is.
            console.warn('[Transfer] unexpected transfer shape', answer.parseError);
            return { ok: false, reason: 'failed' };
        }
        if (answer.refusal === 'signed-out') return { ok: false, reason: 'signed-out' };
        return { ok: false, reason: refusalFromBody(answer.body) };
    }

    /**
     * One call to a transfer route (`pmdCall`), bounded by
     * `TRANSFER.requestTimeoutMs` over the whole call, the session renewal
     * after a 401 included, on the player's session.
     */
    private call<T>(send: PmdCallSend, schema: PmdResponseSchema<T>): Promise<PmdRequestResult<T>> {
        return pmdCall(send, { schema, timeoutMs: TRANSFER.requestTimeoutMs, session: this.auth });
    }
}

/** A keyed 4xx body (`{ code, reason? }`) → the refusal the player is told. */
export function refusalFromBody(body: unknown): TransferRefusal {
    const hold = accountHoldIn(body);
    if (hold) return `account-${hold}`;
    const { code, reason } = (body ?? {}) as { code?: unknown; reason?: unknown };
    switch (code) {
        case TRANSFER_ERRORS.twitchNotLinked:
            return 'not-linked';
        case TRANSFER_ERRORS.pokemonNotFound:
            return 'not-found';
        case TRANSFER_ERRORS.brobotRefused:
            return 'refused';
        case TRANSFER_ERRORS.inProgress:
            return 'in-progress';
        case TRANSFER_ERRORS.dailySendLimit:
            return 'daily-limit';
        case TRANSFER_ERRORS.brobotUnavailable:
        case TRANSFER_ERRORS.brobotNotConfigured:
            return 'unavailable';
        case TRANSFER_ERRORS.blocked:
            return reason === 'held-by-market' ||
                reason === 'register-closed' ||
                reason === 'away-elsewhere' ||
                reason === 'in-minecraft'
                ? reason
                : 'refused';
        default:
            return 'failed';
    }
}

/**
 * The line for a refusal. Written out rather than built from the value:
 * `validate:story-keys` reads the SOURCE for keys, and a key assembled by
 * concatenation is one it cannot check.
 */
export function refusalKey(reason: TransferRefusal): string {
    switch (reason) {
        case 'signed-out':
            return 'transfer.refusal.signedOut';
        case 'offline':
            return 'transfer.refusal.offline';
        case 'unavailable':
            return 'transfer.refusal.unavailable';
        case 'roster-full':
            return 'transfer.refusal.rosterFull';
        case 'fused':
            return 'transfer.refusal.fused';
        case 'in-party':
            return 'transfer.refusal.inParty';
        case 'not-linked':
            return 'transfer.refusal.notLinked';
        case 'not-found':
            return 'transfer.refusal.notFound';
        case 'refused':
            return 'transfer.refusal.refused';
        case 'in-progress':
            return 'transfer.refusal.inProgress';
        case 'held-by-market':
            return 'transfer.refusal.heldByMarket';
        case 'register-closed':
            return 'transfer.refusal.registerClosed';
        case 'account-banned':
            return 'transfer.refusal.accountBanned';
        case 'account-frozen':
            return 'transfer.refusal.accountFrozen';
        case 'away-elsewhere':
            return 'transfer.refusal.awayElsewhere';
        case 'in-minecraft':
            return 'transfer.refusal.inMinecraft';
        case 'daily-limit':
            return 'transfer.refusal.dailyLimit';
        default:
            return 'transfer.refusal.failed';
    }
}

/** `?twitchLink=<outcome>` → the banner line (TRANSFER_ERRORS codes, plus two). */
export function linkResultKey(outcome: string): string {
    switch (outcome) {
        case 'linked':
            return 'transfer.link.result.linked';
        case 'denied':
            return 'transfer.link.result.denied';
        case TRANSFER_ERRORS.twitchAlreadyLinked:
            return 'transfer.link.result.alreadyLinked';
        case TRANSFER_ERRORS.twitchLinkExists:
            return 'transfer.link.result.linkExists';
        case TRANSFER_ERRORS.twitchNotConfigured:
            return 'transfer.link.result.notConfigured';
        default:
            return 'transfer.link.result.failed';
    }
}

/** A link start that did NOT leave the page, explained. */
export function linkStartKey(outcome: Exclude<LinkStartOutcome, 'navigating'>): string {
    switch (outcome) {
        case 'signed-out':
            return 'transfer.link.start.signedOut';
        case 'offline':
            return 'transfer.link.start.offline';
        default:
            return 'transfer.link.start.unavailable';
    }
}
