/**
 * Pokémon Square v3 (owner-approved concept 2026-10-21, style A), as constants.
 *
 * The shipped square is `feature/hub-world/5327.png`, 944×704, drawn 1:1 in
 * world px. v3 is a NEW square, not a repaint: a 60×44 grid of 16 px cells
 * (960×704) built from connected 16 px Wang tilesets and separately generated
 * buildings and props, composed at one art pixel per sprite pixel into a
 * below and an above layer the way `snow.png` / `snow-above.png` are. Its
 * layout is authored for it (`square-v3-layout.ts`, from the concept's
 * `layout-v3.json`), so it shares no coordinates with 5327.png.
 *
 * It replaced the 1.5× "native-density" repaint (v2) behind the same toggle.
 * NOT the default: an admin previews it from Settings → Developer under
 * `?dev` (`SquarePaintingService`), and everybody else walks on 5327.png
 * exactly as before. Until the owner approves it the pair is not on the CDN
 * at all, so the game must survive that; for walking it before upload the
 * keys below can come from a local base (`?square-v3-base=`).
 */

/** Below the player: ground, water, bridge, counters, walls, trunks. */
export const SQUARE_V3_PAINTING = 'feature/hub-world/square-v3.png';

/** Over the player: tree crowns, roofs, the gate's beam; transparent elsewhere. */
export const SQUARE_V3_PAINTING_ABOVE = 'feature/hub-world/square-v3-above.png';

/** v3's native size: its world, and the space its decor manifest's placements are in. */
export const SQUARE_V3_SIZE = { width: 960, height: 704 } as const;

/**
 * v3's animated decor: lamps and flower beds. It reuses the lamp-post and
 * flower sheets published for v2 (`feature/hub-world/decor/`, 24 px frames
 * drawn at the sprites' density), so only the manifest is new. A 404 is "no
 * decor yet", never an error (`square-decor.ts`).
 */
export const SQUARE_V3_DECOR_MANIFEST = 'feature/hub-world/square-v3-decor.json';

/** A tileable, soft-alpha cloud shadow, drifted over the ground (published with v2). */
export const SQUARE_CLOUD_SHADOW = 'feature/hub-world/square-v2-cloud-shadow.png';

/**
 * Every CDN key v3 needs that is not already published. The pair and the
 * manifest; the decor sheets and the cloud shadow went up with v2.
 */
export const SQUARE_V3_UNPUBLISHED_KEYS = [
    SQUARE_V3_PAINTING,
    SQUARE_V3_PAINTING_ABOVE,
    SQUARE_V3_DECOR_MANIFEST,
] as const;
