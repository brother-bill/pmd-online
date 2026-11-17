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
 * spawn and the road home, and outside the yard at every tier the map allows.
 * Nearest the road sign first. `friend-plot-reach.spec.ts` holds every row to
 * those rules, so a re-cut map that breaks one fails there, not in a
 * playtest.
 */

/** Slot numbers, in order — exactly one per server slot. */
export const FRIEND_PLOT_SLOTS: readonly number[] = Array.from(
    { length: FRIEND_PLOT_CONFIG.maxPlotsPerHome },
    (_, slot) => slot,
);

/** Each terrain's three sign points, slot order, in map px. */
export const FRIEND_PLOT_SIGNS: Readonly<Record<TerrainId, readonly MapPoint[]>> = {
    forest: [{ x: 340, y: 400 }, { x: 284, y: 348 }, { x: 344, y: 264 }],
    cliff: [{ x: 700, y: 292 }, { x: 640, y: 324 }, { x: 588, y: 296 }],
    cavestop: [{ x: 344, y: 408 }, { x: 396, y: 376 }, { x: 292, y: 384 }],
    snow: [{ x: 440, y: 192 }, { x: 492, y: 248 }, { x: 536, y: 152 }],
    canyon: [{ x: 1060, y: 332 }, { x: 1004, y: 388 }, { x: 1016, y: 296 }],
    spring: [{ x: 280, y: 304 }, { x: 232, y: 336 }, { x: 192, y: 296 }],
    garden: [{ x: 168, y: 280 }, { x: 176, y: 224 }, { x: 228, y: 200 }],
    safari: [{ x: 408, y: 236 }, { x: 404, y: 180 }, { x: 408, y: 124 }],
    'beau-plains': [{ x: 368, y: 224 }, { x: 416, y: 192 }, { x: 364, y: 168 }],
    'darkness-ridge': [{ x: 360, y: 72 }, { x: 304, y: 72 }, { x: 248, y: 72 }],
    'dragon-cave': [{ x: 340, y: 208 }, { x: 308, y: 160 }, { x: 252, y: 160 }],
    'energetic-forest': [{ x: 176, y: 176 }, { x: 232, y: 176 }, { x: 288, y: 176 }],
    'mt-cleft': [{ x: 232, y: 56 }, { x: 288, y: 108 }, { x: 200, y: 160 }],
    'mt-deepgreen': [{ x: 224, y: 144 }, { x: 280, y: 144 }, { x: 324, y: 108 }],
    'mt-discipline': [{ x: 400, y: 152 }, { x: 356, y: 116 }, { x: 300, y: 96 }],
    'overgrown-forest': [{ x: 168, y: 152 }, { x: 224, y: 152 }, { x: 280, y: 152 }],
    'peanut-swamp': [{ x: 156, y: 244 }, { x: 156, y: 188 }, { x: 132, y: 296 }],
    'rub-a-dub-river': [{ x: 288, y: 264 }, { x: 332, y: 300 }, { x: 240, y: 168 }],
    'scorched-plains': [{ x: 352, y: 200 }, { x: 340, y: 144 }, { x: 284, y: 144 }],
    'transform-forest': [{ x: 168, y: 184 }, { x: 256, y: 184 }, { x: 200, y: 132 }],
    'turtleshell-pond': [{ x: 232, y: 272 }, { x: 432, y: 224 }, { x: 432, y: 168 }],
    'frigid-cavern': [{ x: 176, y: 208 }, { x: 232, y: 208 }, { x: 144, y: 160 }],
    'poison-swamp': [{ x: 108, y: 288 }, { x: 164, y: 288 }, { x: 220, y: 288 }],
    'flyaway-forest': [{ x: 184, y: 160 }, { x: 240, y: 160 }, { x: 284, y: 196 }],
    'sky-blue-plains': [{ x: 216, y: 256 }, { x: 232, y: 200 }, { x: 252, y: 300 }],
    'boulder-cave': [{ x: 252, y: 200 }, { x: 252, y: 144 }, { x: 276, y: 92 }],
    'magnetic-quarry': [{ x: 328, y: 152 }, { x: 272, y: 204 }, { x: 364, y: 108 }],
    'ancient-ruins': [{ x: 376, y: 232 }, { x: 316, y: 216 }, { x: 392, y: 156 }],
    'aged-chamber-an': [{ x: 248, y: 272 }, { x: 360, y: 272 }, { x: 360, y: 216 }],
    'aged-chamber-o': [{ x: 248, y: 272 }, { x: 360, y: 272 }, { x: 360, y: 216 }],
    'decrepit-lab': [{ x: 368, y: 184 }, { x: 324, y: 276 }, { x: 424, y: 168 }],
    'power-plant': [{ x: 160, y: 136 }, { x: 160, y: 248 }, { x: 316, y: 196 }],
    'sacred-field': [{ x: 184, y: 192 }, { x: 236, y: 220 }, { x: 288, y: 244 }],
    'wild-plains': [{ x: 136, y: 296 }, { x: 216, y: 296 }, { x: 196, y: 180 }],
    'ravaged-field': [{ x: 296, y: 264 }, { x: 204, y: 228 }, { x: 172, y: 276 }],
    'thunder-meadow': [{ x: 212, y: 300 }, { x: 284, y: 248 }, { x: 308, y: 196 }],
    'furnace-desert': [{ x: 256, y: 244 }, { x: 224, y: 300 }, { x: 284, y: 192 }],
    crater: [{ x: 344, y: 176 }, { x: 288, y: 176 }, { x: 240, y: 216 }],
    'mt-moonview': [{ x: 296, y: 176 }, { x: 176, y: 120 }, { x: 168, y: 208 }],
    'echo-cave': [{ x: 336, y: 208 }, { x: 256, y: 200 }, { x: 248, y: 320 }],
    'cryptic-cave': [{ x: 184, y: 224 }, { x: 160, y: 276 }, { x: 188, y: 168 }],
    'legendary-island': [{ x: 240, y: 180 }, { x: 376, y: 152 }, { x: 432, y: 168 }],
    'southern-island': [{ x: 284, y: 180 }, { x: 228, y: 192 }, { x: 184, y: 228 }],
    'final-island': [{ x: 208, y: 168 }, { x: 292, y: 100 }, { x: 124, y: 84 }],
    'enclosed-island': [{ x: 198, y: 164 }, { x: 186, y: 219 }, { x: 198, y: 274 }],
    'treasure-sea': [{ x: 368, y: 232 }, { x: 368, y: 176 }, { x: 420, y: 204 }],
    'deep-sea-floor': [{ x: 232, y: 256 }, { x: 288, y: 256 }, { x: 316, y: 204 }],
    'bountiful-sea': [{ x: 220, y: 176 }, { x: 276, y: 176 }, { x: 248, y: 124 }],
    'serene-sea': [{ x: 300, y: 244 }, { x: 308, y: 300 }, { x: 380, y: 272 }],
    'deep-sea-current': [{ x: 288, y: 276 }, { x: 288, y: 220 }, { x: 340, y: 248 }],
    'seafloor-cave': [{ x: 184, y: 240 }, { x: 132, y: 264 }, { x: 176, y: 300 }],
    'healing-forest': [{ x: 288, y: 160 }, { x: 192, y: 160 }, { x: 240, y: 296 }],
    'mushroom-forest': [{ x: 296, y: 260 }, { x: 288, y: 168 }, { x: 224, y: 264 }],
    'secretive-forest': [{ x: 280, y: 216 }, { x: 248, y: 272 }, { x: 216, y: 216 }],
    jungle: [{ x: 296, y: 216 }, { x: 96, y: 208 }, { x: 48, y: 156 }],
    'mist-rise-forest': [{ x: 360, y: 152 }, { x: 104, y: 152 }, { x: 56, y: 188 }],
    'ice-floe-beach': [{ x: 300, y: 56 }, { x: 216, y: 88 }, { x: 236, y: 240 }],
    'shallow-beach': [{ x: 416, y: 152 }, { x: 176, y: 144 }, { x: 112, y: 128 }],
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
