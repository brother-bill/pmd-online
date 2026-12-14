/*
 * The lanterns' art row on its own, with no imports, so a file in the
 * story scenes' import cycle (the Keeper stage's hoard, `keeper-scene.ts`)
 * can name the art without pulling `story-lantern-art.ts`'s loaders, and
 * `story-backdrops.ts` with them, into its cycle.
 */

/**
 * The festival lanterns' art (owner, R14 point 30: "the floating lanterns
 * look really ugly, they are just circles and rectangle shapes … we have
 * plenty of nice lanterns").
 *
 * The stand-in is the paper lantern the furniture already ships
 * (`Lantern_Paper.None`, the objects sheet, furniture row `lantern_paper`):
 * a red paper lantern with a gold cap and base and a candle lit inside. It
 * is drawn for hanging, so the lanterns use its BODY only (`body`): the
 * hook above and the handle below are cut off, and what is left floats.
 *
 * A blank lantern (Jirachi's and the Partner's, doc 68 A2-4b; Nib's in
 * A4-4a) is the same art with its red paper baked white
 * (`blankLanternPixels`), once per texture manager. A tint cannot do that:
 * a multiply only darkens red, and an add or a screen lifts the outline
 * with the paper.
 *
 * The glow is a soft round falloff painted once (`lanternGlowTexture`),
 * drawn additively and tinted the lantern's light, so a lantern lights the
 * water round it rather than sitting in a flat disc.
 */
export const LANTERN_ART = {
    /** The CDN key of the stand-in sheet (24x33). */
    path: 'objects/Lantern_Paper.None.png',
    texture: 'story-lantern-paper',
    /** The baked white-paper copy of the body. */
    blankTexture: 'story-lantern-paper-blank',
    /** The body's frame on the sheet: the cap, the paper and the base, no hook or handle (source px). */
    frame: 'float',
    body: { x: 2, y: 6, width: 20, height: 20 },
    glowTexture: 'story-lantern-glow',
    /** The glow texture's side, px: it is drawn scaled, linear, so a small one is enough. */
    glowSize: 32,
    loadTimeoutMs: 6000,
} as const;
