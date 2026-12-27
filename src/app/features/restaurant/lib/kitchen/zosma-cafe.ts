import {
    CAFE_LIMITS,
    CafeNameSchema,
    CafeThemeIdSchema,
    WorldCafeClientFrameSchema,
    type CafeOrder,
    type CafeSettings,
    type WorldCafeClientFrame,
    type WorldCafeServerFrame,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getDish } from '../../../../shared/config/cafe/recipes.config';
import { checkCafeName } from './cafe-sign';

/**
 * The Zosma café as one client sees it (#4189, doc 75 §2): pure reads over
 * the relay's `t: 'cafe'` state, and the café requests this client may build.
 *
 * The relay holds the café and every server frame carries the whole of it
 * (`WorldCafeServerFrameSchema`), so there is nothing to merge: the latest
 * frame IS the café, and "what changed" is a comparison of two frames
 * (`cafeServedEvents`). Who may send which op is the relay's rule; the
 * `can*` reads here are the client's own gate in front of it, so a button
 * the relay would refuse is never offered and a refused frame is never sent.
 *
 * `self` is this connection's WORLD peer id (`welcome.self`), never the
 * party's.
 */

export type CafeState = WorldCafeServerFrame;

/** Where this player stands in the café's crew. A waitlist place and an offer are read beside it. */
export type CafeCrewRole = 'visitor' | 'cook' | 'headChef';

/** An order of `st` other than `served`: what `CAFE_LIMITS.ordersMax` and `ordersPerVisitor` count. */
export function isOpenOrder(order: CafeOrder): boolean {
    return order.st !== 'served';
}

export function cafeCrewRole(cafe: CafeState, self: string): CafeCrewRole {
    if (cafe.chef?.peer === self) return 'headChef';
    return cafe.crew.includes(self) ? 'cook' : 'visitor';
}

/** This player's place on the waitlist, from 1, or `null` when not on it. */
export function cafeWaitPlace(cafe: CafeState, self: string): number | null {
    const index = cafe.waitlist.indexOf(self);
    return index < 0 ? null : index + 1;
}

/** When the café's offer to this player runs out (relay clock), or `null` when nothing is offered to them. */
export function cafeOfferUntil(cafe: CafeState, self: string): number | null {
    return cafe.status === 'offering' && cafe.offer?.peer === self ? cafe.offer.until : null;
}

/**
 * The menu a visitor can order from: the head chef's dishes this build has a
 * recipe for, in their order. A menu longer than a service's
 * (`BALANCE.restaurantLobby.menuMax`; the contract allows
 * `CAFE_LIMITS.menuMax`, doc 75 §5.1) is no menu this client can cook, so it
 * reads as empty.
 */
export function cafeMenu(cafe: CafeState): readonly string[] {
    if (cafe.settings.menu.length > BALANCE.restaurantLobby.menuMax) return [];
    return cafe.settings.menu.filter(dish => getDish(dish) !== undefined);
}

/** This player's order: the open one, else the latest served one still listed, else `null`. */
export function cafeMyOrder(cafe: CafeState, self: string): CafeOrder | null {
    const mine = cafe.orders.filter(order => order.from === self);
    // Not `.at(-1)`: the app project's lib predates ES2022.
    return mine.find(isOpenOrder) ?? mine[mine.length - 1] ?? null;
}

/**
 * Volunteer to run the café: a claim while it is vacant or claiming, a place
 * on the waitlist otherwise. Not for the head chef, nor anyone already
 * waiting or being offered it, nor onto a full waitlist.
 */
export function cafeCanVolunteer(cafe: CafeState, self: string): boolean {
    return (
        cafe.chef?.peer !== self &&
        cafe.offer?.peer !== self &&
        !cafe.waitlist.includes(self) &&
        cafe.waitlist.length < CAFE_LIMITS.waitlistMax
    );
}

/** Taking a volunteer's place back: only while on the waitlist. */
export function cafeCanWithdraw(cafe: CafeState, self: string): boolean {
    return cafe.waitlist.includes(self);
}

/**
 * Order `dish` (doc 75 §2.5): the café open with its head chef present (held,
 * not reconnecting), from a visitor, a dish on the menu this build can cook,
 * no open order of one's own, and room in the order book.
 */
export function cafeCanOrder(cafe: CafeState, self: string, dish: string): boolean {
    return (
        cafe.status === 'held' &&
        cafe.chef !== null &&
        cafe.settings.open === 1 &&
        cafeCrewRole(cafe, self) === 'visitor' &&
        cafeMenu(cafe).includes(dish) &&
        cafe.orders.filter(order => order.from === self && isOpenOrder(order)).length < CAFE_LIMITS.ordersPerVisitor &&
        cafe.orders.filter(isOpenOrder).length < CAFE_LIMITS.ordersMax
    );
}

/** Cancel one's own order, while it is only placed (§2.5: by the visitor, before cooking). */
export function cafeCanCancel(cafe: CafeState, self: string, orderId: string): boolean {
    return cafe.orders.some(order => order.id === orderId && order.from === self && order.st === 'placed');
}

/** The next states a crew member may move an order to (§2.5). The relay is the judge of anything finer. */
const ORDER_NEXT: Readonly<Record<CafeOrder['st'], readonly CafeOrder['st'][]>> = {
    placed: ['cooking'],
    cooking: ['ready', 'served'],
    ready: ['served'],
    served: [],
};

/** Move an open order on: crew only (head chef or cook), forward only. */
export function cafeCanMarkOrder(
    cafe: CafeState,
    self: string,
    orderId: string,
    st: 'cooking' | 'ready' | 'served',
): boolean {
    if (cafeCrewRole(cafe, self) === 'visitor') return false;
    const order = cafe.orders.find(o => o.id === orderId);
    return order !== undefined && ORDER_NEXT[order.st].includes(st);
}

/** Ask for a cook's seat: a visitor, while the café has a head chef and a free seat. */
export function cafeCanRequestCrew(cafe: CafeState, self: string): boolean {
    return cafe.chef !== null && cafeCrewRole(cafe, self) === 'visitor' && cafe.crew.length < CAFE_LIMITS.crewMax;
}

/**
 * Whether `settings` is what this head chef may set (doc 75 §2.4): a name a
 * sign would hang as typed (`checkCafeName`, non-empty: the contract has no
 * empty name) and `CafeNameSchema` carries (both count code points, so
 * they agree today; the schema check keeps a frame the relay would strike
 * from ever being offered), a service's menu (`BALANCE.restaurantLobby`'s 3–5 distinct
 * dishes this build can cook) and a theme id. Owned-theme checks are the
 * UI's; the relay checks the id only.
 */
export function cafeSettingsProblem(settings: CafeSettings): 'name' | 'menu' | 'theme' | null {
    const name = checkCafeName(settings.name);
    if (!name.ok || name.name === '' || name.name !== settings.name) return 'name';
    if (!CafeNameSchema.safeParse(settings.name).success) return 'name';
    const { menuMin, menuMax } = BALANCE.restaurantLobby;
    const menu = settings.menu;
    if (
        menu.length < menuMin ||
        menu.length > menuMax ||
        new Set(menu).size !== menu.length ||
        menu.some(dish => getDish(dish) === undefined)
    ) {
        return 'menu';
    }
    return CafeThemeIdSchema.safeParse(settings.theme).success ? null : 'theme';
}

/**
 * A café request as the contract parses it, or `null`. Every request the
 * client sends is built here, so `world-contract.spec.ts` can hold each one
 * to the schema the relay reads.
 */
export function cafeFrame(frame: WorldCafeClientFrame): WorldCafeClientFrame | null {
    const parsed = WorldCafeClientFrameSchema.safeParse(frame);
    return parsed.success ? parsed.data : null;
}

/** One order turning `served` between two café states (§2.6: the visitor's meal, the crew's wage). */
export interface CafeServedEvent {
    order: CafeOrder;
    /** It was this player's own order: their meal. */
    mine: boolean;
    /** This player was on the crew in the state that served it: a wage, when it is not `mine`. */
    crew: boolean;
}

/**
 * Our open order in `prev` that `next` no longer lists, or `null`: canceled,
 * by us or by the café (§2.5). A served order is listed as served first.
 */
export function cafeCanceledOrder(prev: CafeState, next: CafeState, self: string): string | null {
    const mine = prev.orders.find(order => order.from === self && isOpenOrder(order));
    return mine !== undefined && !next.orders.some(order => order.id === mine.id) ? mine.id : null;
}

/** Something that happened in the café that a crew member has to hear of to act on it. */
export type CafeCrewNews =
    /** A visitor ordered: `order` is on the book. */
    | { kind: 'order'; order: CafeOrder }
    /** `peer` asked the head chef for a cook's seat. */
    | { kind: 'request'; peer: string }
    /** We are on the crew now: the head chef took us on. */
    | { kind: 'takenOn' };

/**
 * What changed from `prev` to `next` for a crew member who is not looking at
 * the counter: each new order (every crew member), each new request (only
 * the head chef's copy carries them), and our own seat on the crew. Nothing
 * with no `prev`: a snapshot shows history, not news.
 */
export function cafeCrewNews(prev: CafeState | null, next: CafeState, self: string): CafeCrewNews[] {
    if (prev === null) return [];
    const role = cafeCrewRole(next, self);
    if (role === 'visitor') return [];
    const news: CafeCrewNews[] = [];
    if (role === 'cook' && cafeCrewRole(prev, self) === 'visitor') news.push({ kind: 'takenOn' });
    const knownOrders = new Set(prev.orders.map(order => order.id));
    for (const order of next.orders) {
        if (order.st === 'placed' && !knownOrders.has(order.id)) news.push({ kind: 'order', order });
    }
    const knownRequests = new Set(prev.requests ?? []);
    for (const peer of next.requests ?? []) if (!knownRequests.has(peer)) news.push({ kind: 'request', peer });
    return news;
}

/**
 * The orders that turned `served` from `prev` to `next`: each listed in
 * `prev` as open and in `next` as served. Fired once per transition, since a
 * served order never reads as open again. With no `prev` (a fresh entry into
 * the room) nothing fires: a snapshot shows history, not news. An order
 * served and dropped between two frames this client saw is not seen; the
 * relay keeps a served order listed for that reason.
 */
export function cafeServedEvents(prev: CafeState | null, next: CafeState, self: string): CafeServedEvent[] {
    if (prev === null) return [];
    const wasOpen = new Set(prev.orders.filter(isOpenOrder).map(order => order.id));
    const crew = next.crew.includes(self);
    return next.orders
        .filter(order => order.st === 'served' && wasOpen.has(order.id))
        .map(order => ({ order, mine: order.from === self, crew }));
}
