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
 */
@Injectable({ providedIn: 'root' })
export class PlayerAliasService {
    private readonly auth = inject(PmdAuthService);
    private readonly reads = inject(PmdReadService);
    /** `GET /pmd/players/me`, through its route definition (`pmdRouteSend`). */
    private readonly http = inject(HttpClient);

    private readonly _card = signal<MyPlayerCard | null>(null);
    private inFlight: Promise<PlayerAlias | null> | null = null;

    /** The player's pseudonym, once fetched. Null until then. */
    readonly alias = computed<PlayerAlias | null>(() => {
        const card = this._card();
        return card ? { name: card.alias, avatar: card.aliasAvatar } : null;
    });

    /**
     * The badges on my own card (#6137): the card's `badges`, with my Helper
     * flag (`MyPlayerCard.helper`) merged in, so Helper shows once. None
     * until the card is fetched, and none from an api-time without badges.
     */
    readonly badges = computed<readonly PlayerBadgeView[]>(() => {
        const card = this._card();
        return card ? playerBadgesOf(cardBadges(card), card.helper === true) : [];
    });

    /**
     * Fetch it once per session. Best-effort in the same sense as every other
     * read in this app: an unreachable server leaves the account line saying
     * nothing rather than showing an error over a cosmetic field.
     */
    load(): Promise<PlayerAlias | null> {
        if (!this.auth.isSignedIn()) return Promise.resolve(null);
        this.inFlight ??= this.fetch().finally(() => {
            this.inFlight = null;
        });
        return this.inFlight;
    }

    /** `load()`, unless this session's card is already here. */
    loadOnce(): Promise<PlayerAlias | null> {
        return this._card() ? Promise.resolve(this.alias()) : this.load();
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
        if (data) this._card.set(data);
        return this.alias();
    }
}
