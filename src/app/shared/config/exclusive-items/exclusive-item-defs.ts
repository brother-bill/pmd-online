import { exclusiveItemTexture } from '../exclusive-item-art.config';
import type { ExclusiveEffect, ExclusiveEffectKind } from './exclusive-effects';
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
 * The effect kinds whose items have registry rows: EX-1's ten (doc 88 §8:
 * the `exists` kinds), then each `adapt` and `new` kind as its ticket wires
 * it, its items' rows landing with it (EX-6a: the six after the blank line;
 * EX-3a, the type families' Gems and Globes: the three after the next;
 * EX-6b: the one after; EX-6c, the chances and reactions on a hit: the next
 * eleven; EX-4c, five egg items: the one after; EX-6d, recovery and the floor
 * kinds: the next four; EX-6e, PP, floor entry, water and eating: the next
 * six; EX-6f, the combat path: the next seven; EX-6g, Exp., Poké and a type: the
 * last three).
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

    'weatherDamageImmunity',
    'weatherStatusImmunity',
    'pierceScreens',
    'damageTakenScale',
    'damageDealtScale',
    'physicalCounter',

    'weatherSpeed',
    'weatherStatusGuard',
    'typeGuard',

    'counterStatus',

    'typeMatchupUp',
    'xpOnDamage',
    'thrownBounce',
    'thrownGuard',
    'endureChance',
    'lowHpWarp',
    'attackerSlow',
    'invisibleWhenHit',
    'speedUpWhenHit',
    'statusReflect',
    'moveReflect',

    'boxDropUp',
    'regenScale',
    'pickupUp',
    'hiddenStairsUp',
    'kecleonShopUp',

    'ppBoost',
    'berryHeal',
    'floorFullHeal',
    'waterRegen',
    'floorPpRestore',
    'waterCure',

    'explosionGuard',
    'ppOnDamage',
    'drainFull',
    'longToss',
    'allyPassThrough',
    'absorbTeamPoison',
    'statMovesShareParty',

    'xpScale',
    'pokeDropUp',
    'typeShiftResist',
]);

/** An effect the source names without the number it needs. */
function lacksNumber(effect: ExclusiveEffect): boolean {
    return effect.kind === 'xpScale' && effect.scalar === null;
}

/** An item's shape: the last word of its name. */
function shapeOf(name: string): string {
    return name.split(/[\s-]+/).pop() ?? '';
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
        // EoS's own look from the art table (doc 88 §8 EX-7), the one the
        // bag, storage and the floor draw (`exclusive-item-art.spec.ts`).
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
 * 2026-12-19: EoS's 627 and the Fairy family's Pixie Silk and Fairy Dust;
 * 667 since EX-6a, 2026-12-21, added its six kinds' 38; 724 since EX-3a,
 * 2026-12-22, added its three kinds' 57, the Fairy Gem and the Pixie Globe
 * among them; 782 since EX-6b, 2026-12-22, added the 58 `counterStatus`; 817
 * since EX-6c, 2026-12-22, added its eleven kinds' 35; 822 since EX-4c,
 * 2026-12-22, added the five `boxDropUp` egg items; 842 since EX-6d,
 * 2026-12-22, added its four kinds' 20; 865 since EX-6e, 2026-12-22, added
 * its six kinds' 23; 899 since EX-6f, 2026-12-22, added its seven kinds'
 * 34; 909 since EX-6g, 2026-12-22, added its three kinds' 10).
 *
 * Evolve Charm has none: the source gives its `xpScale` no number, and what
 * it does is still open (doc 88 §11.2).
 */
export const EXCLUSIVE_ITEM_DEFS: readonly ExclusiveItemRow[] = EXCLUSIVE_ITEMS_TABLE.filter(row =>
    EXCLUSIVE_ROW_KINDS.has(row.effect.kind) && !lacksNumber(row.effect),
).map(exclusiveItemDef);
