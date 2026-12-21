import * as THREE from 'three';

import type { OffsetData } from '../sprites/accessory-pose';
import { paintSpotFrames, spindaCoat, type SpotFrame } from '../sprites/spinda-spots/spinda-spots';
import { variantTraits } from '../sprites/sprite-variant';

/**
 * A seeded Spinda's whole sheet for a three.js view (`PmdSpriteSheets`, doc
 * 94 §14): the frames found from the atlas and its `offset_data`, the seed's
 * spots painted over the stock ones by the shared painter
 * (`spinda-spots/`), and the painted pixels as a texture.
 *
 * Its own module, and `PmdSpriteSheets` reaches it through a dynamic import,
 * so only a view that draws a seeded Spinda downloads the painter: the camp's
 * chunk has no room for it (`camp-3d-chunk.spec.ts`).
 */

/** One sheet's pixels as `readPixels` read them. Painted in place. */
export interface SheetPixels {
    readonly data: ArrayLike<number>;
    readonly w: number;
    readonly h: number;
}

/**
 * `sheet` painted with `paint.seed`'s spots (`paintSpotFrames` recolors only
 * fur and spot shades, so its alpha is unchanged), as a texture; null when
 * the pixels are not a byte array to paint. Its rows are stored bottom
 * first: a `DataTexture` uploads without `flipY`, and the billboards' UVs
 * take image row 0 as v = 1, as an image texture uploads it. The caller sets
 * the filters and color space, as for any sheet. The ramps are the coat
 * actually drawn, read off the manifest variant's NAME (`variantTraits`, as
 * the 2D manager reads it): a species with no shiny draws its normal coat.
 * `frames` is the sheet's atlas keyed `row_frame`, as `PmdSpriteSheets`
 * keys it; Spinda's atlases are untrimmed, so a rect is its frame's box.
 */
export function paintedSheetTexture(
    sheet: SheetPixels,
    frames: ReadonlyMap<string, { x: number; y: number; w: number; h: number }>,
    offsets: OffsetData | undefined,
    animation: string,
    paint: { readonly seed: number; readonly variant: string },
): THREE.DataTexture | null {
    const { data, w, h } = sheet;
    if (!(data instanceof Uint8ClampedArray) && !(data instanceof Uint8Array)) return null;
    const cells: SpotFrame[] = [];
    for (const [key, rect] of frames) {
        const [row, index] = key.split('_').map(Number);
        cells.push({ ...rect, row, index, animation, offsets: offsets?.find(r => r.direction === row)?.frames[index] });
    }
    paintSpotFrames(data, w, cells, paint.seed, spindaCoat(variantTraits({ name: paint.variant }).shiny, false));
    const rowBytes = w * 4;
    const flipped = new Uint8Array(rowBytes * h);
    for (let y = 0; y < h; y++) flipped.set(data.subarray(y * rowBytes, (y + 1) * rowBytes), (h - 1 - y) * rowBytes);
    return new THREE.DataTexture(flipped, w, h);
}
