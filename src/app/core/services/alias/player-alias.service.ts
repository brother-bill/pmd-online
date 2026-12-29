import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import type { Observable } from 'rxjs';
import {
    DEFAULT_TEAM_NAME,
    MyPlayerCardSchema,
    PLAYER_NAME_ERROR_CODES,
    PlayerNameProblemSchema,
    PlayerNameResponseSchema,
    pmdHome,
} from '@singularity/pmd-contracts';
import type { MyPlayerCard, PlayerNameProblem, UnfitNameKind } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PmdReadService } from '../pmd-read/pmd-read.service';
import { keepCardBadges, keptCardBadges } from './card-badges-hint';
import { BALANCE } from '../../../shared/config/balance.config';
import { pmdCall } from '../../../shared/lib/http/pmd-call';
import { pmdRouteSend } from '../../../shared/lib/http/pmd-route';
import { isRecord } from '../../../shared/lib/util/is-record';
import { cardBadges, playerBadgesOf, type PlayerBadgeView } from '../../../shared/lib/player-badges/player-badges';

/** A card's badge ids as the server sent them; an absent list is none. */
function badgeIdsOf(card: MyPlayerCard): string[] {
    return (cardBadges(card) ?? []).filter((id): id is string => typeof id === 'string');
}

/** What a surface needs to draw a player: a byline and a face. */
export interface PlayerAlias {
    name: string;
    /** Species for the portrait — resolve it with `getPMDSpriteInfo`. */
    avatar: string;
}

/**
 * How `PUT /pmd/players/me/name` ended (`PlayerAliasService.setName`).
 *
 * - `ok`: stored; `alias` is the card's new byline, `chosen` the stored name
 *   (null: the pseudonym again) and `nextChangeAt` when another may be chosen.
 * - `cooldown`: 429 `name-cooldown`, a name was chosen in the last window;
 *   `nextChangeAt` is when it ends (null when the body did not say).
 * - `invalid`: 400 `name-invalid`, the name breaks `checkPlayerName`;
 *   `problem` is the body's `reason` when it is one this build knows.
 * - `rate-limited`: any other 429 (the route's request limit).
 * - `signed-out`: a 401 the session could not renew.
 * - `failed`: no answer, a 5xx, another refusal or a body this build cannot
 *   read. Whether the name changed is unknown; the card is read again.
 */
export type PlayerNameOutcome =
    | { ok: true; alias: PlayerAlias; chosen: string | null; nextChangeAt: string | null }
    | { ok: false; reason: 'cooldown'; nextChangeAt: string | null }
    | { ok: false; reason: 'invalid'; problem: PlayerNameProblem | null }
    | { ok: false; reason: 'rate-limited' | 'signed-out' | 'failed' };

/** One `GET /pmd/players/me` in flight, for one account. */
interface CardRead {
    account: string;
    promise: Promise<PlayerAlias | null>;
}

/**
 * The signed-in player's OWN pseudonym (owner, 2026-09-22).
 *
 * Everybody else's arrives attached to whatever names them — a home
 * directory entry carries a `PlayerCard`. Your own is the one case with nothing to ride along on, which
 * is the entire reason this service exists: the account line has to be able
 * to say "you are Brave Charizard #4821" so a player recognises their own
 * name where others see it.
 *
 * It cannot be derived here. The pseudonym is keyed by a server secret
 * precisely so that a client cannot turn an account id back into a name (or
 * the other way round), so this is a fetch — `GET /pmd/players/me`, which is
 * the card every other player would see.
 *
 * Signed out there is nothing to ask for and `alias()` stays null; the dialog
 * shows the sign-in button in that state anyway.
 *
 * The same answer says whether the owner granted this account Helper
 * (`MyPlayerCardSchema`'s `helper`, owner 2026-12-08), which only the player
 * themselves is told. `HelperBadgeService` reads it as `helper()` and asks
 * for the card whenever an account session is ready or starts.
 *
 * `setName` chooses the name shown in place of the pseudonym (`PUT
 * /pmd/players/me/name`, Settings → Account → Display name), and its answer
 * IS the card as others now see it, so the account line moves with it.
 * Everywhere else the byline already went out (the Zosma session's ticket,
 * above all) hears of it through `nameChanged$`.
 */
@Injectable({ providedIn: 'root' })
export class PlayerAliasService {
    private readonly auth = inject(PmdAuthService);
    private readonly reads = inject(PmdReadService);
    /** `GET /pmd/players/me`, through its route definition (`pmdRouteSend`). */
    private readonly http = inject(HttpClient);

    private readonly _card = signal<MyPlayerCard | null>(null);
    /** The read in flight, and whose account it asks for (`accountKey`). */
    private inFlight: CardRead | null = null;
    /**
     * Bumped by every card `setName` stores, so a `GET` begun before it
     * (and answered with the old byline) never lands over the newer card.
     */
    private cardWrites = 0;

    private readonly nameChanges = new Subject<PlayerAlias>();
    /**
     * The byline others see changed: a `setName` that stored a name (or the
     * pseudonym again) different from the card this service held, for the
     * account still signed in. Emitted after the card is replaced.
     *
     * The name other players see in Zosma is not read from the card: it is
     * the world ticket's `alias` claim, fixed for the life of the relay
     * session that ticket opened. So the multiplayer feature listens here
     * and renews that session (`PartySessionService.renewWorldName`);
     * without it, everyone else kept seeing the old name until the player
     * happened to reconnect (Discord, 2026-12-19).
     */
    readonly nameChanged$: Observable<PlayerAlias> = this.nameChanges.asObservable();

    /** The player's pseudonym, once fetched. Null until then. */
    readonly alias = computed<PlayerAlias | null>(() => {
        const card = this._card();
        return card ? { name: card.alias, avatar: card.aliasAvatar } : null;
    });

    /**
     * True only when the latest card says the owner granted this account
     * Helper, and that card is the signed-in account's own (a card fetched
     * for the previous account never speaks for the next). A card from an
     * api-time that predates the field, no card, or a card for someone else
     * reads false.
     */
    readonly helper = computed(() => {
        const card = this._card();
        return card !== null && card.helper === true && card.userId === this.auth.user()?.id;
    });

    /**
     * The badges on my own card (#6137): the card's `badges`, with `helper()`
     * merged in, so Helper shows once. Under the same rule as `helper()`: a
     * card for another account (the previous one) shows none. None until the
     * card is fetched, and none from an api-time without badges.
     */
    readonly badges = computed<readonly PlayerBadgeView[]>(() => {
        const card = this._card();
        if (card === null || card.userId !== this.auth.user()?.id) return [];
        return playerBadgesOf(cardBadges(card), this.helper());
    });

    /**
     * My name of this kind that other players are shown something else for,
     * as api-time last read it; null when it shows mine. Under the same rule
     * as `helper()`: a card for another account says nothing about this one.
     */
    unfitName(kind: UnfitNameKind): string | null {
        const card = this._card();
        if (card === null || card.userId !== this.auth.user()?.id) return null;
        return card.unfitNames?.find(unfit => unfit.kind === kind)?.name ?? null;
    }

    /**
     * The team name to send where api-time is not in between (the party's
     * presence, a live home visit): mine, or the default one while mine is
     * the name api-time will not show. A new name is sent as it is at once.
     */
    teamNameForOthers(teamName: string): string {
        return this.unfitName('team') === teamName ? DEFAULT_TEAM_NAME : teamName;
    }

    /**
     * The badge ids on the signed-in account's card: the card's own once it
     * has been read, and until then (offline, a boot still waiting) the last
     * ones this device saw for this account. None signed out.
     */
    lastKnownBadgeIds(): readonly string[] {
        // Not `user()`: offline from the start it is null, and the kept ids
        // are for exactly then.
        const userId = this.auth.accountId();
        if (userId === null) return [];
        const card = this._card();
        return card?.userId === userId ? badgeIdsOf(card) : keptCardBadges(userId);
    }

    /**
     * Fetch it once per session. Best-effort in the same sense as every other
     * read in this app: an unreachable server leaves the account line saying
     * nothing rather than showing an error over a cosmetic field.
     */
    load(): Promise<PlayerAlias | null> {
        if (!this.auth.isSignedIn()) return Promise.resolve(null);
        // Shared between concurrent callers of ONE account: a read begun for
        // the previous account answers nothing for this one (`PmdReadService`
        // drops it), so a switch asks again rather than waiting on it.
        const account = this.accountKey();
        if (this.inFlight?.account === account) return this.inFlight.promise;
        const flight: CardRead = {
            account,
            promise: this.fetch().finally(() => {
                if (this.inFlight === flight) this.inFlight = null;
            }),
        };
        this.inFlight = flight;
        return flight.promise;
    }

    /** `load()`, unless the signed-in account's card is already here. */
    loadOnce(): Promise<PlayerAlias | null> {
        const card = this._card();
        return card && card.userId === this.auth.user()?.id ? Promise.resolve(this.alias()) : this.load();
    }

    /** Drop the cached card — the next `load()` asks again (sign-out/in). */
    reset(): void {
        this._card.set(null);
    }

    /**
     * Choose the name other players see (`name`, sent raw: api-time applies
     * `checkPlayerName` itself), or go back to the pseudonym (`null`). Never
     * rejects. A stored name replaces the card with the one the answer
     * carries, unless the account changed while the request was out; an
     * answer whose fate is unknown (`failed`) drops the cached read, so the
     * next `load()` asks the server again.
     */
    async setName(name: string | null): Promise<PlayerNameOutcome> {
        if (!this.auth.isSignedIn()) return { ok: false, reason: 'signed-out' };
        const account = this.accountKey();
        const result = await pmdCall(pmdRouteSend(this.http, pmdHome.pmdSetMyPlayerName, { body: { name } }), {
            schema: PlayerNameResponseSchema,
            timeoutMs: BALANCE.playerNameTimeoutMs,
            session: this.auth,
        });
        if (result.ok) {
            const { card } = result.data;
            this.reads.invalidate(['/pmd/players/me']);
            if (account === this.accountKey()) {
                const before = this._card();
                this.cardWrites += 1;
                this.hold(card);
                // Unknown before (never read) counts as changed: a renewal
                // that was not needed costs one reconnect, a missed one
                // leaves the old name up for everyone else.
                const sameCard = before !== null && before.userId === card.userId;
                if (!sameCard || before.alias !== card.alias) {
                    this.nameChanges.next({ name: card.alias, avatar: card.aliasAvatar });
                }
            }
            return {
                ok: true,
                alias: { name: card.alias, avatar: card.aliasAvatar },
                chosen: result.data.name,
                nextChangeAt: result.data.nextChangeAt,
            };
        }
        const body = isRecord(result.body) ? result.body : {};
        if (result.status === 429 && body['code'] === PLAYER_NAME_ERROR_CODES.cooldown) {
            const next = body['nextChangeAt'];
            return { ok: false, reason: 'cooldown', nextChangeAt: typeof next === 'string' ? next : null };
        }
        if (result.status === 400 && body['code'] === PLAYER_NAME_ERROR_CODES.invalid) {
            const problem = PlayerNameProblemSchema.safeParse(body['reason']);
            return { ok: false, reason: 'invalid', problem: problem.success ? problem.data : null };
        }
        if (result.refusal === 'rate-limited') return { ok: false, reason: 'rate-limited' };
        if (result.refusal === 'signed-out') return { ok: false, reason: 'signed-out' };
        if (result.refusal !== 'refused') this.reads.invalidate(['/pmd/players/me']);
        return { ok: false, reason: 'failed' };
    }

    private async fetch(): Promise<PlayerAlias | null> {
        const writes = this.cardWrites;
        // Keyed by the path it requests, as every shared read is.
        const { data } = await this.reads.read(
            '/pmd/players/me',
            pmdRouteSend(this.http, pmdHome.pmdGetMyPlayerCard, {}),
            body => {
                const parsed = MyPlayerCardSchema.safeParse(body);
                return parsed.success ? parsed.data : null;
            },
        );
        // A failed read (offline, a refusal, a malformed body) keeps the last
        // answer: it never clears the name, and never turns Helper on.
        // A card `setName` stored meanwhile is newer than this answer.
        if (data && writes === this.cardWrites) this.hold(data);
        return this.alias();
    }

    /** The server's latest card: the one shown, and its badges kept for offline. */
    private hold(card: MyPlayerCard): void {
        this._card.set(card);
        keepCardBadges(card.userId, badgeIdsOf(card));
    }

    private accountKey(): string {
        return `${this.auth.accountVersion}:${this.auth.user()?.id ?? ''}`;
    }
}
