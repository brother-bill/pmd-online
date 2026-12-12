import type { ExclusiveEffect, ExclusiveType } from './exclusive-effects';

/**
 * One Explorers of Sky exclusive item, as the source table records it (doc 88
 * §2). `eos-exclusive-items.generated.ts` holds every row; nothing writes one
 * by hand.
 */
export interface EosExclusiveItem {
    /** The item's id in the EoS ROM's item table; null where the source gives none. */
    romId: number | null;
    /** English name, as EoS spells it. Unique: the table's key. */
    name: string;
    /** Rarity, derived from how the item is obtained (doc 88 §2.3). */
    stars: 1 | 2 | 3;
    /**
     * The wiki's own rarity, kept only where it disagrees with `stars`. Each
     * one is listed in the audit; `stars` follows the swap rule because the
     * swap rule is the game's.
     */
    sourceRarity?: number;
    group: ExclusiveGroup;
    /**
     * The family the item belongs to: `type:Grass` for a type item, else the
     * species EoS names in the item's "Item for" line (`Scizor`, `Bulbasaur`).
     */
    family: string;
    /**
     * Who it helps. A type item helps every party Pokémon of the type, dual
     * types included. A species item helps the listed species, EoS's
     * spelling (formes in parentheses). An egg item helps only the hatched
     * Pokémon itself (doc 88 §2.4), and lists that species.
     */
    appliesTo: { type: ExclusiveType } | { species: readonly string[] };
    effect: ExclusiveEffect;
    /** Every way EoS gives it, in the source's order. */
    sources: readonly ExclusiveSource[];
    /**
     * Present only on a row this game adds where EoS has nothing to copy
     * (owner 2026-12-12: "use mainline Pokémon when EoS lacks them"), and
     * says what it stands on. The generated table never carries one; the
     * additions are `EXCLUSIVE_ITEM_ADDITIONS` (doc 88 §2.5).
     */
    addition?: string;
}

/**
 * - `type`: the four-tier type families (Silk, Dust, Gem, Globe);
 * - `species`: a Pokémon line's items, including the single 3★ items that
 *   any five exclusive items buy;
 * - `legend`: one 3★ item per legendary, at a fixed floor;
 * - `egg`: an item that may come with a hatched baby Pokémon.
 */
export type ExclusiveGroup = 'type' | 'species' | 'legend' | 'egg';

export type ExclusiveSource =
    /** A Key opens the floor's locked chamber, which holds it (Silks, legends). */
    | { kind: 'locked-chamber'; dungeon: string; floor: string }
    /** A "???" reward on a job of `minDifficulty` stars or more (Dusts). */
    | { kind: 'job-reward'; minDifficulty: number }
    /** Found in a Treasure Box (appraised; dropped by foes). */
    | { kind: 'treasure-box' }
    /** Croagunk's Swap Shop: these named items in, this one out. */
    | { kind: 'swap'; inputs: readonly string[] }
    /** Croagunk's Swap Shop: any `count` exclusive items in. */
    | { kind: 'swap-any'; count: number }
    /** Sometimes comes with this species when it hatches from an Egg. */
    | { kind: 'egg'; species: string }
    /** Given in a Special Episode. */
    | { kind: 'special-episode'; episode: string };
