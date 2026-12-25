import { packsOn } from '../../config/pack-assets';
import { stackCapFor } from './item-stacking';
import { isTradeable } from './item-trade';

/**
 * A piece of the packs' home on the trade table (doc 54 §12). Pieces, walls
 * and floors are no items: they are the wares a home owns (`PackHome.owned`).
 * A trade row names one as `pack:<ware>`, which no item id can be, so the
 * terms, their hash and the resends are the same for both, and a game from
 * before them refuses such a row rather than taking it for something else.
 */
const PREFIX = 'pack:';
/** A piece of a room's file or of the nature models, or the wall or floor of a file: `wareId` and `lookWare`. */
const WARE = /^(?:(?:\d{1,5}|nature)\/[A-Za-z0-9][\w.-]{0,79}|(?:Wall|Floor)\/\d{1,5})$/;
/** The most of one ware in a row. */
const MOST = 99;

export function wareRow(ware: string): string {
    return PREFIX + ware;
}

/** The ware a row is of, or null for an item's row. */
export function wareOfRow(row: string): string | null {
    const ware = row.startsWith(PREFIX) ? row.slice(PREFIX.length) : '';
    return WARE.test(ware) ? ware : null;
}

/** Whether a row may be on a trade table here: an item that trades, or a ware where the packs are on. */
export function isTradeableRow(row: string): boolean {
    return wareOfRow(row) === null ? isTradeable(row) : packsOn();
}

/** The most of one kind a side's row may hold: a whole table of full stacks, or `MOST` of a ware. */
export function tradeRowMost(row: string, rows: number): number {
    return wareOfRow(row) === null ? stackCapFor(row) * rows : MOST;
}
