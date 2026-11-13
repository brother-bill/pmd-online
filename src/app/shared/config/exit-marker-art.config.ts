/**
 * The art a district exit is drawn with (`district-exit-markers.ts`), once it
 * exists.
 *
 * Owner playtest 2026-11-13 asked for "some kind of road/patch to signify you
 * can enter there". The maps are 1:1 PMDO paintings and are never repainted,
 * so the road is an overlay drawn over the painting at the exit. Its two
 * pieces are generated art (PixelLab, the café art style guide), and until a
 * row is `shipped` nothing is requested for it: the marker stands in with the
 * UI's own gold wayfinding chevrons and trigger outline, which are interface,
 * not a painting of a road. Flip a row to `shipped` only once its file is on
 * the CDN at `file`.
 *
 * What each file has to be (the operator's generation brief):
 *
 *  - `path`: a top-down dirt road, the PMDO ground maps' palette (the Guild
 *    Grounds' pale sand path, `feature/district/north.png`), 24×24, seamless
 *    along BOTH axes, no outline or shadow of its own, transparent nowhere.
 *    Drawn as a tile sprite over the road patch (`ExitSign.path`), at native
 *    size, lit with the map.
 *  - `arrow`: a ground-painted wayfinding arrow (pale stone inlay or white
 *    road paint), top-down, 24×24 on transparency, pointing RIGHT (the code
 *    turns it for the other three ways), centred on the trigger.
 */
export interface ExitMarkerArtRow {
    /** CDN-relative path. */
    readonly file: string;
    /** On the CDN: requested and drawn. Not yet: never requested. */
    readonly shipped: boolean;
    /** The texture's size in px, which the drawing depends on. */
    readonly size: { readonly w: number; readonly h: number };
}

export const EXIT_MARKER_ART: {
    readonly path: ExitMarkerArtRow;
    readonly arrow: ExitMarkerArtRow;
} = {
    path: { file: 'feature/district/exit-path.png', shipped: false, size: { w: 24, h: 24 } },
    arrow: { file: 'feature/district/exit-arrow.png', shipped: false, size: { w: 24, h: 24 } },
};

/** Texture keys for the two rows, game-wide (one load serves every map). */
export const EXIT_MARKER_TEXTURES = {
    path: 'district-exit:path',
    arrow: 'district-exit:arrow',
} as const;
