import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, effect, inject, untracked } from '@angular/core';
import type { Provider } from '@angular/core';
import type { PlayMinigame } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PlaytimeService } from '../playtime/playtime.service';
import { MINIGAME_VISITS, UNHEARD_VISIT, VisitTally, type MinigameVisit, type MinigameVisits } from './minigame-visits';
import { PlayDataSharingService } from './play-data-sharing.service';
import { PlayNumbersService } from './play-numbers.service';

/**
 * The minigame visits under way, in memory only. One becomes a single
 * message as it closes (`PlayNumbersService.visited`), however many rounds
 * it had.
 *
 * - A page that goes away closes them, so a tab shut in the middle of a
 *   round is a visit that was `left`. A page that dies without saying so
 *   loses the visit.
 * - "Share play data" turned off forgets them, and none opens while it is.
 */
@Injectable({ providedIn: 'root' })
export class MinigameVisitsService implements MinigameVisits {
    private readonly numbers = inject(PlayNumbersService);
    private readonly playtime = inject(PlaytimeService);
    private readonly auth = inject(PmdAuthService);
    private readonly underWay = new Set<MinigameVisit>();

    constructor() {
        const sharing = inject(PlayDataSharingService).sharing;
        effect(() => {
            if (!sharing()) this.underWay.clear();
        });
        const view = inject(DOCUMENT).defaultView;
        const onPageHide = () => {
            for (const visit of [...this.underWay]) visit.close();
        };
        view?.addEventListener('pagehide', onPageHide);
        inject(DestroyRef).onDestroy(() => view?.removeEventListener('pagehide', onPageHide));
    }

    open(game: PlayMinigame): MinigameVisit {
        return untracked(() => (this.numbers.noting() ? this.begin(game) : UNHEARD_VISIT));
    }

    private begin(game: PlayMinigame): MinigameVisit {
        const account = this.auth.accountId();
        const playedBefore = this.playtime.sessionSeconds();
        const openedAt = performance.now();
        const tally = new VisitTally();
        const visit: MinigameVisit = {
            roundStarted: players => tally.roundStarted(players),
            roundEnded: (result, players) => tally.roundEnded(result, players),
            roundCalledOff: () => tally.roundCalledOff(),
            close: () => {
                if (!this.underWay.delete(visit)) return;
                const over = tally.over();
                if (!over) return;
                // The first input here is credited with the time since the last one before it: no more than has passed.
                const played = untracked(this.playtime.sessionSeconds) - playedBefore;
                const sec = Math.max(0, Math.min(played, Math.round((performance.now() - openedAt) / 1000)));
                this.numbers.visited({ game, ...over, sec, account });
            },
        };
        this.underWay.add(visit);
        return visit;
    }
}

/** Every minigame says its visits here (`MINIGAME_VISITS`). Provided once, in `app.config.ts`. */
export function provideMinigameVisits(): Provider {
    return { provide: MINIGAME_VISITS, useExisting: MinigameVisitsService };
}
