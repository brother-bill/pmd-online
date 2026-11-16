import { CAFE_ORDER_STATES, type CafeOrderState } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { electHost } from '../../../multiplayer/lib/host-election';
import type { GuestStage, KitchenState } from './kitchen-machine';
import { cookMenu } from './kitchen-machine';
import type { KitchenHostInput } from './kitchen-protocol';
import type { CafeState } from './zosma-cafe';

/**
 * The Zosma café's kitchen (#4189, doc 75 §3.5): how the relay's order book
 * and a running shift meet. Pure, so the sync spec drives it over the lossy
 * room exactly as `ZosmaCafeKitchenService` does in the app.
 *
 * Two directions, two authors:
 *
 * - **Into the sim, the kitchen host.** A visitor's order becomes a `guest`
 *   host input, so it is in the frames, the same on every client and under
 *   the hash. An order the relay no longer lists becomes `guestGone`. Both
 *   are derived from the state the host holds, so a host who took over
 *   mid-service injects nothing twice: the guests already in are in
 *   `state.guests`.
 * - **Back to the relay, one crew member.** Where each guest is in the sim
 *   (`GuestStage`) is the order's state on the relay: `in` is `cooking`,
 *   `plated` is `ready`, `ate` is `served`. The marker is chosen from the
 *   replicated state too (`cafeMarker`), never by the head chef, so a
 *   head-chef handover moves neither the sim nor the marks.
 *
 * Neither reads the head chef. The sim's host stays `electHost()`'s (doc 75
 * §3.3, H1), and the head chef is not an input to it.
 */

/** A guest's stage, as the relay's order state. */
const STAGE_STATE: Readonly<Record<Exclude<GuestStage, 'gone'>, Exclude<CafeOrderState, 'placed'>>> = {
    in: 'cooking',
    plated: 'ready',
    ate: 'served',
};

/** One order move for the relay (`orderState`). */
export interface CafeMark {
    order: string;
    st: Exclude<CafeOrderState, 'placed'>;
}

/** Can this shift take guests at all? A one-day service only, never a run (doc 75 §3.5, §3.6). */
export function takesGuests(state: KitchenState): boolean {
    return state.run === undefined;
}

/**
 * The host inputs that bring the sim in line with the relay's book (doc 75
 * §3.5), oldest order first:
 *
 * - `guest` for each open order the sim has not seen this service, during
 *   `service` only (not `lastOrders`), for a dish today's crates can cook.
 *   An order still `cooking` on the relay that the sim does not know (a
 *   service ended with it unfed, and the relay cannot put it back to
 *   `placed`) is injected again in the next service, keeping its place.
 *   The reducer refuses a guest at a full door; the next plan offers it
 *   again.
 * - `guestGone` for each guest not yet fed whose order the relay dropped.
 *
 * `speciesOf` names the visitor's leader (their world presence).
 */
export function cafeGuestInputs(
    cafe: CafeState,
    state: KitchenState,
    speciesOf: (worldPeer: string) => string | null,
): KitchenHostInput[] {
    if (!takesGuests(state)) return [];
    const inputs: KitchenHostInput[] = [];
    const known = new Set((state.guests ?? []).map(guest => guest.o));
    if (state.phase === 'service') {
        const menu = cookMenu(state);
        for (const order of cafe.orders) {
            if (known.has(order.id) || (order.st !== 'placed' && order.st !== 'cooking')) continue;
            if (!menu.includes(order.dish)) continue;
            const sp = speciesOf(order.from) ?? BALANCE.worldCafeKitchen.guestSpecies;
            inputs.push({ kind: 'guest', o: order.id, dish: order.dish, sp });
        }
    }
    if (state.phase === 'service' || state.phase === 'lastOrders') {
        const listed = new Set(cafe.orders.map(order => order.id));
        for (const guest of state.guests ?? []) {
            if (guest.st === 'in' && !listed.has(guest.o)) inputs.push({ kind: 'guestGone', o: guest.o });
        }
    }
    return inputs;
}

/**
 * The relay move each guest's order is owed next (doc 75 §3.5): one step
 * forward from where the relay has it, while the sim has it further on.
 * One step at a time, so a visitor always sees cooking, then ready, then
 * served, even when a host change or a lost frame let the sim run two
 * stages ahead, and so every move is one `cafeCanMarkOrder` allows. The
 * relay only moves an order forward, so a repeat or a stale move costs a
 * dropped frame and nothing else. An order the relay no longer lists, and
 * a guest who went, are owed nothing.
 */
export function cafeGuestMarks(cafe: CafeState, state: KitchenState): CafeMark[] {
    const marks: CafeMark[] = [];
    for (const guest of state.guests ?? []) {
        if (guest.st === 'gone') continue;
        const order = cafe.orders.find(o => o.id === guest.o);
        if (!order) continue;
        const at = CAFE_ORDER_STATES.indexOf(order.st);
        if (CAFE_ORDER_STATES.indexOf(STAGE_STATE[guest.st]) <= at) continue;
        marks.push({ order: order.id, st: CAFE_ORDER_STATES[at + 1] as CafeMark['st'] });
    }
    return marks;
}

/**
 * Who sends the marks (doc 75 §3.5): of the shift's chefs still here whose
 * world id (party presence `wid`) is on the café's crew, the one
 * `electHost()` picks. Every client reads the same chefs and the same crew,
 * so they agree without a message; the relay takes `orderState` from crew
 * only, and an outgoing head chef who became a visitor (§2.3) is not
 * picked, so the marks move to a cook while the sim stays where it is.
 * `null` when no chef here is crew.
 */
export function cafeMarker(
    chefs: readonly string[],
    present: (peer: string) => boolean,
    widOf: (peer: string) => string | null,
    crew: readonly string[],
): string | null {
    const pool = chefs.filter(peer => {
        const wid = widOf(peer);
        return present(peer) && wid !== null && crew.includes(wid);
    });
    return pool.length > 0 ? electHost(pool) : null;
}

/**
 * The marker's outbox (doc 75 §3.5). The relay's café budget is 2 frames a
 * second, and a frame past it is a strike, so marks leave one at a time at
 * most every `markMinIntervalMs`, and a mark the relay has not shown back
 * within `markRetryMs` goes again. Everything owed is recomputed each time
 * (`cafeGuestMarks`), so the book only paces: it never holds a mark the
 * state no longer owes.
 */
export class CafeMarkBook {
    private lastSentAt = Number.NEGATIVE_INFINITY;
    private readonly sentAt = new Map<string, number>();

    /** The one mark to send now, or `null`. Call `sent` when it left. */
    next(owed: readonly CafeMark[], now: number): CafeMark | null {
        const { markMinIntervalMs, markRetryMs } = BALANCE.worldCafeKitchen;
        const keys = new Set(owed.map(keyOf));
        for (const key of [...this.sentAt.keys()]) if (!keys.has(key)) this.sentAt.delete(key);
        if (now - this.lastSentAt < markMinIntervalMs) return null;
        return owed.find(mark => now - (this.sentAt.get(keyOf(mark)) ?? Number.NEGATIVE_INFINITY) >= markRetryMs) ?? null;
    }

    sent(mark: CafeMark, now: number): void {
        this.lastSentAt = now;
        this.sentAt.set(keyOf(mark), now);
    }
}

function keyOf(mark: CafeMark): string {
    return `${mark.order}:${mark.st}`;
}

/** What this client does about the crew's P2P room (doc 75 §3.2) this check. */
export type CrewRoomStep =
    /** Nothing. */
    | { kind: 'stay' }
    /** The player left the crew's room themselves: stop following it. */
    | { kind: 'forget' }
    /** The crew cooks in another room now (a new head chef's code): follow it. */
    | { kind: 'join'; code: string }
    /** No longer on the crew: leave its room. */
    | { kind: 'leave' };

export interface CrewRoomFacts {
    /** The crew room this client joined (and is following), or `null`. */
    joined: string | null;
    /** The party room this client is in, or `null`. */
    party: string | null;
    /** The crew's code as the relay sends it now (crew members only), or `null`. */
    code: string | null;
    /** This player is on the café's crew (head chef or cook). */
    crew: boolean;
    /** A service is cooking here (started and not yet ended). */
    cooking: boolean;
}

/**
 * Following the crew's room (doc 75 §3.2, §3.4). Joining it at all is the
 * player's press, after "You'll leave your party". After that, nothing moves
 * mid-service, so a head-chef handover (the relay mints a fresh code for
 * each head chef's tenure) or a cook dropping off the crew never pulls a
 * chef out of a running shift: between services the client follows the new
 * code, or leaves once it is no longer crew. A player who left the room on
 * their own is no longer followed.
 */
export function crewRoomStep(facts: CrewRoomFacts): CrewRoomStep {
    if (facts.joined === null) return { kind: 'stay' };
    if (facts.party !== facts.joined) return { kind: 'forget' };
    if (facts.cooking) return { kind: 'stay' };
    if (!facts.crew) return { kind: 'leave' };
    if (facts.code !== null && facts.code !== facts.joined) return { kind: 'join', code: facts.code };
    return { kind: 'stay' };
}
