import type { PlayMinigame, PlayMinigameEnd } from '@singularity/pmd-contracts';
import { MINIGAME_VISITS, VisitTally, type MinigameVisits } from '../app/core/services/play-numbers/minigame-visits';

/** A visit as the player numbers would hear of it, less the clock and the account (the service's own spec has those). */
export interface HeardVisit {
    game: PlayMinigame;
    end: PlayMinigameEnd;
    rounds: number;
    players: number;
}

/** Listen to a game's visits (`MINIGAME_VISITS`), added up by the real tally. */
export function hearVisits() {
    const heard: HeardVisit[] = [];
    const visits: MinigameVisits = {
        open: game => {
            const tally = new VisitTally();
            let open = true;
            return {
                roundStarted: players => tally.roundStarted(players),
                roundEnded: (result, players) => tally.roundEnded(result, players),
                roundCalledOff: () => tally.roundCalledOff(),
                close: () => {
                    const over = open ? tally.over() : null;
                    open = false;
                    if (over) heard.push({ game, ...over });
                },
            };
        },
    };
    return { heard, visits, provider: { provide: MINIGAME_VISITS, useValue: visits } };
}
