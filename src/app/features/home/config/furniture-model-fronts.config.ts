import type { Compass } from '../../../shared/lib/home-layout/facing';

/**
 * The way each furniture model FILE's front points, in the file's own axes
 * (owner playtest 2026-11-29: the rocking horse faced right in 3D and up in
 * 2D at the same rotation). `S` is +Z, toward the camera at yaw 0, `E` is
 * +X, `N` is -Z and `W` is -X (`facing.ts`). A Tripo model comes out facing
 * whichever way it was generated, so each was read ONCE, by eye, off the
 * headless capture (top down and from each side, beside its 2D picture);
 * `any` is a model that reads the same from every side (a pot, a stump, a
 * lamp), whose turn no one can see.
 *
 * This is the record, not the knob: the turn a view applies is the model's
 * `yaw` (`FURNITURE_3D_FIT_ROWS`), and `furniture-facing.spec.ts` holds the
 * two together. The file's front turned by its yaw must face the way the
 * piece's rot-0 picture faces (`FurnitureDef.facing`, `S` when absent), and
 * at every other rotation the 2D view must draw the way the 3D model faces
 * wherever its art has that view. The same spec fails a furniture row with a
 * shipped model and no entry here, so a new model is looked at before it
 * ships. `pnpm run audit:furniture-facing` prints the whole table.
 *
 * Deliberately free of three.js: the spec and the audit script read it.
 */
export type FurnitureModelFront = Compass | 'any';

/** Front toward +Z already: the file stands as the 2D picture does at yaw 0. */
const FACING_SOUTH: readonly string[] = [
    'sign', 'tent', 'fence', 'table', 'bench', 'candle', 'lantern_stone', 'crafting_table',
];

/**
 * Front toward +X: the room's Tripo bed, chair and bookshelf (2026-11-04),
 * which their rows' `yaw` turns to face the room.
 */
const FACING_EAST: readonly string[] = [
    'bed', 'chair_wood', 'bookshelf',
];

/** Front toward -X: side-on pieces whose 2D picture is side-on the same way (`facing: 'W'`). */
const FACING_WEST: readonly string[] = [
    'mailbox',
];

/** Reads the same from every side: round, or alike all round. */
const NO_FRONT: readonly string[] = [
    'pot', 'campfire', 'flowerpot_pink', 'flowerpot_white', 'lamp', 'plant_leafy', 'crate', 'barrel', 'vase', 'teaset', 'lantern_paper',
    // Flat rows that stand as the shared grass clump (`FLAT_FURNITURE_3D`).
    'weeds', 'weeds_clover',
];

function entries(ids: readonly string[], front: FurnitureModelFront): [string, FurnitureModelFront][] {
    return ids.map(id => [id, front]);
}

export const FURNITURE_MODEL_FRONTS: Readonly<Partial<Record<string, FurnitureModelFront>>> = Object.fromEntries([
    ...entries(FACING_SOUTH, 'S'),
    ...entries(FACING_EAST, 'E'),
    ...entries(FACING_WEST, 'W'),
    ...entries(NO_FRONT, 'any'),
]);

/** Every id the four lists name, in list order, repeats included: the spec's duplicate check reads it. */
export const FURNITURE_MODEL_FRONT_IDS: readonly string[] = [...FACING_SOUTH, ...FACING_EAST, ...FACING_WEST, ...NO_FRONT];
