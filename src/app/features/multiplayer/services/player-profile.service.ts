import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
    pmdHome,
    type PlayerCard,
    type PlayerProfileStats,
    type WorldPlayerRelation,
    type WorldPlayerWalker,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import type { PmdRequestRefused } from '../../../shared/lib/http/pmd-request';
import { retryAfterDelayMs } from '../../../shared/lib/http/retry-after';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { MarkedWorldPlayerCardResponseSchema, type GuildMark } from '../lib/guild-mark.contract';
import { presenceName } from '../lib/parse';
import { PartySessionService } from './party-session.service';

/**
 * A world peer's player card (#4541, doc 50 §8): who a stranger in Zosma is,
 * beyond the pseudonym their presence carries.
 *
 * A world peer carries no account id, and this client never learns one. So
 * the card is two hops: the relay's card token for the peer
 * (`PartySessionService.requestWorldCard`, a `card` frame), then api-time's
 * card for that token (`pmdGetWorldPlayerCard`, a POST on the cookie
 * session). The token comes back with the card, because it is also what a
 * friend request to that stranger is sent with
 * (`FriendsService.sendToWorldPeer`).
 */

/** The card as api-time answers it, without `userId`; with their Guild when it says one. */
export type WorldPeerCard = Omit<PlayerCard, 'userId'> & { guild?: GuildMark };

/** A world peer's card, with what the card's actions need. */
export interface WorldPeerProfile {
    ok: true;
    /** `teamName` already held to the presence rule (`presenceName`): filtered and bounded. */
    card: WorldPeerCard;
    stats: PlayerProfileStats;
    relation: WorldPlayerRelation;
    /** The pending request's id when `relation` is `incoming` or `outgoing`; null otherwise. */
    requestId: number | null;
    /** The relay's card token: opaque, live for at most `WORLD_CARD_TOKEN_TTL_S`. */
    token: string;
    /**
     * The register row of the Pokémon they walk as (species and origin, as
     * of their last sync); null when it is not registered, or the api-time
     * that answered predates the field.
     */
    walker: WorldPlayerWalker | null;
}

/**
 * Why there is no card, so the host shows the peer's presence data alone:
 *
 *  - `signed-out`: no account session (a guest, or one api-time refused).
 *  - `no-world`: no world to ask through, or the relay gave no token (the
 *    peer left our room, or the frame went unanswered in time).
 *  - `unavailable`: api-time did not give the card: offline, a timeout, a
 *    5xx, an answer this build cannot read, `player-gone`, or a 404 from an
 *    api-time that does not serve the route yet.
 *  - `rate-limited`: api-time said to wait; `retryAt` is when to ask again.
 */
export type WorldPeerProfileReason = 'signed-out' | 'no-world' | 'unavailable' | 'rate-limited';

export interface WorldPeerProfileMissing {
    ok: false;
    reason: WorldPeerProfileReason;
    /** With `rate-limited`: epoch ms before which `load` does not ask again. */
    retryAt?: number;
}

export type WorldPeerProfileResult = WorldPeerProfile | WorldPeerProfileMissing;

/** Which account session a cached card belongs to. */
interface Owner { version: number; userId: number | null; signedIn: boolean }

@Injectable({ providedIn: 'root' })
export class PlayerProfileService {
    private readonly auth = inject(PmdAuthService);
    /** `POST /pmd/players/world-card`, through its route definition (`pmdRoute`). */
    private readonly http = inject(HttpClient);
    private readonly party = inject(PartySessionService);

    private owner: Owner = this.readOwner();
    /** Each peer's last card, with when its token was ASKED for (the token's age is counted from there). */
    private readonly cards = new Map<string, { askedAt: number; profile: WorldPeerProfile }>();
    private readonly loads = new Map<string, Promise<WorldPeerProfileResult>>();
    /** After a 429: no request before this (epoch ms). */
    private retryAt = 0;

    /**
     * The card of world peer `worldPeerId`. One load per peer at a time; a
     * card is reused for `BALANCE.playerCard.cacheMs`, under the token's
     * lifetime, so the token it carries is still live for its friend action.
     * Only a card is kept, never a reason. Never rejects.
     */
    load(worldPeerId: string): Promise<WorldPeerProfileResult> {
        const owner = this.syncOwner();
        if (!owner.signedIn) return Promise.resolve(missing('signed-out'));
        const now = Date.now();
        this.pruneCards(now);
        const cached = this.cards.get(worldPeerId);
        if (cached) return Promise.resolve(cached.profile);
        const pending = this.loads.get(worldPeerId);
        if (pending) return pending;
        if (now < this.retryAt) return Promise.resolve(missing('rate-limited', this.retryAt));
        if (!this.party.inWorld()) return Promise.resolve(missing('no-world'));
        const load = this.fetch(owner, worldPeerId).finally(() => {
            if (this.loads.get(worldPeerId) === load) this.loads.delete(worldPeerId);
        });
        this.loads.set(worldPeerId, load);
        return load;
    }

    /** Drop one peer's card, so the next `load` asks again (after a friend action changed the relation). */
    forget(worldPeerId: string): void {
        this.cards.delete(worldPeerId);
    }

    private async fetch(owner: Owner, worldPeerId: string): Promise<WorldPeerProfileResult> {
        const askedAt = Date.now();
        const token = await this.party.requestWorldCard(worldPeerId);
        if (!this.current(owner)) return this.ownerMoved();
        if (token === null) return missing('no-world');
        const answer = await pmdRoute(pmdHome.pmdGetWorldPlayerCard, { body: { token } }, {
            http: this.http,
            schema: MarkedWorldPlayerCardResponseSchema,
            timeoutMs: BALANCE.playerCard.requestTimeoutMs,
            session: this.auth,
        });
        if (!this.current(owner)) return this.ownerMoved();
        if (!answer.ok) return this.refused(answer);
        const { card, stats, relation, requestId, walker } = answer.data;
        const profile: WorldPeerProfile = {
            ok: true,
            // The same rule as a peer's presence name: a modified build, or a
            // name saved before the rule, never reaches the card as sent.
            card: { ...card, teamName: presenceName(card.teamName) },
            stats,
            relation,
            requestId: requestId ?? null,
            token,
            walker: walker ?? null,
        };
        this.cards.set(worldPeerId, { askedAt, profile });
        return profile;
    }

    private refused(answer: PmdRequestRefused): WorldPeerProfileMissing {
        if (answer.refusal === 'signed-out') return missing('signed-out');
        if (answer.refusal === 'rate-limited') {
            // No guessed cooldown: without a usable header the next explicit open may ask again.
            this.retryAt = Date.now() + retryAfterDelayMs(answer.retryAfter, 0);
            return missing('rate-limited', this.retryAt);
        }
        // Everything else, a 404 included (`player-gone`, or an api-time
        // older than the route): no card, and the host shows presence alone.
        return missing('unavailable');
    }

    /** The account changed under a load: its answer belongs to nobody here. */
    private ownerMoved(): WorldPeerProfileMissing {
        return missing(this.auth.isSignedIn() ? 'unavailable' : 'signed-out');
    }

    private pruneCards(now: number): void {
        for (const [peer, { askedAt }] of this.cards) {
            if (now - askedAt >= BALANCE.playerCard.cacheMs) this.cards.delete(peer);
        }
    }

    private readOwner(): Owner {
        return { version: this.auth.accountVersion, userId: this.auth.user()?.id ?? null, signedIn: this.auth.isSignedIn() };
    }

    private current(owner: Owner): boolean {
        const now = this.readOwner();
        return owner.version === now.version && owner.userId === now.userId && owner.signedIn === now.signedIn;
    }

    /** A new account session forgets every card, load and cooldown of the last one. */
    private syncOwner(): Owner {
        if (!this.current(this.owner)) {
            this.owner = this.readOwner();
            this.cards.clear();
            this.loads.clear();
            this.retryAt = 0;
        }
        return this.owner;
    }
}

function missing(reason: WorldPeerProfileReason, retryAt?: number): WorldPeerProfileMissing {
    return retryAt === undefined ? { ok: false, reason } : { ok: false, reason, retryAt };
}
