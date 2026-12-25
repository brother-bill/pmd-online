import { firstValueFrom } from 'rxjs';
import type { RestockItem, RestockMoves } from '../../../core/services/save/pit-restock';
import type { DialogService } from '../../../core/services/dialog/dialog.service';
import type { PitRestockSheet } from '../lib/pit-restock';
import type { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { PitRestockDialogComponent } from '../ui/dialog/pit-restock-dialog/pit-restock-dialog.component';
import { PitRestockUsedDialogComponent } from '../ui/dialog/pit-restock-dialog/pit-restock-used-dialog.component';
import { readRestockSheet, restockPitRun, type PitRestockHost } from './pit-restock';

/** What a visit to Kangaskhan needs of the scene. */
export interface PitRestockCounterHost extends PitRestockHost {
    readonly store: PitRestockHost['store'] & Pick<InstanceType<typeof DungeonTurnStore>, 'addMessage'>;
    readonly dialogs: Pick<DialogService, 'open'>;
}

const copies = (items: readonly RestockItem[]): number => items.reduce((sum, { qty }) => sum + qty, 0);

/** One walk up to her, from the step beside her to the last write. */
interface Visit {
    ref?: { close(): void };
    withdrawn: boolean;
}

/**
 * Kangaskhan on a Pit restock floor (doc 104 §6): the scene's half, as
 * `PitTutorCounter` is Electivire's. She lists the player's own storage and the
 * run's bag, the dialog closes with everything they picked to take and to
 * store, and `restockPitRun` moves it.
 * Closing without confirming moves nothing and leaves the restock unused.
 *
 * All of it is this client's alone, with no message: their storage, their
 * bag. The party waits while her dialog is open (`PitPartyWait`), and
 * `withdraw` closes it when the party goes, or its player is away: nothing
 * moves.
 */
export class PitRestockCounter {
    private visit: Visit | null = null;

    constructor(private readonly host: PitRestockCounterHost) {}

    async open(): Promise<void> {
        await this.during(visit => this.serve(visit));
    }

    /** This stretch's restock is used: she says so. */
    async sayUsed(): Promise<void> {
        await this.during(async visit => {
            const ref = this.host.dialogs.open<PitRestockUsedDialogComponent, never, void>(PitRestockUsedDialogComponent);
            visit.ref = ref;
            await firstValueFrom(ref.closed, { defaultValue: undefined });
        });
    }

    /** The party is leaving, or the floor is being torn down. */
    withdraw(): void {
        const visit = this.visit;
        if (!visit) return;
        this.visit = null;
        visit.withdrawn = true;
        visit.ref?.close();
    }

    private async during(body: (visit: Visit) => Promise<void>): Promise<void> {
        this.withdraw();
        const visit: Visit = { withdrawn: false };
        this.visit = visit;
        try {
            await body(visit);
        } finally {
            if (this.visit === visit) this.visit = null;
        }
    }

    private async serve(visit: Visit): Promise<void> {
        const { store, dialogs } = this.host;
        let sheet: PitRestockSheet;
        try {
            sheet = await readRestockSheet(this.host);
        } catch (error) {
            this.host.report(error);
            if (!visit.withdrawn) store.addMessage('dungeon.log.floor.restock-failed');
            return;
        }
        if (visit.withdrawn) return;

        const ref = dialogs.open<PitRestockDialogComponent, PitRestockSheet, RestockMoves>(PitRestockDialogComponent, { data: sheet });
        visit.ref = ref;
        const picks = await firstValueFrom(ref.closed, { defaultValue: undefined });
        if (visit.withdrawn || !picks || picks.take.length + picks.store.length === 0) return;

        const moved = await restockPitRun(this.host, picks);
        if (moved) {
            const [taken, stored] = [copies(moved.take), copies(moved.store)];
            if (stored > 0) store.addMessage('dungeon.log.floor.restock-stored', { count: stored });
            if (taken > 0) store.addMessage('dungeon.log.floor.restocked', { count: taken });
        }
        // The party gone meanwhile, there is nobody to ask again
        else if (!visit.withdrawn) store.addMessage('dungeon.log.floor.restock-failed');
    }
}
