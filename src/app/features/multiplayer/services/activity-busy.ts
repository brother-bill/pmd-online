import { inject } from '@angular/core';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { RestaurantSessionService } from '../../restaurant/services/restaurant-session.service';
import { PartySessionService } from './party-session.service';
import { TableSessionService } from './table-session.service';

export interface ActivityBusyOptions {
    /**
     * Also count a cutscene (our own `inCutscene` presence). The trade and
     * the party invite both ask for it (doc 54 §1.3, §11.5, #6465): their
     * dialogs are modal, and a cutscene would open on top of them.
     */
    cutscene?: boolean;
}

/** Whether this player is in the middle of something a prompt must not interrupt. */
export type ActivityBusyTest = (options?: ActivityBusyOptions) => boolean;

/**
 * THE "busy" test for anything that asks this player to stop and answer
 * (doc 50 §7a.2, doc 54 §1.3): away in a dungeon (a run, or the world's
 * away pin on our own roster row), in a spar, at a Play Yard table or on a
 * café shift, and with `{ cutscene: true }` watching a cutscene. One
 * function, so the party invite and the trade cannot disagree about whether
 * we are free. Read only.
 *
 * Call it in an injection context (a service's field initialiser); the
 * returned test reads the signals live on every call.
 */
export function injectActivityBusy(): ActivityBusyTest {
    const session = inject(PartySessionService);
    const run = inject(DungeonRunService);
    const table = inject(TableSessionService);
    const kitchen = inject(RestaurantSessionService);
    return ({ cutscene = false } = {}) => {
        const self = session.worldSelfId();
        const awayInWorld = session.worldRoster().some(entry => entry.id === self && entry.away !== undefined);
        return (
            awayInWorld ||
            run.isActive() ||
            run.sparring() !== null ||
            table.isOpen() ||
            kitchen.active ||
            (cutscene && session.localPresence().inCutscene === 1)
        );
    };
}
