import type { Scene } from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { itemIconChain } from '../../../../shared/lib/items/item-icon';

/**
 * What a dungeon floor tile draws for an item (phearow's list, "Floor Item
 * Icon for Furniture", owner-approved 2026-12-04).
 *
 * The bag has drawn a furniture piece by its own `objects/` art since
 * 2026-10-04 (`itemIconChain`). The floor kept drawing `ItemDef.texture`,
 * the `item/` stand-in the piece shares with dungeon items, so the four
 * pieces that drop as floor loot looked like other loot: the Crate was a
 * Gravelerock's rock, the Candle a Luminous Orb, the Barrel a bottle and the
 * Cushion a pink band. This reads the SAME chain, so the floor and the bag
 * show one picture: the chain's `objects/` head when there is one, and the
 * item sprite otherwise (a dungeon item, an atlas swatch, a flower bed).
 *
 * A lookalike's contributed sprite (`ItemDef.lookalike.icon`, doc 06 §3.12)
 * is an `item/` PNG, not an `objects/` sheet, but it is the item's own
 * picture all the same, so the floor draws it too, with the counterpart's
 * sprite (`texture`) showing until it loads, and for good if it fails.
 */
export interface FloorItemArt {
    /** Texture key, its own namespace: an `objects/` and an `item/` PNG may share a name. */
    key: string;
    /** Asset path for `AssetService.getAssetUrl`. */
    path: string;
    /** An animated strip of square frames: only frame 0 is the picture. */
    strip: boolean;
}

/** The frame a strip's texture gets for its first square. */
export const FLOOR_ART_STRIP_FRAME = 'floor-art-frame-0';

/** The item's own art (`objects/`, or a lookalike's `icon`), or undefined when its item sprite is the picture. */
export function floorItemArt(itemKey: string): FloorItemArt | undefined {
    const [head] = itemIconChain(itemKey);
    if (!head) return undefined;
    const ownLookalikeIcon = head.path === getItemDef(itemKey)?.lookalike?.icon;
    if (!head.path.startsWith('objects/') && !ownLookalikeIcon) return undefined;
    return { key: `floor-art:${head.path}`, path: head.path, strip: head.strip };
}

/**
 * How a piece of art sits on a floor tile: contain-fitted, aspect kept, into
 * the box an `item/` sprite fills (`BALANCE.floorItemArtPx`), as the bag's
 * `object-fit: contain` fits it into a cell. A strip shows its first square
 * frame, the bag's crop too.
 */
export function floorArtFit(
    width: number,
    height: number,
    strip: boolean,
    box: number = BALANCE.floorItemArtPx,
): { frameWidth: number; frameHeight: number; scale: number } {
    const frameWidth = strip ? Math.min(width, height) : width;
    const frameHeight = height;
    const longest = Math.max(frameWidth, frameHeight);
    return { frameWidth, frameHeight, scale: longest > 0 ? box / longest : 1 };
}

/** A texture to draw, its frame and the scale that fits it. */
export interface FloorItemImage {
    key: string;
    frame?: string;
    scale: number;
}

/**
 * The best picture of an item this scene has LOADED: its own art when that
 * is in the texture manager, its item sprite otherwise, null when neither
 * is. Registers a strip's first-frame crop on first use.
 */
export function floorItemImage(scene: Scene, itemKey: string): FloorItemImage | null {
    const art = floorItemArt(itemKey);
    if (art && scene.textures.exists(art.key)) return ownArtImage(scene, art);
    const texture = getItemDef(itemKey)?.texture;
    if (texture && scene.textures.exists(texture)) return { key: texture, scale: 1 };
    return null;
}

/** `floorArtFit` applied to a loaded art texture. */
export function ownArtImage(scene: Scene, art: FloorItemArt): FloorItemImage {
    const texture = scene.textures.get(art.key);
    const source = texture.source[0];
    const fit = floorArtFit(source?.width ?? 0, source?.height ?? 0, art.strip);
    if (!art.strip) return { key: art.key, scale: fit.scale };
    if (!texture.has(FLOOR_ART_STRIP_FRAME)) {
        texture.add(FLOOR_ART_STRIP_FRAME, 0, 0, 0, fit.frameWidth, fit.frameHeight);
    }
    return { key: art.key, frame: FLOOR_ART_STRIP_FRAME, scale: fit.scale };
}
