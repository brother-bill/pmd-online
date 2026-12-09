import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { MyPlayerCardSchema, pmdHome } from '@singularity/pmd-contracts';
import type { MyPlayerCard } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PmdReadService } from '../pmd-read/pmd-read.service';
import { pmdRouteSend } from '../../../shared/lib/http/pmd-route';
import { cardBadges, playerBadgesOf, type PlayerBadgeView } from '../../../shared/lib/player-badges/player-badges';

/** What a surface needs to draw a player: a byline and a face. */
export interface PlayerAlias {
    name: string;
    /** Species for the portrait — resolve it with `getPMDSpriteInfo`. */
    avatar: string;
}

/** One `GET /pmd/players/me` in flight, for one account. */
interface CardRead {
    account: string;
    promise: Promise<PlayerAlias | null>;
}

/**
 * The signed-in player's OWN pseudonym (owner, 2026-09-22).
 *
 * Everybody else's arrives attached to whatever names them — a wiki comment
 * carries `authorName`/`authorAvatar`, a home directory entry carries a
 * `PlayerCard`. Your own is the one case with nothing to ride along on, which
 * is the entire reason this service exists: the account line has to be able
 * to say "you are Brave Charizard #4821" so a player recognises their own
 * byline in a thread.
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

    private async fetch(): Promise<PlayerAlias | null> {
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
        if (data) this._card.set(data);
        return this.alias();
    }

    private accountKey(): string {
        return `${this.auth.accountVersion}:${this.auth.user()?.id ?? ''}`;
    }
}
