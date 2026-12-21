import { EOS_EXCLUSIVE_ITEM_SPRITES } from './exclusive-items/eos-exclusive-item-sprites.generated';
import { EXCLUSIVE_ITEMS_TABLE } from './exclusive-items/exclusive-item-additions';
import type { EosExclusiveItem } from './exclusive-items/exclusive-item-source';

/**
 * Exclusive item art (doc 88 §8 EX-7): the icon each of the 910 exclusive
 * items is drawn with, following Explorers of Sky (owner: follow EoS
 * faithfully, and record where we follow it).
 *
 * EoS draws every item with one of 64 item sprites and one of 16 palettes,
 * both read from its item table (`eos-exclusive-item-sprites.generated.ts`,
 * `pnpm run generate:exclusive-item-art`). Its 906 exclusive items use 97
 * of those (sprite, palette) pairs, so many items share a look: every Dust
 * is the same pale blue pouch, every Gem the same gold gem, every Globe the
 * same pink orb, and the 94 Scarves share one. Only the Silks differ by type.
 * Each pair is one row of `EXCLUSIVE_ITEM_LOOKS`, keyed `'<sprite>/<palette>'`.
 *
 * A look's key is a file of the CDN's `item/` folder, which mirrors PMDO's
 * item sprites (`<Shape>_<Tint>.None.png`, 16 x 16 RGBA):
 *
 * - PMDO's own file where PMDO has the look: the same sprite (an identical
 *   outline) in a tint within a mean of 14 per channel of EoS's palette
 *   (PMDO's Silks, its redraws of EoS's, sit between 5 and 13.5). Twelve
 *   are pixel for pixel EoS's. PMDO names some sprites differently: EoS's
 *   Fang is PMDO's `Claw_*`, its Claw is `Fang_*`, Dust is `Sack_*`, Dew is
 *   `Bottle_*`, Card is `Tag_*`, Bow is `Band_*`, the exclusive Scarf is
 *   `Scarf_2_*` and Dress is `Cape_*`.
 * - A new file otherwise, named in the same pattern: PMDO's word for the
 *   sprite where PMDO ships that sprite in other tints, else EoS's noun for
 *   it (`_2` where PMDO already uses the noun for a different sprite, as
 *   PMDO's own `Scarf_2`). Those keys are on `PENDING_UPLOAD`
 *   (`scripts/assets/asset-refs.ts`) until the owner uploads the art, and
 *   `docs/art/exclusive-items/README.md` lists them.
 *
 * Every key is written out in full: `asset-refs.ts` checks string literals
 * and cannot see a key built at run time.
 *
 * Where a look's shape and tint came from (`ExclusiveArtSource`):
 * - `eos`: EoS's own sprite or palette, with no PMDO file for it;
 * - `pmdo`: PMDO's file of the same sprite, or of the same sprite and tint;
 * - `name`: PMDO's Silk in the color EoS's Silk is named for (Red Silk is
 *   `Silk_Red`);
 * - `addition`: this game's Fairy family (doc 88 §2.5), which EoS lacks.
 */
export type ExclusiveArtSource = 'eos' | 'pmdo' | 'name' | 'addition';

export interface ExclusiveItemLook {
    /** The CDN key, in full. */
    readonly key: string;
    /** What EoS draws: its noun for the sprite, from the items that use it most. */
    readonly shape: string;
    readonly tint: string;
    readonly shapeFrom: ExclusiveArtSource;
    readonly tintFrom: ExclusiveArtSource;
}

/** Every look the exclusive items use, keyed by EoS's `'<sprite>/<palette>'`. */
export const EXCLUSIVE_ITEM_LOOKS = {
    '6/11': { key: 'item/Medal_Gray.None.png', shape: 'Medal', tint: 'Gray', shapeFrom: 'eos', tintFrom: 'eos' },
    '7/0': { key: 'item/Song_Blue.None.png', shape: 'Song', tint: 'Blue', shapeFrom: 'eos', tintFrom: 'eos' },
    '13/11': { key: 'item/Specs_Gray.None.png', shape: 'Specs', tint: 'Gray', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '13/12': { key: 'item/Specs_LightBlue.None.png', shape: 'Specs', tint: 'LightBlue', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '13/13': { key: 'item/Specs_Yellow.None.png', shape: 'Specs', tint: 'Yellow', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '14/4': { key: 'item/Seed_Pink.None.png', shape: 'Seed', tint: 'Pink', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '15/1': { key: 'item/Orb_Brown.None.png', shape: 'Globe', tint: 'Brown', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '15/3': { key: 'item/Orb_Yellow.None.png', shape: 'Globe', tint: 'Yellow', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '15/4': { key: 'item/Orb_Pink.None.png', shape: 'Globe', tint: 'Pink', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '15/7': { key: 'item/Orb_LightPurple.None.png', shape: 'Globe', tint: 'LightPurple', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '15/12': { key: 'item/Orb_LightBlue.None.png', shape: 'Globe', tint: 'LightBlue', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '16/12': { key: 'item/Key_LightBlue.None.png', shape: 'Key', tint: 'LightBlue', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '26/1': { key: 'item/Tail_Brown.None.png', shape: 'Tail', tint: 'Brown', shapeFrom: 'eos', tintFrom: 'eos' },
    '27/13': { key: 'item/Tag_Purple.None.png', shape: 'Card', tint: 'Purple', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '27/14': { key: 'item/Tag_White.None.png', shape: 'Card', tint: 'White', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '28/2': { key: 'item/Charm_DarkBlue.None.png', shape: 'Charm', tint: 'DarkBlue', shapeFrom: 'eos', tintFrom: 'eos' },
    '28/3': { key: 'item/Charm_Yellow.None.png', shape: 'Charm', tint: 'Yellow', shapeFrom: 'eos', tintFrom: 'eos' },
    '28/11': { key: 'item/Charm_Gray.None.png', shape: 'Charm', tint: 'Gray', shapeFrom: 'eos', tintFrom: 'eos' },
    '29/3': { key: 'item/Crystal_Yellow.None.png', shape: 'Shard', tint: 'Yellow', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '29/4': { key: 'item/Crystal_Pink.None.png', shape: 'Shard', tint: 'Pink', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '31/5': { key: 'item/Crown_Yellow.None.png', shape: 'Crown', tint: 'Yellow', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '31/10': { key: 'item/Crown_Gray.None.png', shape: 'Crown', tint: 'Gray', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '32/0': { key: 'item/Claw_White.None.png', shape: 'Fang', tint: 'White', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '32/10': { key: 'item/Claw_Gray.None.png', shape: 'Fang', tint: 'Gray', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '33/1': { key: 'item/Hair_Brown.None.png', shape: 'Hair', tint: 'Brown', shapeFrom: 'eos', tintFrom: 'eos' },
    '34/7': { key: 'item/Sack_LightBlue.None.png', shape: 'Dust', tint: 'LightBlue', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '34/10': { key: 'item/Sack_Gray.None.png', shape: 'Dust', tint: 'Gray', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '35/3': { key: 'item/Bottle_LightBlue.None.png', shape: 'Dew', tint: 'LightBlue', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '35/4': { key: 'item/Bottle_Blue.None.png', shape: 'Dew', tint: 'Blue', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '35/10': { key: 'item/Bottle_Gray.None.png', shape: 'Dew', tint: 'Gray', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '35/12': { key: 'item/Bottle_DarkBlue.None.png', shape: 'Dew', tint: 'DarkBlue', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '35/13': { key: 'item/Bottle_Purple.None.png', shape: 'Dew', tint: 'Purple', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '36/15': { key: 'item/Tail_2_White.None.png', shape: 'Tail', tint: 'White', shapeFrom: 'eos', tintFrom: 'eos' },
    '37/0': { key: 'item/Scarf_2_Blue.None.png', shape: 'Scarf', tint: 'Blue', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '37/3': { key: 'item/Scarf_2_Tan.None.png', shape: 'Scarf', tint: 'Tan', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '37/11': { key: 'item/Scarf_2_White.None.png', shape: 'Scarf', tint: 'White', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '37/12': { key: 'item/Scarf_2_LightBlue.None.png', shape: 'Scarf', tint: 'LightBlue', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '37/14': { key: 'item/Scarf_2_Orange.None.png', shape: 'Scarf', tint: 'Orange', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '38/2': { key: 'item/Horn_DarkBlue.None.png', shape: 'Horn', tint: 'DarkBlue', shapeFrom: 'eos', tintFrom: 'eos' },
    '38/8': { key: 'item/Horn_Tan.None.png', shape: 'Horn', tint: 'Tan', shapeFrom: 'eos', tintFrom: 'eos' },
    '39/0': { key: 'item/Fang_White.None.png', shape: 'Claw', tint: 'White', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '39/10': { key: 'item/Fang_Gray.None.png', shape: 'Claw', tint: 'Gray', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '40/0': { key: 'item/Silk_White.None.png', shape: 'Silk', tint: 'White', shapeFrom: 'pmdo', tintFrom: 'name' },
    '40/2': { key: 'item/Silk_Clear.None.png', shape: 'Silk', tint: 'Clear', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '40/5': { key: 'item/Silk_Gold.None.png', shape: 'Silk', tint: 'Gold', shapeFrom: 'pmdo', tintFrom: 'name' },
    '40/8': { key: 'item/Silk_Purple.None.png', shape: 'Silk', tint: 'Purple', shapeFrom: 'pmdo', tintFrom: 'name' },
    '40/10': { key: 'item/Silk_Silver.None.png', shape: 'Silk', tint: 'Silver', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '40/11': { key: 'item/Silk_Black.None.png', shape: 'Silk', tint: 'Black', shapeFrom: 'pmdo', tintFrom: 'name' },
    '40/12': { key: 'item/Silk_Brown.None.png', shape: 'Silk', tint: 'Brown', shapeFrom: 'pmdo', tintFrom: 'name' },
    '40/14': { key: 'item/Silk_Sky.None.png', shape: 'Silk', tint: 'Sky', shapeFrom: 'pmdo', tintFrom: 'name' },
    '41/3': { key: 'item/Leaf_Green.None.png', shape: 'Leaf', tint: 'Green', shapeFrom: 'eos', tintFrom: 'eos' },
    '42/4': { key: 'item/Heart_2_Pink.None.png', shape: 'Heart', tint: 'Pink', shapeFrom: 'eos', tintFrom: 'eos' },
    '43/0': { key: 'item/Hat_Blue.None.png', shape: 'Hat', tint: 'Blue', shapeFrom: 'eos', tintFrom: 'eos' },
    '43/3': { key: 'item/Hat_Gold.None.png', shape: 'Hat', tint: 'Gold', shapeFrom: 'eos', tintFrom: 'eos' },
    '43/11': { key: 'item/Hat_Gray.None.png', shape: 'Hat', tint: 'Gray', shapeFrom: 'eos', tintFrom: 'eos' },
    '43/13': { key: 'item/Hat_Yellow.None.png', shape: 'Hat', tint: 'Yellow', shapeFrom: 'eos', tintFrom: 'eos' },
    '44/12': { key: 'item/Wing_LightBlue.None.png', shape: 'Wing', tint: 'LightBlue', shapeFrom: 'eos', tintFrom: 'eos' },
    '46/9': { key: 'item/Slab_Yellow.None.png', shape: 'Shield', tint: 'Yellow', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '46/10': { key: 'item/Slab_Gray.None.png', shape: 'Shield', tint: 'Gray', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '47/3': { key: 'item/Brooch_Gold.None.png', shape: 'Brooch', tint: 'Gold', shapeFrom: 'eos', tintFrom: 'eos' },
    '49/0': { key: 'item/Rock_2_White.None.png', shape: 'Rock', tint: 'White', shapeFrom: 'eos', tintFrom: 'eos' },
    '49/4': { key: 'item/Rock_2_Red.None.png', shape: 'Rock', tint: 'Red', shapeFrom: 'eos', tintFrom: 'eos' },
    '49/5': { key: 'item/Rock_2_Gold.None.png', shape: 'Rock', tint: 'Gold', shapeFrom: 'eos', tintFrom: 'eos' },
    '49/6': { key: 'item/Rock_2_Blue.None.png', shape: 'Rock', tint: 'Blue', shapeFrom: 'eos', tintFrom: 'eos' },
    '49/9': { key: 'item/Rock_2_Yellow.None.png', shape: 'Rock', tint: 'Yellow', shapeFrom: 'eos', tintFrom: 'eos' },
    '49/13': { key: 'item/Rock_2_Purple.None.png', shape: 'Rock', tint: 'Purple', shapeFrom: 'eos', tintFrom: 'eos' },
    '50/0': { key: 'item/Tooth_White.None.png', shape: 'Tooth', tint: 'White', shapeFrom: 'eos', tintFrom: 'eos' },
    '52/4': { key: 'item/Band_Pink.None.png', shape: 'Bow', tint: 'Pink', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '52/10': { key: 'item/Band_Green.None.png', shape: 'Bow', tint: 'Green', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '54/0': { key: 'item/Torc_Gray.None.png', shape: 'Torc', tint: 'Gray', shapeFrom: 'eos', tintFrom: 'eos' },
    '54/4': { key: 'item/Torc_Red.None.png', shape: 'Torc', tint: 'Red', shapeFrom: 'eos', tintFrom: 'eos' },
    '54/5': { key: 'item/Torc_Gold.None.png', shape: 'Torc', tint: 'Gold', shapeFrom: 'eos', tintFrom: 'eos' },
    '54/6': { key: 'item/Torc_LightBlue.None.png', shape: 'Torc', tint: 'LightBlue', shapeFrom: 'eos', tintFrom: 'eos' },
    '54/7': { key: 'item/Torc_Blue.None.png', shape: 'Torc', tint: 'Blue', shapeFrom: 'eos', tintFrom: 'eos' },
    '54/10': { key: 'item/Torc_Silver.None.png', shape: 'Torc', tint: 'Silver', shapeFrom: 'eos', tintFrom: 'eos' },
    '56/0': { key: 'item/Silk_Red.None.png', shape: 'Silk', tint: 'Red', shapeFrom: 'pmdo', tintFrom: 'name' },
    '56/2': { key: 'item/Silk_Yellow.None.png', shape: 'Silk', tint: 'Yellow', shapeFrom: 'pmdo', tintFrom: 'name' },
    '56/4': { key: 'item/Silk_Blue.None.png', shape: 'Silk', tint: 'Blue', shapeFrom: 'pmdo', tintFrom: 'name' },
    '56/6': { key: 'item/Silk_Green.None.png', shape: 'Silk', tint: 'Green', shapeFrom: 'pmdo', tintFrom: 'name' },
    '56/7': { key: 'item/Silk_Orange.None.png', shape: 'Silk', tint: 'Orange', shapeFrom: 'pmdo', tintFrom: 'name' },
    '56/8': { key: 'item/Silk_Grass.None.png', shape: 'Silk', tint: 'Grass', shapeFrom: 'pmdo', tintFrom: 'name' },
    '56/10': { key: 'item/Silk_Gray.None.png', shape: 'Silk', tint: 'Gray', shapeFrom: 'pmdo', tintFrom: 'name' },
    '56/12': { key: 'item/Silk_Royal.None.png', shape: 'Silk', tint: 'Royal', shapeFrom: 'pmdo', tintFrom: 'name' },
    '56/13': { key: 'item/Silk_Violet.None.png', shape: 'Silk', tint: 'Violet', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '56/15': { key: 'item/Silk_Pink.None.png', shape: 'Silk', tint: 'Pink', shapeFrom: 'pmdo', tintFrom: 'name' },
    '56/14': { key: 'item/Silk_Magenta.None.png', shape: 'Silk', tint: 'Magenta', shapeFrom: 'pmdo', tintFrom: 'addition' },
    '57/2': { key: 'item/Cape_White.None.png', shape: 'Dress', tint: 'White', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '57/4': { key: 'item/Cape_Red.None.png', shape: 'Dress', tint: 'Red', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '57/10': { key: 'item/Cape_Gray.None.png', shape: 'Dress', tint: 'Gray', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '57/12': { key: 'item/Cape_Brown.None.png', shape: 'Dress', tint: 'Brown', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '57/15': { key: 'item/Cape_Orange.None.png', shape: 'Dress', tint: 'Orange', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '58/1': { key: 'item/Belt_Brown.None.png', shape: 'Belt', tint: 'Brown', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '58/6': { key: 'item/Belt_Red.None.png', shape: 'Belt', tint: 'Red', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '58/7': { key: 'item/Belt_Purple.None.png', shape: 'Belt', tint: 'Purple', shapeFrom: 'pmdo', tintFrom: 'eos' },
    '58/12': { key: 'item/Belt_LightBlue.None.png', shape: 'Belt', tint: 'LightBlue', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '58/15': { key: 'item/Belt_White.None.png', shape: 'Belt', tint: 'White', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '59/1': { key: 'item/Thorn_Brown.None.png', shape: 'Twig', tint: 'Brown', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
    '59/10': { key: 'item/Thorn_Green.None.png', shape: 'Twig', tint: 'Green', shapeFrom: 'pmdo', tintFrom: 'pmdo' },
} as const satisfies Readonly<Record<string, ExclusiveItemLook>>;

export type ExclusiveItemLookId = keyof typeof EXCLUSIVE_ITEM_LOOKS;

/**
 * The Fairy family's looks, in EoS's pattern (doc 88 §2.5): the Dust, Gem
 * and Globe share every other type's, as in EoS, and the Silk takes the Silk
 * sprite in a palette no EoS Silk uses, magenta after PMDO's Fairy gummi
 * (`Gummi_Magenta`).
 */
export const EXCLUSIVE_ITEM_ADDITION_LOOKS: Readonly<Record<string, ExclusiveItemLookId>> = {
    'Pixie Silk': '56/14',
    'Fairy Dust': '34/7',
    'Fairy Gem': '49/5',
    'Pixie Globe': '15/4',
};

/**
 * The look keys the CDN does not carry yet: new files the owner is sourcing
 * (#7097), each on `PENDING_UPLOAD` in `scripts/assets/asset-refs.ts` with
 * the reason "owner procuring, #7097". That list is a Node script's and
 * cannot ship, so the game keeps its own copy for the Dev tools asset map's
 * Exclusive tab, which tells a key waiting on its upload from a broken one.
 * `exclusive-item-art.config.spec.ts` holds this set, `PENDING_UPLOAD` and
 * the CDN key list equal: when a file is uploaded, take its key off both.
 */
export const EXCLUSIVE_ITEM_ART_PENDING: ReadonlySet<string> = new Set([
    'item/Belt_Purple.None.png',
    'item/Belt_Red.None.png',
    'item/Bottle_Blue.None.png',
    'item/Brooch_Gold.None.png',
    'item/Cape_White.None.png',
    'item/Charm_DarkBlue.None.png',
    'item/Charm_Gray.None.png',
    'item/Charm_Yellow.None.png',
    'item/Crystal_Pink.None.png',
    'item/Fang_Gray.None.png',
    'item/Hair_Brown.None.png',
    'item/Hat_Blue.None.png',
    'item/Hat_Gold.None.png',
    'item/Hat_Gray.None.png',
    'item/Hat_Yellow.None.png',
    'item/Heart_2_Pink.None.png',
    'item/Horn_DarkBlue.None.png',
    'item/Horn_Tan.None.png',
    'item/Key_LightBlue.None.png',
    'item/Leaf_Green.None.png',
    'item/Medal_Gray.None.png',
    'item/Orb_LightPurple.None.png',
    'item/Rock_2_Blue.None.png',
    'item/Rock_2_Gold.None.png',
    'item/Rock_2_Purple.None.png',
    'item/Rock_2_Red.None.png',
    'item/Rock_2_White.None.png',
    'item/Rock_2_Yellow.None.png',
    'item/Scarf_2_Blue.None.png',
    'item/Seed_Pink.None.png',
    'item/Silk_Clear.None.png',
    'item/Silk_Magenta.None.png',
    'item/Silk_Violet.None.png',
    'item/Slab_Yellow.None.png',
    'item/Song_Blue.None.png',
    'item/Specs_Gray.None.png',
    'item/Tail_2_White.None.png',
    'item/Tail_Brown.None.png',
    'item/Tooth_White.None.png',
    'item/Torc_Blue.None.png',
    'item/Torc_Gold.None.png',
    'item/Torc_Gray.None.png',
    'item/Torc_LightBlue.None.png',
    'item/Torc_Red.None.png',
    'item/Torc_Silver.None.png',
    'item/Wing_LightBlue.None.png',
]);

/** One exclusive item's art: its look, and where its shape and tint came from. */
export interface ExclusiveItemArt extends ExclusiveItemLook {
    /** The item's name, as `EXCLUSIVE_ITEMS_TABLE` spells it. */
    readonly name: string;
    readonly look: ExclusiveItemLookId;
    /** True for this game's additions (the Fairy family), whose art EoS has no row for. */
    readonly addition: boolean;
}

function isLookId(id: string): id is ExclusiveItemLookId {
    return Object.hasOwn(EXCLUSIVE_ITEM_LOOKS, id);
}

function artFor(item: EosExclusiveItem): ExclusiveItemArt {
    const { name } = item;
    const addition = item.addition !== undefined;
    const sprite = EOS_EXCLUSIVE_ITEM_SPRITES[name];
    const look = addition ? EXCLUSIVE_ITEM_ADDITION_LOOKS[name] : sprite && `${sprite[0]}/${sprite[1]}`;
    if (!look || !isLookId(look)) throw new Error(`exclusive item art: no look for ${name}`);
    const art = EXCLUSIVE_ITEM_LOOKS[look];
    return addition
        ? { ...art, name, look, addition, shapeFrom: 'addition', tintFrom: 'addition' }
        : { ...art, name, look, addition };
}

/** Every exclusive item's art, one row per `EXCLUSIVE_ITEMS_TABLE` row, in its order. */
export const EXCLUSIVE_ITEM_ART: readonly ExclusiveItemArt[] = EXCLUSIVE_ITEMS_TABLE.map(artFor);

const ART_BY_NAME = new Map(EXCLUSIVE_ITEM_ART.map(art => [art.name, art]));

/** The CDN key with its folder and extension taken off: an ItemDef's `texture`. */
export function textureOf(key: string): string {
    return key.replace(/^item\//, '').replace(/\.png$/, '');
}

/**
 * The ItemDef `texture` for an exclusive item (`'Silk_Red.None'` for the Red
 * Silk), for whatever builds the registry rows (EX-1). Throws for a name that
 * is not in `EXCLUSIVE_ITEMS_TABLE`.
 */
export function exclusiveItemTexture(eosName: string): string {
    const art = ART_BY_NAME.get(eosName);
    if (!art) throw new Error(`exclusive item art: ${eosName} is not an exclusive item`);
    return textureOf(art.key);
}
