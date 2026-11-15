import type { KitchenState } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenHostInput } from '../../../shared/lib/kitchen/kitchen-protocol';
import type { CafeState } from '../../../shared/lib/kitchen/zosma-cafe';
import type { CafeMark } from '../../../shared/lib/kitchen/zosma-cafe-kitchen';
import {
    CafeMarkBook,
    cafeGuestInputs,
    cafeGuestMarks,
    cafeMarker,
    takesGuests,
} from '../../../shared/lib/kitchen/zosma-cafe-kitchen';

/** The slice of a running shift the driver reads and writes: `KitchenSession` is one. */
export interface CafeKitchenSeat {
    readonly isHost: boolean;
    readonly selfId: string;
    current(): KitchenState | null;
    host(input: KitchenHostInput): boolean;
}

export interface CafeKitchenDriverOptions {
    /** The café as the relay last sent it, or `null` (not in its room, or no café). */
    cafe: () => CafeState | null;
    /** A shift chef's world id (their party presence `wid`; ours is `worldSelfId`). */
    widOf: (partyPeer: string) => string | null;
    /** Is this shift chef still in the room? Always true for ourselves. */
    present: (partyPeer: string) => boolean;
    /** A visitor's leader species, from their world presence. */
    speciesOf: (worldPeer: string) => string | null;
    /** Send one order move to the relay; false when it did not leave. */
    mark: (mark: CafeMark) => boolean;
    /** Milliseconds, for the mark book's pace. */
    clock: () => number;
}

/**
 * One client's part in the Zosma café's kitchen (doc 75 §3.5), the same in
 * the app (`ZosmaCafeKitchenService`) and in the sync spec's rig.
 *
 * `step` reads the café and the shift as they are and does what is owed:
 * the kitchen HOST offers the guests the sim lacks and the departures it has
 * not heard (`cafeGuestInputs`; the session drops one its next frame already
 * carries), and the MARKER (`cafeMarker`, one crew member every client
 * agrees on) sends the relay one order move at the book's pace. Nothing is
 * remembered between steps but the pace, so a new host or a new marker
 * picks up from the replicated state, and a head-chef handover, which
 * changes neither, changes nothing here.
 */
export class CafeKitchenDriver {
    private readonly book = new CafeMarkBook();

    constructor(private readonly options: CafeKitchenDriverOptions) {}

    step(seat: CafeKitchenSeat): void {
        const cafe = this.options.cafe();
        const state = seat.current();
        if (!cafe || !state || !takesGuests(state)) return;
        if (seat.isHost) {
            for (const input of cafeGuestInputs(cafe, state, this.options.speciesOf)) seat.host(input);
        }
        const self = seat.selfId;
        const present = (peer: string) => peer === self || this.options.present(peer);
        const marker = cafeMarker(
            state.chefs.map(chef => chef.peer),
            present,
            this.options.widOf,
            cafe.crew,
        );
        if (marker !== self) return;
        const now = this.options.clock();
        const mark = this.book.next(cafeGuestMarks(cafe, state), now);
        if (mark && this.options.mark(mark)) this.book.sent(mark, now);
    }
}
