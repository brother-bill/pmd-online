import { FLOWER_STAGE_STRIP_SHEETS } from '../../config/flower-genetics';
import { getFurnitureDef } from '../../config/furniture-registry';
import { EGG_ART } from '../../config/egg-art.config';
import { EGG_ITEM_ID, getItemDef } from '../../config/item-registry';
import { getSwatchDef } from '../../config/swatch-registry';

/**
 * What an item's icon IS — the one place a bag, storage or shop cell asks
 * (owner request 2026-10-04, "audit duplicate assets").
 *
 * Every ItemDef carries a `texture`, a CDN `item/` sprite, and for a dungeon
 * item that is the whole story. For furniture it was a stand-in: 98 rows
 * shared 34 dungeon-item sprites, so a Bookshelf and a Lantern were the same
 * stick in the bag. A furniture row with real art already has a better
 * picture — the `objects/` sheet the plot draws it with — so that comes
 * FIRST, and the row's `itemTexture` stays as the fallback behind it.
 *
 * The answer is a CHAIN, best first, because "fall back" happens at two
 * different times. A placeholder row has no object art to ask for, so its
 * chain simply starts at `item/`. A row whose object PNG 404s only finds out
 * in the `<img>`, so `ItemIconComponent` walks to the next link on `error`.
 * An empty chain means no icon at all (an id the registry does not know).
 *
 * A surface that cannot draw an object sheet — the dungeon floor, which is a
 * Phaser `load.image` of an item sprite — keeps reading `ItemDef.texture`,
 * which is exactly the last link here. Nothing about that path changed.
 */
export interface ItemIcon {
    /** Asset path for `AssetService.getAssetUrl` (`objects/…` or `item/…`). */
    path: string;
    /**
     * The PNG is an animated strip — one row of square frames side by side
     * (doc 30 §3.2) — so only frame 0 may show. Every strip a furniture row
     * or a sheet swatch names is one row of square frames;
     * `item-icon.spec.ts` holds that against the committed manifest fixture,
     * because the crop is "a square as tall as the strip" and a non-square
     * frame would show a slice of frame 1.
     */
    strip: boolean;
}

export function itemIconChain(itemId: string): readonly ItemIcon[] {
    const chain: ItemIcon[] = [];
    const own = ownArt(itemId);
    if (own) chain.push(own);
    const texture = getItemDef(itemId)?.texture;
    if (texture) chain.push({ path: `item/${texture}.png`, strip: false });
    return chain;
}

/**
 * The piece's own picture, if it has one.
 *
 * Furniture: `objects/<baseTexture>.png` for a `prop()`/`animatedProp()` row,
 * nothing for a row flagged `placeholder` or with no `baseTexture` (none is,
 * since `floor_tiles` got its art on 2026-11-18). Nothing either for a bed
 * drawn on a flower stage strip (`FLOWER_STAGE_STRIP_SHEETS`): that sheet is
 * five stages, not sway frames, and its petals are a second sheet, so no one
 * frame of it is the plant. Its seed icon (`itemTexture`) is the picture.
 *
 * The Egg: its own icon (`EGG_ART.icon`, EG-8), with PMDO's sprite, the
 * registry's `texture`, behind it while the CDN does not carry it yet.
 *
 * A lookalike with a contributed sprite (`ItemDef.lookalike.icon`, doc 06
 * §3.12): that near copy of its counterpart's sprite, with the counterpart's
 * own sprite, the registry's `texture`, behind it.
 *
 * Swatches: a SHEET swatch's strip is an `objects/` PNG like any prop's, so
 * frame 0 of it is a fair crop of the fill. An ATLAS swatch has no picture
 * of its own short of the dungeon's whole tileset atlas (~230 KB of PNG plus
 * its JSON, one per theme, for a 40px cell), so it keeps its section's
 * shared icon. Five of the eight sheet rows name D5 exports the CDN does
 * not carry yet; those 404 once and fall back, the way their rooms do.
 */
function ownArt(itemId: string): ItemIcon | undefined {
    // The Egg's own icon (EG-8), ahead of PMDO's `Egg.None` until the
    // operator publishes it and the registry's `texture` names it.
    if (itemId === EGG_ITEM_ID) return { path: EGG_ART.icon, strip: false };
    const lookalikeIcon = getItemDef(itemId)?.lookalike?.icon;
    if (lookalikeIcon) return { path: lookalikeIcon, strip: false };
    const furniture = getFurnitureDef(itemId);
    if (furniture) {
        if (furniture.placeholder || !furniture.baseTexture) return undefined;
        if (FLOWER_STAGE_STRIP_SHEETS.has(furniture.baseTexture)) return undefined;
        return { path: `objects/${furniture.baseTexture}.png`, strip: furniture.animated === true };
    }
    const swatch = getSwatchDef(itemId);
    if (swatch?.art.kind === 'sheet') {
        return { path: `objects/${swatch.art.sheet}.png`, strip: true };
    }
    return undefined;
}

/** Does this item have any icon to try? False draws the host's stand-in. */
export function hasItemIcon(itemId: string): boolean {
    return itemIconChain(itemId).length > 0;
}
