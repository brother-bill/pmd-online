import type Phaser from 'phaser';
import { CAFE_ATLAS, cafeFoodFrame } from '../../../../shared/config/restaurant/cafe-furniture';
import { DONENESS_BURNT, DONENESS_LOOKS } from '../../../../shared/config/restaurant/doneness-look';

/** A timed dish's painted texture, px square (drawn down to whatever size it is shown at). */
export const FOOD_TEXTURE_PX = 32;

/** A timed dish's picture: a texture key, and the frame of it when that is the café atlas. */
export interface FoodArt {
    key: string;
    frame?: string;
}

/**
 * A timed dish at a doneness band, as a picture. `band` -1 is raw, 0–2 the
 * dish's bands, 3 burnt.
 *
 * The café atlas's frame (`CAFE_FOOD_FRAMES`) when the atlas is in and
 * carries it; otherwise a texture painted the first time it is asked for,
 * from `DONENESS_LOOKS`: a steak is an oval with its fat edge (sear marks
 * once it is past raw), hotcakes a round stack. The painted one stays the
 * fallback while the atlas loads, and for an atlas version without the food
 * frames (v1, until the PixelLab frames are in).
 *
 * One picture for every place the food is shown — on the pan, on a plate, in
 * a chef's hands, in a crate (`stations-view.ts`) and in the doneness
 * gauge's chip (`prompts/`) — so the chip's picture is exactly the food in
 * the pan. Callers set the display size, so the 12 px frame and the 32 px
 * painting draw the same size. Null for a dish with no look.
 */
export function foodTexture(scene: Phaser.Scene, dishId: string, band: number): FoodArt | null {
    const look = DONENESS_LOOKS[dishId];
    if (!look) return null;
    const textures = scene.textures;
    const frame = cafeFoodFrame(dishId, band);
    if (frame && textures.exists(CAFE_ATLAS.key) && textures.get(CAFE_ATLAS.key).has(frame)) {
        return { key: CAFE_ATLAS.key, frame };
    }
    const key = `cafe-food-${dishId}-${band}`;
    if (textures.exists(key)) return { key };
    const n = FOOD_TEXTURE_PX;
    const c = n / 2;
    const fill = band >= 3 ? DONENESS_BURNT : band >= 0 ? look.bands[band] : look.raw;
    const edge = band >= 3 ? DONENESS_BURNT : look.edge;
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    if (dishId === 'steak') {
        const w = n * 0.86;
        const h = n * 0.6;
        g.fillStyle(0x1a1008, 1).fillEllipse(c, c, w + 2, h + 2);
        g.fillStyle(edge, 1).fillEllipse(c, c, w, h);
        g.fillStyle(fill, 1).fillEllipse(c - n * 0.04, c + n * 0.02, w * 0.8, h * 0.72);
        if (band >= 0 && band < 3) {
            g.lineStyle(2, 0x2a1810, 0.75);
            g.lineBetween(c - w * 0.24, c - h * 0.14, c - w * 0.04, c + h * 0.24);
            g.lineBetween(c + w * 0.04, c - h * 0.22, c + w * 0.24, c + h * 0.16);
        }
    } else {
        const r = n * 0.42;
        g.fillStyle(0x1a1008, 1).fillCircle(c, c + 1, r + 1);
        g.fillStyle(edge, 1).fillCircle(c, c + 1.5, r);
        g.fillStyle(fill, 1).fillCircle(c, c, r * 0.86);
    }
    g.generateTexture(key, n, n);
    g.destroy();
    return { key };
}
