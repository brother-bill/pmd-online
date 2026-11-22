import { BALANCE } from '../balance.config';

/**
 * Yard upgrades (#4606): the sizes a base camp's yard can be bought up to,
 * past what the house tier gives.
 *
 * The default yard is NOT a row here. It is whatever the tier gives
 * (`exteriorSize(tier)` in `placement.ts`), and a row is something a player
 * buys on top of it. What a yard owns is read from the saved yard's own
 * `w`×`h` (`ownedYardPlot`), so the save gains no new field: the yard room's
 * size already is the record.
 *
 * Rules every row keeps (`yard-plots.config.spec.ts`):
 * - both sides odd, so the door keeps a centre cell (`yardDoorCell`);
 * - both sides at most 15, under the contract's 16 per side
 *   (`VisitorSavedRoomSchema`, and `MAX_ROOM_SIDE` in the snapshot);
 * - each row contains the one before it, so buying the next size only ever
 *   adds ground around the door and never takes any away.
 *
 * `offered: false` keeps a row out of `nextYardPlot`, so nobody is sold it
 * yet; a yard that already holds that size still counts as owning it. Every
 * row is on sale today: `full` was held back until the 3D camp could draw it
 * (#4606).
 *
 * Prices and the outdoor slot caps live in `BALANCE.yardPlots`, keyed by id.
 */
export interface YardPlotDef {
    readonly id: string;
    readonly w: number;
    readonly h: number;
    /** On sale: `nextYardPlot` offers only these. */
    readonly offered: boolean;
}

export const YARD_PLOTS = [
    { id: 'ring', w: 9, h: 9, offered: true },
    { id: 'farm-strip', w: 13, h: 9, offered: true },
    { id: 'wide', w: 13, h: 13, offered: true },
    // On sale since the 3D camp draws it (#4606): flat ground, scenery clear, the camera fits it.
    { id: 'full', w: 15, h: 15, offered: true },
] as const satisfies readonly YardPlotDef[];

export type YardPlot = (typeof YARD_PLOTS)[number];

/**
 * The largest yard there can be: the last row, since each row contains the
 * one before it, and at least every tier's own yard
 * (`yard-plots.config.spec.ts`). The 3D camp's flat ground is this size
 * round the door (`campYardSquare`).
 */
export const YARD_PLOT_LARGEST: YardPlot = YARD_PLOTS[YARD_PLOTS.length - 1];
export type YardPlotId = YardPlot['id'];

/** The largest side any yard row may have: one under the contract's 16. */
export const YARD_PLOT_MAX_SIDE = 15;

/** Does a yard of this size hold all of the row's ground? */
export function yardHolds(yard: { w: number; h: number }, plot: { w: number; h: number }): boolean {
    return yard.w >= plot.w && yard.h >= plot.h;
}

/** What the row costs at the counter, in Poké. */
export function yardPlotPrice(id: YardPlotId): number {
    return BALANCE.yardPlots[id].price;
}

/** The outdoor pieces a yard of this row may hold (never below the tier's: `exteriorSlotCap`). */
export function yardPlotExteriorSlots(id: YardPlotId): number {
    return BALANCE.yardPlots[id].exteriorSlots;
}
