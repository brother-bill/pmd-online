import { FRIEND_PLOT_CONFIG } from '@singularity/pmd-contracts';
import type { FriendPlot } from '@singularity/pmd-contracts';
import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { sanitizePlaced } from '../../../shared/lib/home-snapshot/home-snapshot';
import { houseForTier } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import { MODEL_HOMES } from './model-homes';
import type { ModelHome } from './model-homes';

/**
 * The three friend-plot slots beside every home (design doc 22 §6.4, ticket
 * #2018), as the plot scene offers them.
 *
 * Doc 22 §3.1 drew three neighbour lots on a 640×448 west road that was never
 * built; a base stands on one of the terrain maps instead, and none of them
 * has room for three more houses beside a yard that grows to 13×13 cells. So
 * by the owner's call (2026-10-16, option A) each slot's ground is its own
 * small view, entered from the road the way the house is entered from its
 * door:
 *
 *  - an unsold slot is **For sale** and shows its **show home**: model home
 *    `n`'s yard and house (`model-homes.ts`), read-only;
 *  - a sold slot carries the holder's name and shows **their lot**: their
 *    placements, in plot-local cells, on a `FRIEND_PLOT_LOT` footprint.
 *
 * ## Where the slots are offered
 *
 * On the road sign's menu (owner 2026-11-24): its "Friend plots" row lists
 * the three slots, each opening that slot's sign dialog. Until then each slot
 * stood its own signpost on the camp, so a camp showed four signposts; it
 * shows one now, and the slots have no point on the map.
 */

/** Slot numbers, in order: exactly one per server slot. */
export const FRIEND_PLOT_SLOTS: readonly number[] = Array.from(
    { length: FRIEND_PLOT_CONFIG.maxPlotsPerHome },
    (_, slot) => slot,
);

/**
 * A sold lot's ground, in cells. The server bounds plot-local cells to
 * `plotSize` (32); this is the authored footprint the client clamps to —
 * the size of a tier-3 yard, which holds the 40 pieces a plot may carry with
 * room to walk between them. A piece outside it is not drawn.
 */
export const FRIEND_PLOT_LOT = { w: 9, h: 9 } as const;

/**
 * The road's sign picture, as the plot scene stands the road sign and the 3D
 * lot view stands a slot's own sign inside its view: a 40² frame whose posts
 * meet their painted shadow on `feetRow` (read off the sheet: the art fills
 * rows 0–30 and the shadow's middle is 28), so that row, not the frame's
 * empty bottom, stands on the ground.
 */
export const PLOT_SIGN_ART = { image: 'objects/Sign.None.png', w: 40, h: 40, feetRow: 28 } as const;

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
