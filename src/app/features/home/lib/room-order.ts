import { PACK_HOME_MOST } from '../view-3d/rooms/pack-home';

/** A whole room of the shop bought in one press: how many of each kind. Free of three.js and of Angular. */

/** One kind of what is bought, and what one of it costs. */
export interface OrderLine {
    readonly ware: string;
    readonly count: number;
    readonly price: number;
}

/** The most of one kind in one purchase, as the server's check has it. */
export const ORDER_MOST = 99;

type Owned = Readonly<Record<string, number>>;

/** How many of a kind the player still needs to furnish such a room. */
export function missingOf(stands: number, owned: number): number {
    return Math.max(0, stands - owned);
}

/** How many are taken when a kind is put on the list: what is missing, or for one there is enough of, as many again. */
export function putOn(stands: number, owned: number): number {
    return missingOf(stands, owned) || stands;
}

export function costOf(order: readonly Pick<OrderLine, 'count' | 'price'>[]): number {
    return order.reduce((all, { count, price }) => all + count * price, 0);
}

/** The kinds a home has no space for once the ones before them are in it; more of a kind it has always fits. */
export function withoutSpace(wares: readonly string[], owned: Owned): ReadonlySet<string> {
    const free = Math.max(0, PACK_HOME_MOST.wares - Object.keys(owned).length);
    return new Set(wares.filter(ware => !owned[ware]).slice(free));
}
