import { FRIEND_PLOT_CONFIG } from '@singularity/pmd-contracts';
import type { FriendPlot } from '@singularity/pmd-contracts';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';
import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { sanitizePlaced } from '../../../shared/lib/home-snapshot/home-snapshot';
import { houseForTier } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import { MODEL_HOMES } from './model-homes';
import type { ModelHome } from './model-homes';
import type { TerrainId } from '../../../shared/config/terrain-registry';

/**
 * The three friend-plot slots beside every home (design doc 22 §6.4, ticket
 * #2018), as the plot scene stands them up.
 *
 * Doc 22 §3.1 drew three neighbour lots on a 640×448 west road that was never
 * built; a base stands on one of the terrain maps instead, and none of them
 * has room for three more houses beside a yard that grows to 13×13 cells. So
 * by the owner's call (2026-10-16, option A) the road carries three SIGNS, and
 * each slot's ground is its own small view, entered from its sign the way the
 * house is entered from its door:
 *
 *  - an unsold slot is **For sale** and shows its **show home** — model home
 *    `n`'s yard and house (`model-homes.ts`), read-only;
 *  - a sold slot carries the holder's name and shows **their lot**: their
 *    placements, in plot-local cells, on a `FRIEND_PLOT_LOT` footprint.
 *
 * ## Where the signs stand
 *
 * `FRIEND_PLOT_SIGNS` is one row per terrain, picked against each map's
 * shipped collision (the `emit:map-obstacles` fixtures) by flooding from the
 * arrival spawn: every sign is walk-up-able for the roster's largest and
 * smallest walkers, offered by the prompt over the base's own points, at
 * least one walk-up radius from them and from each other, below a standable
 * cell (where a deed holder arrives), on the map with its art, clear of the
 * spawn and the road home, and off the yard, the sign and the spot below it
 * both, at every size the yard can stand at: each tier's default and every
 * `YARD_PLOTS` row, offered or not (#4606). Nearest the road sign first,
 * but for cavestop, whose road sign moved east off the 15×15 yard and left
 * slot 1 a little nearer it than slot 0. `friend-plot-reach.spec.ts` holds
 * every row to those rules, so a re-cut map that breaks one fails there,
 * not in a playtest.
 *
 * Moved for the yard sizes (#4606, 2026-11-22): forest's slot 2, spring's
 * slots 0 and 1, and all three of garden's, whose road sign went to the west
 * of the arrival clearing so all four signs still stand in it.
 */

/** Slot numbers, in order — exactly one per server slot. */
export const FRIEND_PLOT_SLOTS: readonly number[] = Array.from(
    { length: FRIEND_PLOT_CONFIG.maxPlotsPerHome },
    (_, slot) => slot,
);

/** Each base camp's three sign points, slot order, in map px. */
export const FRIEND_PLOT_SIGNS: Readonly<Record<TerrainId, readonly MapPoint[]>> = {
    forest: [{ x: 340, y: 400 }, { x: 284, y: 348 }, { x: 352, y: 264 }],
    cliff: [{ x: 700, y: 292 }, { x: 640, y: 324 }, { x: 588, y: 296 }],
    cavestop: [{ x: 344, y: 408 }, { x: 396, y: 376 }, { x: 292, y: 384 }],
    snow: [{ x: 440, y: 192 }, { x: 492, y: 248 }, { x: 536, y: 152 }],
    canyon: [{ x: 1060, y: 332 }, { x: 1004, y: 388 }, { x: 1016, y: 296 }],
    spring: [{ x: 304, y: 296 }, { x: 248, y: 312 }, { x: 192, y: 296 }],
    garden: [{ x: 212, y: 240 }, { x: 176, y: 196 }, { x: 248, y: 196 }],
};

/**
 * A sold lot's ground, in cells. The server bounds plot-local cells to
 * `plotSize` (32); this is the authored footprint the client clamps to —
 * the size of a tier-3 yard, which holds the 40 pieces a plot may carry with
 * room to walk between them. A piece outside it is not drawn.
 */
export const FRIEND_PLOT_LOT = { w: 9, h: 9 } as const;

/**
 * The road's sign picture — the visiting signpost and each slot's — as the
 * plot scene and the 3D lot view both stand it: a 40² frame whose posts
 * meet their painted shadow on `feetRow` (read off the sheet: the art fills
 * rows 0–30 and the shadow's middle is 28), so that row, not the frame's
 * empty bottom, stands on the ground.
 */
export const PLOT_SIGN_ART = { image: 'objects/Sign.None.png', w: 40, h: 40, feetRow: 28 } as const;

/** A slot's walk-up key on the plot scene. */
export type FriendPlotKey = `plot-${number}`;

export function friendPlotKey(slot: number): FriendPlotKey {
    return `plot-${slot}`;
}

/** The slot a walk-up key names, or null for every other anchor. */
export function friendPlotSlotOf(key: string): number | null {
    const match = /^plot-(\d+)$/.exec(key);
    if (!match) return null;
    const slot = Number(match[1]);
    return FRIEND_PLOT_SLOTS.includes(slot) ? slot : null;
}

/** Where a terrain's slot signs stand. */
export function friendPlotSigns(terrain: TerrainId): readonly MapPoint[] {
    return FRIEND_PLOT_SIGNS[terrain] ?? [];
}

/** What an unsold slot keeps standing: the model home of the same index. */
export function showHomeFor(slot: number): ModelHome {
    return MODEL_HOMES[slot % MODEL_HOMES.length];
}

/** The show home's structure, at its own tier. */
export function showHouseFor(slot: number): HouseDef {
    const { snapshot } = showHomeFor(slot);
    return houseForTier(snapshot.house, snapshot.tier);
}

/**
 * The ground a slot's view draws: the show home's yard while unsold, the
 * holder's pieces once sold. A yard-shaped room either way, so the room
 * scene draws it outdoors. The holder's pieces go through the same
 * sanitiser a visited home's do — this build's registry, the registry's
 * layer, the footprint — because they are another player's data.
 */
export function friendLotRoom(slot: number, plot: Pick<FriendPlot, 'owner' | 'placed'> | null): RoomLayout {
    if (!plot?.owner) {
        const yard = showHomeFor(slot).snapshot.rooms.find(room => room.id === EXTERIOR_ID);
        return {
            id: EXTERIOR_ID,
            w: yard?.w ?? FRIEND_PLOT_LOT.w,
            h: yard?.h ?? FRIEND_PLOT_LOT.h,
            placed: (yard?.placed ?? []).map(item => ({ ...item })),
        };
    }
    const placed: PlacedItem[] = [];
    for (const raw of plot.placed.slice(0, FRIEND_PLOT_CONFIG.maxPlacedPerPlot)) {
        const item = sanitizePlaced(raw, FRIEND_PLOT_LOT);
        if (item) placed.push(item);
    }
    return { id: EXTERIOR_ID, ...FRIEND_PLOT_LOT, placed };
}
