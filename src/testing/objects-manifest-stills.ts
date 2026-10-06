/**
 * Stills the CDN's `objects/manifest.json` misreads as animated strips.
 *
 * The asset pipeline slices a sheet into square frames whenever its width is
 * a whole multiple of its height, so a 48×24 still comes out as "two 24²
 * frames". Nothing at runtime reads that: a `prop()` row's PNG is loaded as
 * one plain image (`plot.scene.ts`, the bag icon's `itemIconChain`), so the
 * piece draws whole. The specs that hold registry rows to the committed
 * manifest fixture DO read it, and they name the exception here, once,
 * instead of each loosening its own rule.
 *
 * `animated-objects.config.spec.ts` fails as soon as the manifest stops
 * misreading a key here, so a key cannot outlive its re-cut.
 */
export const STILLS_READ_AS_STRIPS: ReadonlySet<string> = new Set([
    // 2026-10-04 collection: the one sheet in the batch that is exactly 2:1.
    'Fireplace.None',
    // 2026-10-06 upload: the cozy sofa's front-on redraw (doc 56's new-art
    // list), 48×24, which `sofa_cozy` draws.
    'Sofa_Cozy_Front.None',
]);

interface SheetGeometry {
    key: string;
    width: number;
    height: number;
    frames_per_row: number;
    rows: number;
    frame_width: number;
    frame_height: number;
}

/** How many frames the sheet really has: one, for a misread still. */
export function realFramesPerRow(sheet: SheetGeometry): number {
    return STILLS_READ_AS_STRIPS.has(sheet.key) ? 1 : sheet.frames_per_row;
}

/** The size of one real frame: the whole image, for a misread still. */
export function realFrameSize(sheet: SheetGeometry): { w: number; h: number } {
    return STILLS_READ_AS_STRIPS.has(sheet.key)
        ? { w: sheet.width, h: sheet.height }
        : { w: sheet.frame_width, h: sheet.frame_height };
}
