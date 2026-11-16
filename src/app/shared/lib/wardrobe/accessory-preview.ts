import { ACCESSORY_PALETTE } from '../../config/accessories.config';
import type { AccessoryDefinition } from '../../../features/dungeon/lib/dungeon-player/accessory-pose';

/** One run of same-coloured pixels in a preview row. */
export interface AccessoryPreviewRun { x: number; y: number; w: number; fill: string }
export interface AccessoryPreview { w: number; h: number; runs: AccessoryPreviewRun[] }

/**
 * A piece's own pixels as horizontal runs, so an SVG preview is a handful of
 * rects rather than one per pixel. Drawn by the wardrobe dialog's rows and
 * the Wares counter's Wardrobe shelf alike.
 */
export function accessoryPreview(def: AccessoryDefinition): AccessoryPreview {
    const palette = ACCESSORY_PALETTE as Record<string, string>;
    const runs: AccessoryPreviewRun[] = [];
    def.pixels.forEach((row, y) => {
        let x = 0;
        while (x < row.length) {
            const pixel = row[x];
            let end = x + 1;
            while (end < row.length && row[end] === pixel) end++;
            if (pixel !== '.' && palette[pixel]) runs.push({ x, y, w: end - x, fill: palette[pixel] });
            x = end;
        }
    });
    return { w: def.pixels[0].length, h: def.pixels.length, runs };
}
