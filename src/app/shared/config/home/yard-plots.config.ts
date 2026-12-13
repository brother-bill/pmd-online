import { HOME_LIMITS } from '@singularity/pmd-contracts';
import { BALANCE } from '../balance.config';
import type { CampId as BaseTerrainId } from '../camp-id';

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
 * - both sides at most `YARD_PLOT_MAX_SIDE` (23), one under the contract's
 *   `HOME_LIMITS.maxRoomSide` (24, `VisitorSavedRoomSchema`, and
 *   `MAX_ROOM_SIDE` in the snapshot);
 * - each row contains the one before it, so buying the next size only ever
 *   adds ground around the door and never takes any away.
 *
 * Where a row is sold is the camp's to say (#6142, owner 2026-12-09): a yard
 * grows only as far as its camp's ground holds, `YARD_LIMIT_BY_CAMP`. The
 * rows past 15×15 (`broad`, `grand`) are sold on Forest, Snow, Cliff,
 * Canyon and Cave Stop, whose ground holds the 19×19 (2026-12-13), and
 * `broad` on the Spring, whose ground holds the 17×17; the Garden stops at
 * `full`.
 *
 * `offered: false` keeps a row out of `nextYardPlot` on every camp; a yard
 * that already holds that size still counts as owning it. Every row is
 * offered today: `full` was held back until the 3D camp could draw it
 * (#4606), and the camp limit is what holds `broad` and `grand` back.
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
    // Past 15×15 (#6142): sold only on a camp whose `YARD_LIMIT_BY_CAMP` row reaches them (Forest, Snow, Cliff, Canyon, Cave Stop; the 17×17 on the Spring too).
    { id: 'broad', w: 17, h: 17, offered: true },
    { id: 'grand', w: 19, h: 19, offered: true },
] as const satisfies readonly YardPlotDef[];

export type YardPlot = (typeof YARD_PLOTS)[number];
export type YardPlotId = YardPlot['id'];

/**
 * The largest side any yard row may have: one under the contract's
 * `HOME_LIMITS.maxRoomSide`, the side a saved visitor room may claim.
 */
export const YARD_PLOT_MAX_SIDE = HOME_LIMITS.maxRoomSide - 1;

/** Does a yard of this size hold all of the row's ground? */
export function yardHolds(yard: { w: number; h: number }, plot: { w: number; h: number }): boolean {
    return yard.w >= plot.w && yard.h >= plot.h;
}

/**
 * The largest row each camp's ground holds round its house (#6142, owner
 * 2026-12-09, option A): a yard on that camp is sold up to this row and no
 * further. It is the square the camp's heightmap keeps flat round the door
 * (`campYardSquare`); raising one is a row here AND that camp's heightmap,
 * scenery, pickups, Wares stall and the editor's camera holding the bigger
 * square (doc 67, "Per-camp yard limits").
 *
 * Snow, Cliff and Canyon hold the 19×19 (`grand`, 2026-12-13): measured
 * from the door, their nearest arrival point, road sign or road home is
 * 236, 344 and 200 px off, and a 19×19 reaches 152. Cave Stop holds it
 * too (2026-12-13), its arrival point and road sign moved into the lane
 * between the 19×19 and the east wall (doc 67 §4.1). So does the Forest
 * (2026-12-13): its arrival, road home and road sign moved one alcove of
 * the east tree line south, and the nearest of them, the road home, is
 * 155 px off (doc 67 §14.13).
 *
 * The Spring holds the 17×17 (`broad`, 2026-12-13), which reaches 136 px
 * north of the door to the band under the pool's wall and 136 px south,
 * 8 px short of the map's bottom edge. Its walkable meadow is 288 px from
 * that wall to the edge, and a 19×19 is 304, so it would run off the map
 * or put the arrival point and the road home past the wall, by the water.
 *
 * The Garden stops at 15×15 (`full`), on purpose (2026-12-13): its yard is
 * one path, and a 17×17 or 19×19 adds only 10 or 20 free cells, under the
 * 64 one ring adds (doc 67 §4.1, `terrain-station-reach.spec.ts`).
 */
export const YARD_LIMIT_BY_CAMP: Readonly<Record<BaseTerrainId, YardPlotId>> = {
    forest: 'grand',
    cliff: 'grand',
    cavestop: 'grand',
    snow: 'grand',
    canyon: 'grand',
    spring: 'broad',
    garden: 'full',
};

function yardPlotRow(id: YardPlotId): YardPlot {
    const row = YARD_PLOTS.find(plot => plot.id === id);
    if (!row) throw new Error(`no yard plot ${id}`);
    return row;
}

/** The largest row this camp's ground holds (`YARD_LIMIT_BY_CAMP`). */
export function campYardLimit(terrain: BaseTerrainId): YardPlot {
    return yardPlotRow(YARD_LIMIT_BY_CAMP[terrain]);
}

/**
 * Is it this camp's ground, and not the table, that stops the yard growing?
 * True when the yard already holds the camp's limit and some other camp's
 * limit is larger, so Persian's counter names the ground rather than saying
 * the yard is as large as the counter sells. False on every camp at the
 * largest limit (Forest, Snow, Cliff, Canyon and Cave Stop today).
 * `limits` is the table, a parameter so a spec can give camps different rows.
 */
export function campStopsYard(
    yard: { w: number; h: number },
    terrain: BaseTerrainId,
    limits: Readonly<Record<BaseTerrainId, YardPlotId>> = YARD_LIMIT_BY_CAMP,
): boolean {
    const limit = yardPlotRow(limits[terrain]);
    if (!yardHolds(yard, limit)) return false;
    return Object.values(limits).some(other => !yardHolds(limit, yardPlotRow(other)));
}

/** The rows a yard up to this size can be: each row this one holds, itself included, in order. */
export function yardPlotsUpTo(limit: { w: number; h: number }): readonly YardPlot[] {
    return YARD_PLOTS.filter(plot => yardHolds(limit, plot));
}

/**
 * The largest yard there can be today: the largest row any camp's limit
 * reaches (19×19, on Forest, Snow, Cliff, Canyon and Cave Stop), and at least every tier's own
 * yard (`yard-plots.config.spec.ts`). Each camp's own flat ground is its
 * own limit round the door (`campYardSquare`), not this.
 */
export const YARD_PLOT_LARGEST: YardPlot = Object.values(YARD_LIMIT_BY_CAMP)
    .map(yardPlotRow)
    .reduce((largest, plot) => (yardHolds(plot, largest) ? plot : largest));

/** What the row costs at the counter, in Poké. */
export function yardPlotPrice(id: YardPlotId): number {
    return BALANCE.yardPlots[id].price;
}

/** The outdoor pieces a yard of this row may hold (never below the tier's: `exteriorSlotCap`). */
export function yardPlotExteriorSlots(id: YardPlotId): number {
    return BALANCE.yardPlots[id].exteriorSlots;
}
