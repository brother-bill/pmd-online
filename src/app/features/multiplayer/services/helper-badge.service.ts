import { DestroyRef, Injectable, computed, inject, makeEnvironmentProviders, provideAppInitializer } from '@angular/core';
import type { EnvironmentProviders } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PlayerAliasService } from '../../../core/services/alias/player-alias.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';

/**
 * The Helper badge (#5812): other players see "Staff" (its name on screen
 * since 2026-12-23; the id stays `helper`) on the wearer's player card and
 * beside their name in the Zosma roster.
 *
 * Only the owner grants Helper (owner, 2026-12-08); a player cannot choose
 * it. The grant is a flag on the account that api-time reports on the
 * player's own card (`GET /pmd/players/me`, `MyPlayerCardSchema`'s
 * `helper`), read through `PlayerAliasService`. So the badge is on only
 * while this player is signed in and the latest card for this account said
 * `helper: true`:
 *
 * - The card is asked for when the first restore has answered
 *   (`sessionReady`) and again on every new account session
 *   (`sessionStarted$`), which starts from no answer at all, as does a
 *   session another tab changed (`sessionChangedElsewhere$`).
 * - Signed out, it is off.
 * - Offline or a failed read keeps the last answer for this session, and
 *   never turns the badge on. An api-time that predates the flag sends no
 *   field, which reads as off.
 *
 * Whatever the withdrawn Settings opt-in left in localStorage is ignored.
 *
 * This class stays the one source presence reads: it travels as presence
 * `helper` (0/1, a `WORLD_PRESENCE_KEYS` entry), which `PartySessionService`
 * re-announces whenever `on` changes. Peers show it and never trust it.
 */
@Injectable({ providedIn: 'root' })
export class HelperBadgeService {
    private readonly auth = inject(PmdAuthService);
    private readonly card = inject(PlayerAliasService);
    private readonly destroyRef = inject(DestroyRef);
    private started = false;

    /** Whether this player wears the Helper badge: the server's answer for this account. */
    readonly on = computed(() => this.auth.isSignedIn() && this.card.helper());

    /** Follows the account session, asking for the card each time one is ready or starts. Once. */
    start(): void {
        if (this.started) return;
        this.started = true;
        void this.auth.sessionReady.then(() => this.ask());
        this.auth.sessionStarted$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            // A new session's answer is its own: nothing carries over from the last one.
            this.card.reset();
            this.ask();
        });
        this.auth.sessionChangedElsewhere$
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.card.reset());
    }

    /** Best-effort: the shared read never rejects, and a failed one leaves the last answer. */
    private ask(): void {
        void this.card.load().catch(() => null);
    }
}

/** Starts `HelperBadgeService` at boot, so a Helper account is announced without opening Settings first. */
export function provideHelperBadge(): EnvironmentProviders {
    return makeEnvironmentProviders([provideAppInitializer(() => inject(HelperBadgeService).start())]);
}
