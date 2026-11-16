/**
 * The café's world-text sizes, in world px, for every layer's `ctx.text`
 * (R23 — the owner, on a 1440p monitor: "some text is very hard to see /
 * tiny").
 *
 * World text is rasterised on a grid (`worldTextRaster`): the size actually
 * drawn is a whole multiple of `RASTER_GRID_PX / (zoom × render scale)`. At
 * the café's zoom 4 that step is 4 world px, so the 5 px the station name and
 * the plate counts asked for was drawn at 4 — a 16 px em, about 8 px of
 * capital on screen — while 6 and 7 happened to round UP to 8. Ask for 8 and
 * every label lands on the same legible step at every zoom and render scale,
 * instead of whichever side of a rounding boundary its number fell on.
 *
 * So: nothing in the café's world is asked for below `label`.
 */
export const KITCHEN_TEXT_PX = {
    /** Station names, tags, prompts, counts, bubbles' small print — the floor. */
    label: 8,
    /** The ✓ / ! marks over a stove or a press. */
    mark: 8,
} as const;
