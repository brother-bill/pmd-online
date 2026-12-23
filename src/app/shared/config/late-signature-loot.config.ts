/**
 * Signature floor items of our own, for the 30 dungeons from #53 on that no
 * Explorers of Sky list covers (docs/audit/spawn-variety.md §3.2; owner
 * 2026-12-23, #7680). Without them those dungeons had only their theme, and
 * many laid exactly the same pool as each other.
 *
 * Each dungeon has three, `BALANCE.floorLoot.signatureBoost` times as common
 * on every one of its floors, the boost an Explorers of Sky signature item
 * gets. They are picked by hand to suit the dungeon. They live apart from
 * `eos-signature-loot.generated.ts` so that table stays facts from the
 * original game only. No Golden, Joy, Life or Reviver Seed and no vitamin is
 * here (`late-signature-loot.config.spec.ts`).
 *
 * `SIGNATURE_LOOT` is both tables together, the one the floors draw with.
 * Changing a row moves seeded floors (`GENERATOR_VERSION`).
 */
import { EOS_SIGNATURE_LOOT } from './eos-signature-loot.generated';

/** One signature item on a range of one dungeon's floors, from either table. */
export interface SignatureLootRow {
    /** A `DUNGEON_REGISTRY` id. */
    readonly dungeonId: string;
    /** An `ITEM_REGISTRY` id: a non-treasure `floorLoot` row. */
    readonly itemId: string;
    /** First floor of the range (1-based, inclusive). */
    readonly fromFloor: number;
    /** Last floor of the range (inclusive). */
    readonly toFloor: number;
}

/** Our own signature items: a `DUNGEON_REGISTRY` id to its three item ids, in quest order. */
export const LATE_SIGNATURE_ITEMS: Readonly<Record<string, readonly [string, string, string]>> = {
    'deep-sealed-ruin': ['warp_orb', 'heal_seed', 'psychic_gummi'], // #54
    'electric-maze': ['electric_gummi', 'stun_seed', 'quick_seed'], // #56
    'joyous-tower': ['fairy_gummi', 'lum_berry', 'heal_seed'], // #57
    'grass-maze': ['grass_gummi', 'sleep_seed', 'sitrus_berry'], // #58
    'water-maze': ['water_gummi', 'cleanse_orb', 'leppa_berry'], // #59
    'solar-cave': ['luminous_orb', 'fire_gummi', 'eyedrop_seed'], // #62
    'moonlit-courtyard': ['slumber_orb', 'fairy_gummi', 'chesto_berry'], // #63
    'poison-maze': ['pecha_berry', 'poison_gummi', 'vile_seed'], // #64
    'thunderwave-cave': ['cheri_berry', 'electric_gummi', 'totter_seed'], // #67
    'hidden-highland': ['flying_gummi', 'leppa_berry', 'silver_spike'], // #68
    'treeshroud-thicket': ['bug_gummi', 'blinker_seed', 'lum_berry'], // #69
    'murky-cave': ['dark_gummi', 'blinker_seed', 'luminous_orb'], // #70
    'buried-relic-vault': ['steel_gummi', 'golden_thorn', 'petrify_orb'], // #72
    'chasm-cave-depths': ['ground_gummi', 'warp_seed', 'violent_seed'], // #75
    'rock-maze': ['rock_gummi', 'golden_thorn', 'blast_seed'], // #76
    'dark-hill-summit': ['ghost_gummi', 'totter_orb', 'sleep_seed'], // #77
    'northern-range-peak': ['flying_gummi', 'electric_gummi', 'quick_seed'], // #78
    'mt-steel': ['steel_gummi', 'silver_spike', 'violent_seed'], // #79
    'howling-forest': ['fighting_gummi', 'cheri_berry', 'totter_seed'], // #81
    'howling-forest-depths': ['dark_gummi', 'sleep_seed', 'foe_hold_orb'], // #82
    'mystery-jungle-depths': ['poison_gummi', 'grass_gummi', 'stun_seed'], // #86
    'southern-cavern-pit': ['dragon_gummi', 'ground_gummi', 'blast_seed'], // #88
    'snow-path': ['ice_gummi', 'aspear_berry', 'slumber_orb'], // #89
    'ice-maze': ['ice_gummi', 'petrify_orb', 'warp_orb'], // #94
    'desert-region': ['ground_gummi', 'leppa_berry', 'eyedrop_seed'], // #95
    'golden-chamber': ['golden_thorn', 'fire_gummi', 'rawst_berry'], // #96
    'future-temporal-tower': ['quick_seed', 'all_mach_orb', 'steel_gummi'], // #98
    'uproar-forest': ['normal_gummi', 'violent_seed', 'big_apple'], // #102
    'crystal-cave-depths': ['rock_gummi', 'fairy_gummi', 'wonder_orb'], // #103
    'silent-chasm': ['ghost_gummi', 'invisify_orb', 'dark_gummi'], // #104
};

/** `LATE_SIGNATURE_ITEMS` as rows: each covers every floor of its dungeon. */
export const LATE_SIGNATURE_LOOT: readonly SignatureLootRow[] = Object.entries(LATE_SIGNATURE_ITEMS).flatMap(
    ([dungeonId, items]) => items.map(itemId => ({ dungeonId, itemId, fromFloor: 1, toFloor: Infinity })),
);

/** Every signature row a floor draws with: Explorers of Sky's, then ours. No dungeon is in both. */
export const SIGNATURE_LOOT: readonly SignatureLootRow[] = [...EOS_SIGNATURE_LOOT, ...LATE_SIGNATURE_LOOT];
