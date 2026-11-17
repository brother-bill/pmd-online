import type { Provider } from '@angular/core';

import { ARRIVAL_MOVES } from '../../../core/services/transfer/arrival-moves.token';
import { arrivalMoves } from '../lib/arrival-moves/arrival-moves';

/** Arrivals get the moveset the dungeon's move rules allow. Provided once, in `app.config.ts`. */
export function provideArrivalMoves(): Provider {
    return { provide: ARRIVAL_MOVES, useValue: arrivalMoves };
}
