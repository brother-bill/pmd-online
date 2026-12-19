import type { ExclusiveEffectKind } from './exclusive-effects';
import { EXCLUSIVE_ITEMS_TABLE } from './exclusive-item-additions';
import { exclusiveItemId } from './exclusive-item-id';
import type { EosExclusiveItem } from './exclusive-item-source';

/**
 * The registry rows of Explorers of Sky's exclusive items (doc 88 §3, §6,
 * §8 EX-1a). Each is built from its source row, so the row's `exclusive`
 * facts are the source's by construction and the fidelity spec holds them
 * there. A row does nothing until the engine reads its effect's kind from
 * the bag (`EXCLUSIVE_EFFECT_KINDS_WIRED`); until then the item is counted
 * as not built (`exclusive-items-status.ts`).
 */

/**
 * The effect kinds EX-1 wires (doc 88 §8: the `exists` kinds), whose items
 * get registry rows now. EX-6 adds the `adapt` and `new` kinds, and with
 * them their items' rows.
 */
export const EXCLUSIVE_ROW_KINDS: ReadonlySet<ExclusiveEffectKind> = new Set<ExclusiveEffectKind>([
    'statBoost',
    'typeAbsorb',
    'maxHpBoost',
    'statusImmunity',
    'weatherEvasion',
    'critImmunity',
    'weatherDoubleStrike',
    'extraPpCost',
    'ppSaver',
    'statDropImmunity',
]);

/**
 * A bag icon per item shape, the last word of its name (`Grass Silk` →
 * Silk, `Tyro-Card` → Card): an existing CDN item texture each, until EX-7
 * draws an icon per shape tinted per type. `scripts/audit-item-assets.ts`
 * reads this block by name and HEAD-checks every texture in it.
 */
const EXCLUSIVE_SHAPE_TEXTURE: Readonly<Record<string, string>> = {
    Silk: 'Silk_White.None',
    Dust: 'Ore_White.None',
    Gem: 'Crystal_Red.None',
    Globe: 'Pearl.None',
    Card: 'Tag_White.None',
    Tag: 'Tag_White.None',
    Seal: 'Tag_Purple.None',
    Charm: 'Tag_Purple.None',
    Bow: 'Bow_Red.None',
    Collar: 'Bow_Purple.None',
    Scarf: 'Scarf_Red.None',
    Ruff: 'Scarf_Purple.None',
    Tie: 'Scarf_Blue.None',
    Claw: 'Claw_White.None',
    Horn: 'Claw_Gray.None',
    Fang: 'Fang_White.None',
    Tooth: 'Fang_LightBlue.None',
    Torc: 'Band_Gray.None',
    Ring: 'Band_Gray.None',
    Band: 'Band_Tan.None',
    Bangle: 'Band_Green.None',
    Armlet: 'Band_Pink.None',
    Sash: 'Belt_White.None',
    Belt: 'Belt_Black.None',
    Cape: 'Cape_Red.None',
    Robe: 'Cape_Gray.None',
    Guard: 'Cape_Orange.None',
    Veil: 'Silk_Silver.None',
    Hat: 'Crown_Yellow.None',
    Crown: 'Crown_Yellow.None',
    // Not Crown_Gray: the No-Slip Cap wears that icon alone (doc 06 §3.12).
    Helmet: 'Crown_Yellow.None',
    Mask: 'Mask_Gold.None',
    Rock: 'Rock_Gray.None',
    Pebble: 'Rock_Brown.None',
    Mud: 'Rock_Brown.None',
    Ore: 'Ore_Blue.None',
    Jewel: 'Crystal_Yellow.None',
    Crest: 'Crystal_Yellow.None',
    Beam: 'Crystal_Yellow.None',
    Coin: 'Crystal_Yellow.None',
    Dew: 'Crystal_Blue.None',
    Sweat: 'Crystal_Blue.None',
    Foam: 'Pearl.None',
    Brooch: 'Crystal_Red.None',
    Heart: 'Heart_Pink.None',
    Song: 'Heart_Pink.None',
    Tail: 'Scale_Green.None',
    Wing: 'Scale_LightBlue.None',
    Hair: 'Thorn_Yellow.None',
    Thorn: 'Thorn_Yellow.None',
    Leaf: 'Herb_Green.None',
    Twig: 'Herb_Green.None',
    Shoot: 'Herb_Green.None',
    Gasp: 'Herb_Blue.None',
    Seed: 'Seed_Green.None',
    Glasses: 'Specs_DarkBlue.None',
    Sunglasses: 'Specs_DarkBlue.None',
    Goggles: 'Specs_DarkBlue.None',
    Specs: 'Specs_DarkBlue.None',
    /** Any shape not named above. */
    '': 'Tag_White.None',
};

/** An item's shape: the last word of its name. */
function shapeOf(name: string): string {
    return name.split(/[\s-]+/).pop() ?? '';
}

/** The bag icon of the item named `name`, by its shape. */
export function exclusiveItemTexture(name: string): string {
    return EXCLUSIVE_SHAPE_TEXTURE[shapeOf(name)] ?? EXCLUSIVE_SHAPE_TEXTURE[''];
}

/**
 * Shapes named in the plural, which the log calls "some" ("some
 * Sunglasses"): the spelling alone reads as "a" (`indefinite-item.spec.ts`).
 */
const PLURAL_SHAPES: ReadonlySet<string> = new Set(['Glasses', 'Sunglasses', 'Goggles', 'Specs']);

/**
 * An exclusive item's registry row: the `ItemDef` fields it sets, spelled
 * out here so this file needs nothing from `item-registry.ts`, which
 * imports it (the splice into `ITEM_REGISTRY` checks it is an `ItemDef`).
 */
export interface ExclusiveItemRow {
    readonly id: string;
    readonly name: string;
    readonly article?: 'some';
    readonly category: 'exclusive';
    readonly texture: string;
    readonly buyPrice: 0;
    readonly sellPrice: 0;
    readonly effect: { readonly kind: 'exclusive' };
    readonly exclusive: { readonly eosName: string } & Pick<EosExclusiveItem, 'stars' | 'appliesTo' | 'effect'>;
    readonly shopWeight: 0;
    readonly stallWeight: 0;
    readonly stackable: false;
    readonly vaultEligible: false;
}

/**
 * The registry row of one source item (doc 88 §3, §6): category and effect
 * `exclusive`, its facts copied from the row (the same objects, not copies),
 * worth nothing to a counter (`buyPrice`/`sellPrice` 0), on no shelf, stall
 * or floor (`shopWeight`/`stallWeight` 0, no `floorLoot`), one copy per bag
 * slot (not `stackable`) and never vault-eligible, so never sent by Post
 * Vault or listed (doc 88 §9 Q5).
 */
export function exclusiveItemDef(row: EosExclusiveItem): ExclusiveItemRow {
    return {
        id: exclusiveItemId(row.name),
        name: row.name,
        ...(PLURAL_SHAPES.has(shapeOf(row.name)) ? { article: 'some' } : {}),
        category: 'exclusive',
        texture: exclusiveItemTexture(row.name),
        buyPrice: 0,
        sellPrice: 0,
        effect: { kind: 'exclusive' },
        exclusive: { eosName: row.name, stars: row.stars, appliesTo: row.appliesTo, effect: row.effect },
        shopWeight: 0,
        stallWeight: 0,
        stackable: false,
        vaultEligible: false,
    };
}

/**
 * Every exclusive item with a registry row: the source rows whose effect
 * kind is in `EXCLUSIVE_ROW_KINDS`, in the source table's order (629 on
 * 2026-12-19: EoS's 627 and the Fairy family's Pixie Silk and Fairy Dust).
 */
export const EXCLUSIVE_ITEM_DEFS: readonly ExclusiveItemRow[] = EXCLUSIVE_ITEMS_TABLE.filter(row =>
    EXCLUSIVE_ROW_KINDS.has(row.effect.kind),
).map(exclusiveItemDef);
