/**
 * The native-density Pokémon Square (doc 42 §13, #2215), as constants.
 *
 * The shipped square is `feature/hub-world/5327.png`, 944×704, drawn 1:1 in
 * world px. The repaint is the same layout at exactly 1.5× world size
 * (1416×1056, a 59×44 grid at 24 px a cell) and final-resolution art, split
 * into a below and an above layer the way `snow.png` / `snow-above.png` are.
 *
 * NOT the default (owner, 2026-10-20): an admin previews it from Settings
 * under `?dev` (`SquarePaintingService`), and everybody else walks on
 * 5327.png exactly as before. The pair is produced by the operator
 * separately, so the game must survive it not being on the CDN at all.
 */

/** Every coordinate of the square's layout, multiplied (doc 42 §13b). */
export const SQUARE_V2_SCALE = 1.5;

/** Below the player: ground, water, bridge, counters, walls, trunks. */
export const SQUARE_V2_PAINTING = 'feature/hub-world/square-v2.png';

/** Over the player: tree crowns, roofs and eaves; transparent elsewhere. */
export const SQUARE_V2_PAINTING_ABOVE = 'feature/hub-world/square-v2-above.png';

/** The repaint's native size, the space the decor manifest's placements are in. */
export const SQUARE_V2_SIZE = { width: 1416, height: 1056 } as const;

/**
 * The repaint's animated decor (owner 2026-10-20): lamps, flowers, anything
 * the paintings leave static. Hand-managed by the operator beside the pair;
 * a 404 is "no decor yet", never an error (`square-decor.ts`).
 */
export const SQUARE_V2_DECOR_MANIFEST = 'feature/hub-world/square-v2-decor.json';

/** A tileable, soft-alpha cloud shadow, drifted over the repaint's ground. */
export const SQUARE_V2_CLOUD_SHADOW = 'feature/hub-world/square-v2-cloud-shadow.png';
