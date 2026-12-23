/**
 * Spinda's palette rules per coat (doc 94 §3.1, §5 and §8): which colors are
 * fur, which are the painted spots, what an erased spot pixel goes back to,
 * and what a painted fur pixel becomes. Read off SpriteCollab's 0327 art
 * (`scripts/emit-spinda-spot-map.ts` checks them against the CDN on every
 * run); RGB as 0xRRGGBB.
 */

/** The four coats Spinda's art comes in: SpriteCollab's two, and the altcolor look (roster `look`) with its shiny. */
export type SpindaCoat = 'normal' | 'shiny' | 'altcolor' | 'altcolor-shiny';

export const SPINDA_COATS: readonly SpindaCoat[] = ['normal', 'shiny', 'altcolor', 'altcolor-shiny'];

/** One coat's ramps for one kind of art, light to dark. */
export interface SpotRamps {
    /** The fur shades a spot may be painted over. */
    fur: readonly number[];
    /** The spot shades. Not disjoint from the rest of Spinda (§3.2): ears, hands and feet use them too. */
    spot: readonly number[];
    /**
     * Per spot shade, the fur shade an erased pixel goes back to (shade for
     * shade), or -1 for a shade that is never erased: the sprite's darkest
     * spot shade is also the eye swirls, the mouth's corners and the ears'
     * inner edge.
     */
    eraseMap: readonly number[];
    /**
     * Per fur shade, the spot shade a painted pixel takes, so the art's own
     * shading carries through: light and mid fur take the light spot shade,
     * the fur's rim shade the mid one, as SpriteCollab's own spots do.
     */
    paintMap: readonly number[];
    /**
     * The outline color. A spot-shade patch walled in by outline that borders
     * the transparent edge is a part drawn against the silhouette (an ear, a
     * hand), not a painted spot.
     */
    outline: number;
    /**
     * The soft edge SpriteCollab drew round a stock spot, beside the darker
     * fur shades it also uses: blends of spot and fur that are neither. Only
     * the portraits have one, and only a spot's edge is cleared: the same
     * color softens the eyes and the head's outline, which stay.
     */
    rim?: readonly number[];
    /** The head's highlight, which a spot covers as it covers fur. Portraits only. */
    highlight?: number;
}

const SPRITE_ERASE_MAP = [0, 1, -1] as const;
const PAINT_MAP = [0, 0, 1] as const;
const SPRITE_FUR = [0xffe79f, 0xdfaf67, 0xbf7727] as const;
const ALTCOLOR_SPRITE_FUR = [0xf4f3e2, 0xd7b787, 0xa67155] as const;

/**
 * The sprite sheets' ramps. The two SpriteCollab coats share the fur and
 * differ in the spots; the altcolor look changes the fur and the two
 * lighter spot shades, and keeps `#773f00` (the eyes) in its normal coat.
 */
export const SPINDA_SPRITE_RAMPS: Readonly<Record<SpindaCoat, SpotRamps>> = {
    normal: { fur: SPRITE_FUR, spot: [0xff875f, 0xd73f00, 0x773f00], eraseMap: SPRITE_ERASE_MAP, paintMap: PAINT_MAP, outline: 0x000000 },
    shiny: { fur: SPRITE_FUR, spot: [0xb4c65c, 0x6d7738, 0x2e3317], eraseMap: SPRITE_ERASE_MAP, paintMap: PAINT_MAP, outline: 0x000000 },
    altcolor: { fur: ALTCOLOR_SPRITE_FUR, spot: [0xef7e7c, 0xd53d4f, 0x773f00], eraseMap: SPRITE_ERASE_MAP, paintMap: PAINT_MAP, outline: 0x000000 },
    'altcolor-shiny': { fur: ALTCOLOR_SPRITE_FUR, spot: [0xb4c65c, 0x5d812c, 0x404817], eraseMap: SPRITE_ERASE_MAP, paintMap: PAINT_MAP, outline: 0x000000 },
};

/**
 * The portraits' ramps. A portrait has two spot shades and its own fur
 * ramp, and the shiny portrait is a full palette swap: its mid and dark fur
 * change too (`#ddc98b`, `#c3c483`), so each coat carries its own fur.
 */
export const SPINDA_PORTRAIT_RAMPS: Readonly<Record<SpindaCoat, SpotRamps>> = {
    normal: { fur: [0xffe79f, 0xe7c78f, 0xdfaf7f], spot: [0xff875f, 0xcf672f], eraseMap: [0, 1], paintMap: PAINT_MAP, outline: 0x3f2f47, rim: [0xd79787], highlight: 0xfff7bf },
    shiny: { fur: [0xffe79f, 0xddc98b, 0xc3c483], spot: [0xb4c65c, 0x7f8c41], eraseMap: [0, 1], paintMap: PAINT_MAP, outline: 0x3a3d25, rim: [0xb5b585], highlight: 0xfff7bf },
    altcolor: { fur: [0xfbedd9, 0xefd1b6, 0xe0ba98], spot: [0xd86d6a, 0xaf5652], eraseMap: [0, 1], paintMap: PAINT_MAP, outline: 0x38332c, rim: [0xbc9b7e], highlight: 0xfff9ef },
    'altcolor-shiny': { fur: [0xfbedd9, 0xefd1b6, 0xe0ba98], spot: [0xa0ab49, 0x767f27], eraseMap: [0, 1], paintMap: PAINT_MAP, outline: 0x3a3d25, rim: [0xbc9b7e], highlight: 0xfff9ef },
};

/** The coat a Spinda's art is drawn in. */
export function spindaCoat(shiny: boolean, altcolor: boolean): SpindaCoat {
    if (altcolor) return shiny ? 'altcolor-shiny' : 'altcolor';
    return shiny ? 'shiny' : 'normal';
}
