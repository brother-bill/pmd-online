import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
    MINECRAFT_TRAVEL_ERRORS,
    MinecraftTravelListResponseSchema,
    MinecraftTravelResponseSchema,
    pmdTransfer,
    pmdXpForLevel,
} from '@singularity/pmd-contracts';
import type {
    MinecraftTravelAction,
    MinecraftTravelResponse,
    MinecraftTraveller,
    RegisterMirror,
    RegisterOrigin,
    RegisteredPokemon,
} from '@singularity/pmd-contracts';
import { TRANSFER } from '../../../shared/config/balance.config';
import { ARRIVAL_MOVES } from './arrival-moves.token';
import { newIdempotencyKey } from '../../../shared/lib/registry/registry-queue';
import { accountHoldIn, type AccountHold } from '../../../shared/lib/http/account-hold';
import { pmdCall, type PmdCallSend } from '../../../shared/lib/http/pmd-call';
import { pmdRouteSend } from '../../../shared/lib/http/pmd-route';
import type { PmdRequestResult, PmdResponseSchema } from '../../../shared/lib/http/pmd-request';
import { fusedWithWhom, fusionLinks, type FusionLinks } from '../../../shared/lib/pokemon-data/fusions';
import { hatchlingRosterOrigin } from '../../../shared/lib/roster/hatchling-origin';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import type { PmdRosterEntry, RosterOrigin } from '../database/database.service';

/** What Minecraft's half of the Travelling tab can show, in the order it checks for them. */
export type MinecraftListState =
    /** No api-time account on this device. */
    | { kind: 'signed-out' }
    /** The request never got an answer. */
    | { kind: 'offline' }
    /** api-time answered but could not serve the list (a 5xx, a body off contract). */
    | { kind: 'unavailable' }
    /** The server has no Minecraft travel configured: the tab is not shown at all. */
    | { kind: 'not-available' }
    /** Signed in, no Minecraft account linked: the prompt pointing at Settings. */
    | { kind: 'unlinked' }
    | { kind: 'linked'; minecraftName: string | null; travellers: MinecraftTraveller[] };

/**
 * Why a roster entry cannot be sent, decided here before any request:
 * `unregistered` (only a register row can travel), `anchor` (the hero and
 * the partner stay), `fused` (either one of a fusion, doc 113 §3: separate
 * them first), `in-party` (bench it first, as brobot's Send back asks)
 * and `holding` (held items stay in their own game, so it hands the item
 * back at the team desk first rather than losing it).
 */
export type MinecraftSendBlock = 'unregistered' | 'anchor' | 'fused' | 'in-party' | 'holding';

/** Why a Send, Bring or Cancel did not happen. Each has its own line (`minecraftRefusalKey`). */
export type MinecraftRefusal =
    | MinecraftSendBlock
    | 'signed-out'
    | 'offline'
    | 'unavailable'
    | 'roster-full'
    | 'not-linked'
    | 'not-found'
    | 'unknown-species'
    | 'refused'
    | 'claimed'
    | 'in-progress'
    | 'held-by-market'
    | 'register-closed'
    | 'daily-limit'
    | 'daily-legendary-limit'
    | `account-${AccountHold}`
    | 'failed';

export type MinecraftOutcome =
    | {
          ok: true;
          /** The roster entry it arrived as (bring, cancel), or the one removed (send). */
          entry: PmdRosterEntry | null;
          /** The traveller as it now stands; null once it is home (bring, cancel). */
          traveller: MinecraftTraveller | null;
      }
    | { ok: false; reason: MinecraftRefusal };

/** The story cast anchors, which never leave the roster. */
export interface RosterAnchors {
    heroRosterId?: string | null;
    partnerRosterId?: string | null;
}

/**
 * Can this roster entry be sent to Minecraft? Null when it can. Pure, so the
 * picker shows the same answer the Send would give, before the press.
 * `fusions` are the whole roster's (`fusionLinks`).
 */
export function minecraftSendBlock(
    entry: PmdRosterEntry,
    anchors: RosterAnchors,
    fusions: FusionLinks<unknown>,
): MinecraftSendBlock | null {
    if (entry.registered !== true) return 'unregistered';
    if (entry.id === anchors.heroRosterId || entry.id === anchors.partnerRosterId) return 'anchor';
    if (fusedWithWhom(fusions, entry.id) !== undefined) return 'fused';
    if (entry.partySlot >= 0) return 'in-party';
    if (entry.heldItem) return 'holding';
    return null;
}

/**
 * Travelling Pokémon, PMD ⇄ Minecraft (Cobblemon), the client half
 * (`minecraft-travel.ts` in pmd-contracts). The brobot service's shape:
 * api-time decides where a Pokémon is, and the local roster changes only
 * after it has answered 200.
 *
 * - **Send** (PMD → Minecraft) removes the roster entry. Only a registered
 *   entry can go, and only from storage with nothing held
 *   (`minecraftSendBlock`). The save is pushed first, so the register's
 *   mirror — what Minecraft builds the Pokémon from — has the levels earned
 *   since the last checkpoint.
 * - **Bring** (an `arrived` deposit) adds the entry the response describes:
 *   the register uuid as its id, `origin: 'minecraft'`, sealed, the mirror's
 *   level, XP and moves, and the form it arrived as (`arrivedAs`: an Unown B
 *   is an Unown drawn as its B), into storage.
 * - **Cancel** (an `on-the-way` delivery the server has not claimed) adds the
 *   entry back. It never left, so it gets back the origin it had when this
 *   device sent it; a Pokémon sent from another device gets the nearest
 *   roster origin of its register row (`rosterOriginFor`).
 *
 * Every write carries an `Idempotency-Key`, minted per logical attempt and
 * reused while the last answer was unknown (offline, timeout, 5xx).
 */
@Injectable({ providedIn: 'root' })
export class MinecraftTransferService {
    private readonly auth = inject(PmdAuthService);
    private readonly arrivalMoves = inject(ARRIVAL_MOVES);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    /** The travel routes, through their route definitions (`pmdRouteSend`). */
    private readonly http = inject(HttpClient);

    /** Idempotency keys of writes whose outcome is still unknown, by attempt. */
    private readonly attempts = new Map<string, string>();
    /** Register id → the roster origin it had when this device sent it, for a Cancel. */
    private readonly sentOrigins = new Map<string, RosterOrigin>();

    // ── the list ────────────────────────────────────────────────────────────

    async list(): Promise<MinecraftListState> {
        if (!this.auth.isSignedIn()) return { kind: 'signed-out' };

        const answer = await this.call(
            pmdRouteSend(this.http, pmdTransfer.pmdListMinecraftTravellers, {}),
            MinecraftTravelListResponseSchema,
        );
        if (!answer.ok) {
            if (answer.status === null) return { kind: 'offline' };
            if (answer.refusal === 'signed-out') return { kind: 'signed-out' };
            if (answer.refusal === 'malformed') {
                console.warn('[MinecraftTransfer] unexpected list shape', answer.parseError);
                return { kind: 'unavailable' };
            }
            return errorCode(answer.body) === MINECRAFT_TRAVEL_ERRORS.notConfigured
                ? { kind: 'not-available' }
                : { kind: 'unavailable' };
        }
        const { available, linked, minecraftName, travellers } = answer.data;
        if (!available) return { kind: 'not-available' };
        return linked ? { kind: 'linked', minecraftName, travellers } : { kind: 'unlinked' };
    }

    // ── send: PMD → Minecraft ───────────────────────────────────────────────

    async send(rosterId: string): Promise<MinecraftOutcome> {
        const roster = await this.save.getRoster();
        const entry = roster.find(r => r.id === rosterId);
        if (!entry) return { ok: false, reason: 'not-found' };
        const block = minecraftSendBlock(entry, await this.save.getProfile(), fusionLinks(roster));
        if (block) return { ok: false, reason: block };

        // Best effort: a push that cannot land leaves the last mirror standing.
        await this.sync.pushSnapshot();

        const answer = await this.post('send', entry.id, headers =>
            pmdRouteSend(this.http, pmdTransfer.pmdSendToMinecraft, { params: { registerId: entry.id } }, { headers }),
        );
        if (!answer.ok) return answer;

        this.sentOrigins.set(entry.id, entry.origin ?? 'unfiled');
        await this.save.removeFromRoster([entry.id]);
        this.sync.markDirty();
        return { ok: true, entry, traveller: answer.response.traveller };
    }

    // ── bring: an arrival into the party ────────────────────────────────────

    async bring(traveller: MinecraftTraveller): Promise<MinecraftOutcome> {
        if (traveller.state !== 'arrived' || !traveller.transferId) {
            return { ok: false, reason: 'not-found' };
        }
        if (!(await this.hasRoomFor(traveller.registerId))) return { ok: false, reason: 'roster-full' };

        const transferId = traveller.transferId;
        const answer = await this.post('bring', transferId, headers =>
            pmdRouteSend(this.http, pmdTransfer.pmdBringFromMinecraft, { params: { transferId } }, { headers }),
        );
        if (!answer.ok) return answer;

        const entry = await this.addFromRegister(answer.response.pokemon, traveller, 'minecraft');
        return { ok: true, entry, traveller: null };
    }

    // ── cancel: an on-the-way delivery back into the party ──────────────────

    async cancel(traveller: MinecraftTraveller): Promise<MinecraftOutcome> {
        if (traveller.state !== 'on-the-way' || !traveller.transferId) {
            return { ok: false, reason: 'not-found' };
        }
        if (!(await this.hasRoomFor(traveller.registerId))) return { ok: false, reason: 'roster-full' };

        const transferId = traveller.transferId;
        const answer = await this.post('cancel', transferId, headers =>
            pmdRouteSend(this.http, pmdTransfer.pmdCancelMinecraftDelivery, { params: { transferId } }, { headers }),
        );
        if (!answer.ok) return answer;

        const row = answer.response.pokemon;
        const origin = this.sentOrigins.get(row.id) ?? rosterOriginFor(row.origin);
        const entry = await this.addFromRegister(row, traveller, origin);
        this.sentOrigins.delete(row.id);
        return { ok: true, entry, traveller: null };
    }

    // ── internals ───────────────────────────────────────────────────────────

    /**
     * The cap is asked BEFORE the request, so a full roster is a refusal that
     * names its remedy. A replay of a move that already landed here costs no
     * room, so an entry already under that id is let through.
     */
    private async hasRoomFor(registerId: string): Promise<boolean> {
        const alreadyHere = (await this.save.getRoster()).some(entry => entry.id === registerId);
        return alreadyHere || (await this.save.canAddToRoster());
    }

    private async addFromRegister(
        row: RegisteredPokemon,
        traveller: MinecraftTraveller,
        origin: RosterOrigin,
    ): Promise<PmdRosterEntry> {
        const level = row.mirror?.level ?? traveller.pmdLevel;
        const moves = await this.arrivalMoves(row.species, level, row.mirror?.moves ?? []);
        const entry = await this.save.addToRoster(row.species, level, {
            id: row.id,
            origin,
            registeredAt: row.createdAt,
            shiny: row.shiny,
            gender: row.gender ?? undefined,
            moves,
            xp: row.mirror?.xp ?? pmdXpForLevel(level),
            iq: row.mirror?.iq,
            statBoosts: mirrorBoosts(row.mirror),
            // The register row's, from this answer: where PMD shows it as its
            // species, the exact form it came as (its art and its label).
            arrivedAs: row.arrivedAs ?? null,
            toStorage: true,
        });
        this.sync.markDirty();
        return entry;
    }

    /** One travel write. `send` builds it with the attempt's `Idempotency-Key` header. */
    private async post(
        action: MinecraftTravelAction,
        subject: string,
        send: (headers: { 'Idempotency-Key': string }) => PmdCallSend,
    ): Promise<{ ok: true; response: MinecraftTravelResponse } | { ok: false; reason: MinecraftRefusal }> {
        if (!this.auth.isSignedIn()) return { ok: false, reason: 'signed-out' };

        const attempt = `${action}:${subject}`;
        let key = this.attempts.get(attempt);
        if (!key) {
            key = newIdempotencyKey();
            this.attempts.set(attempt, key);
        }
        const answer = await this.call(send({ 'Idempotency-Key': key }), MinecraftTravelResponseSchema);
        // No answer, or a 5xx: the server may have done it. Keep the key, so
        // the retry is a replay rather than a second move.
        if (!answer.ok && answer.status === null) return { ok: false, reason: 'offline' };
        if (!answer.ok && answer.refusal === 'unavailable') return { ok: false, reason: 'unavailable' };
        this.attempts.delete(attempt);

        if (answer.ok) return { ok: true, response: answer.data };
        if (answer.refusal === 'malformed') {
            // It moved (200), but not in a shape this build can place. Nothing
            // local changes; the list will show where it really is.
            console.warn('[MinecraftTransfer] unexpected travel shape', answer.parseError);
            return { ok: false, reason: 'failed' };
        }
        if (answer.refusal === 'signed-out') return { ok: false, reason: 'signed-out' };
        return { ok: false, reason: minecraftRefusalFromBody(answer.body) };
    }

    /**
     * One call to a travel route (`pmdCall`), bounded by
     * `TRANSFER.requestTimeoutMs` over the whole call, the session renewal
     * after a 401 included, on the player's session.
     */
    private call<T>(send: PmdCallSend, schema: PmdResponseSchema<T>): Promise<PmdRequestResult<T>> {
        return pmdCall(send, { schema, timeoutMs: TRANSFER.requestTimeoutMs, session: this.auth });
    }
}

function errorCode(body: unknown): unknown {
    return (body as { code?: unknown } | null)?.code;
}

/** The mirror's vitamin boosts, without the zeros; undefined when there are none. */
function mirrorBoosts(mirror: RegisterMirror | null): PmdRosterEntry['statBoosts'] {
    if (!mirror) return undefined;
    const boosts = Object.fromEntries(
        Object.entries(mirror.statBoosts).filter(([, value]) => value !== 0),
    ) as NonNullable<PmdRosterEntry['statBoosts']>;
    return Object.keys(boosts).length > 0 ? boosts : undefined;
}

/**
 * The roster origin nearest a register origin, for a Cancel this device did
 * not send. A `recruit` row does not say whether it was a wild, boss or pond
 * recruit, so it is `unfiled` rather than a guess. An `egg` row is filed as
 * the hatch files it (`hatchlingRosterOrigin`).
 */
export function rosterOriginFor(origin: RegisterOrigin): RosterOrigin {
    switch (origin) {
        case 'starter':
            return 'quiz';
        case 'partner':
        case 'raid':
        case 'vault':
        case 'brobot':
        case 'minecraft':
            return origin;
        case 'egg':
            return hatchlingRosterOrigin();
        default:
            return 'unfiled';
    }
}

/** A keyed 4xx body (`{ code, reason?, refusal? }`) → the refusal the player is told. */
export function minecraftRefusalFromBody(body: unknown): MinecraftRefusal {
    const hold = accountHoldIn(body);
    if (hold) return `account-${hold}`;
    const { code, reason, refusal } = (body ?? {}) as {
        code?: unknown;
        reason?: unknown;
        refusal?: unknown;
    };
    switch (code) {
        case MINECRAFT_TRAVEL_ERRORS.notConfigured:
            return 'unavailable';
        case MINECRAFT_TRAVEL_ERRORS.notLinked:
            return 'not-linked';
        case MINECRAFT_TRAVEL_ERRORS.pokemonNotFound:
        case MINECRAFT_TRAVEL_ERRORS.transferNotFound:
            return 'not-found';
        case MINECRAFT_TRAVEL_ERRORS.alreadyClaimed:
            return 'claimed';
        case MINECRAFT_TRAVEL_ERRORS.inProgress:
            return 'in-progress';
        case MINECRAFT_TRAVEL_ERRORS.dailySendLimit:
            return 'daily-limit';
        case MINECRAFT_TRAVEL_ERRORS.dailyLegendaryLimit:
            return 'daily-legendary-limit';
        case MINECRAFT_TRAVEL_ERRORS.refused:
            return refusal === 'unknown-species' ? 'unknown-species' : 'refused';
        case MINECRAFT_TRAVEL_ERRORS.blocked:
            return reason === 'held-by-market' || reason === 'register-closed' ? reason : 'refused';
        default:
            return 'failed';
    }
}

/**
 * The line for a refusal. Written out rather than built from the value:
 * `validate:story-keys` reads the SOURCE for keys.
 */
export function minecraftRefusalKey(reason: MinecraftRefusal): string {
    switch (reason) {
        case 'unregistered':
            return 'minecraftTravel.refusal.unregistered';
        case 'anchor':
            return 'minecraftTravel.refusal.anchor';
        case 'fused':
            return 'minecraftTravel.refusal.fused';
        case 'in-party':
            return 'minecraftTravel.refusal.inParty';
        case 'holding':
            return 'minecraftTravel.refusal.holding';
        case 'signed-out':
            return 'minecraftTravel.refusal.signedOut';
        case 'offline':
            return 'minecraftTravel.refusal.offline';
        case 'unavailable':
            return 'minecraftTravel.refusal.unavailable';
        case 'roster-full':
            return 'minecraftTravel.refusal.rosterFull';
        case 'not-linked':
            return 'minecraftTravel.refusal.notLinked';
        case 'not-found':
            return 'minecraftTravel.refusal.notFound';
        case 'unknown-species':
            return 'minecraftTravel.refusal.unknownSpecies';
        case 'refused':
            return 'minecraftTravel.refusal.refused';
        case 'claimed':
            return 'minecraftTravel.refusal.claimed';
        case 'in-progress':
            return 'minecraftTravel.refusal.inProgress';
        case 'held-by-market':
            return 'minecraftTravel.refusal.heldByMarket';
        case 'register-closed':
            return 'minecraftTravel.refusal.registerClosed';
        case 'daily-limit':
            return 'minecraftTravel.refusal.dailyLimit';
        case 'daily-legendary-limit':
            return 'minecraftTravel.refusal.dailyLegendaryLimit';
        case 'account-banned':
            return 'minecraftTravel.refusal.accountBanned';
        case 'account-frozen':
            return 'minecraftTravel.refusal.accountFrozen';
        default:
            return 'minecraftTravel.refusal.failed';
    }
}
