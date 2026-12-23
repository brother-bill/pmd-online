import { firstValueFrom } from 'rxjs';
import type { DialogService } from '../../../core/services/dialog/dialog.service';
import { buyTutorMove, pitTutorSheet, type PitTutorChoice, type PitTutorSheet, type TutorMember } from '../lib/progression/pit-tutor';
import type { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import type { TurnEngine } from '../lib/turn-system/turn-engine';
import type { DungeonRunService } from '../services/dungeon-run.service';
import { PitTutorDialogComponent } from '../ui/dialog/pit-tutor-dialog/pit-tutor-dialog.component';

/** What a visit to the counter needs of the scene. */
export interface PitTutorHost {
    readonly store: Pick<DungeonTurnStore, 'carriedMoney' | 'spendCarriedMoney' | 'rereadWallet' | 'addMessage'>;
    readonly run: Pick<DungeonRunService, 'tutorMovesLeft' | 'noteTutorMove'>;
    readonly dialogs: Pick<DialogService, 'open'>;
    engine(): Pick<TurnEngine, 'teachPartyMove'> | undefined;
    /** The player's own team standing on the floor, leader first. */
    members(): readonly TutorMember[];
    /** Something was bought: park the run, and tell the party the new moves. */
    bought(): void;
}

/** One walk up to the keeper, from the step beside him to his answer. */
interface Visit {
    ref?: { close(): void };
    withdrawn: boolean;
}

/**
 * Electivire's counter on a Pit rest floor (doc 97 §3): the scene's half, as
 * `openBazaarStall` is the bazaar's. The rules are `pit-tutor.ts`'s and the
 * words are the dialog's.
 *
 * Resolved on the buyer's client alone, with no message: their Poké, their
 * copy. A teammate learns of the new move from presence.
 *
 * The party waits for an open counter (doc 97 §5.1, `PitPartyWait`), but can
 * still have left with one open: the floor host's word was given first, or
 * the host is a build from before the wait. Then the floor takes it away: `withdraw` closes the dialog, and whatever was still
 * on its way (the wallet, the stock, an order already confirmed) is dropped
 * for free. Nothing is charged after it.
 */
export class PitTutorCounter {
    private visit: Visit | null = null;

    constructor(private readonly host: PitTutorHost) {}

    /** The move bought, null for a counter left without one, undefined when the floor took it away. */
    async open(): Promise<string | null | undefined> {
        this.withdraw();
        const visit: Visit = { withdrawn: false };
        this.visit = visit;
        try {
            return await this.serve(visit);
        } finally {
            if (this.visit === visit) this.visit = null;
        }
    }

    /** The party is leaving, or the floor is being torn down. */
    withdraw(): void {
        const visit = this.visit;
        if (!visit) return;
        this.visit = null;
        visit.withdrawn = true;
        visit.ref?.close();
    }

    private async serve(visit: Visit): Promise<string | null | undefined> {
        const { store, run, dialogs } = this.host;
        // The wallet as the save holds it now, as Kecleon's sheet reads it.
        await store.rereadWallet();
        if (visit.withdrawn) return undefined;
        const members = this.host.members();
        const sheet = await pitTutorSheet(members, store.carriedMoney(), run.tutorMovesLeft());
        if (visit.withdrawn) return undefined;

        const ref = dialogs.open<PitTutorDialogComponent, PitTutorSheet, PitTutorChoice | null>(
            PitTutorDialogComponent,
            { data: sheet, role: 'alertdialog' },
        );
        visit.ref = ref;
        const choice = await firstValueFrom(ref.closed);
        if (visit.withdrawn) return undefined;
        const member = choice && members.find(body => body.id === choice.memberId);
        const engine = this.host.engine();
        if (!choice || !member || !engine) return null;

        const answer = await buyTutorMove(
            { member, move: choice.move, forget: choice.forget, price: sheet.price },
            store,
            engine,
            { movesLeft: () => run.tutorMovesLeft(), open: () => !visit.withdrawn, note: () => run.noteTutorMove() },
        );
        if (answer.ok) {
            this.host.bought();
            return choice.move;
        }
        if (answer.reason === 'counter-closed') return undefined;
        // The body or the purse changed while the counter was open.
        store.addMessage('dungeon.log.floor.tutor-refused');
        return null;
    }
}
