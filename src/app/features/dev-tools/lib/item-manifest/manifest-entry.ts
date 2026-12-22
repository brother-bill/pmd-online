import type { ManifestKind } from '../../../../shared/config/catalog/releases';

/**
 * The item manifest's shapes (design doc 43 §2.2), apart from the builder
 * so the grant tables and the builder can both name them without importing
 * each other.
 */

/**
 * Where a thing enters a save, coarsely (doc 43 §2.2's list, plus `craft`,
 * which crafting added after the doc, and `reward`, for a grant that answers
 * a deed: a rank-up, a first clear, a story quest, sentry duty).
 */
export type ManifestSourceKind =
    /** Sudowoodo's Wares counter: the day's roll or a fixed shelf. */
    | 'wares'
    /** A Kecleon counter in town (green, purple, mega) or Kecleon Imports at the Post, or Croagunk's Swap Shop, which takes items. */
    | 'shop'
    /** A Kecleon stall on a dungeon floor (ordinary, TM or evolution). */
    | 'stall'
    /** Lying on a dungeon floor, buried, or inside a box Xatu opens. */
    | 'loot'
    /** A prize wall or a milestone: the Play Yard, the café, the dojo, the daily coin flip. */
    | 'prize'
    /** Whiscash Pond: its prize counter or what the line brings up. */
    | 'fishing'
    /** A notice on the board (pmd-contracts' `BOARD_REWARD_POOLS`). */
    | 'board'
    /** Made at a crafting station from a recipe. */
    | 'craft'
    /** A deed's thank-you: a rank, a rescue, a story beat, a mission. */
    | 'reward'
    /** Everyone has it from the start. */
    | 'starter'
    /** Earned from a fact on disk (a belt, a Garden Ledger species, a cleared dungeon). */
    | 'derived'
    /** Declared by hand in `releases.ts`. */
    | 'authored';

/** One place an entry comes from. */
export interface ManifestSource {
    readonly kind: ManifestSourceKind;
    /** Which one, in English words (dev-tools copy): "green Kecleon counter", "Pretty Box". */
    readonly via: string;
}

/**
 * How a thing is owned (doc 43 §2.4): an instance in the bag, a one-off
 * purchase or earn into an owned set, or nothing at all because everyone has
 * it.
 */
export type ManifestOwnership = 'instance' | 'owned-set' | 'free';

/**
 * Whether the art is there (doc 43 §2.2), by the placeholder ledger's own
 * rules (`placeholder-art.ts`):
 *
 * - `none`: real art;
 * - `primitive`: a furniture row with no `baseTexture`, drawn as a labeled
 *   footprint (doc 22 §8);
 * - `absent`: an `objects/` sheet the row names that the manifest does not
 *   list, so the row falls back in silence (a batch-2 swatch strip).
 */
export type ManifestPlaceholder = 'none' | 'primitive' | 'absent';

/** When a thing can be had (doc 43 §3). Only `always` until the calendar (M3) lands. */
export interface ManifestAvailability {
    readonly kind: 'always';
}

export interface ManifestEntry {
    /** `<kind>:<id>`: unique across kinds (an accessory and an item may share an id). */
    readonly key: string;
    readonly id: string;
    readonly kind: ManifestKind;
    /** English name: the registry's own, or the en pack's row for its key. */
    readonly name: string;
    /** The registry's grouping: an item category, a furniture shelf, a swatch section, an accessory slot, an emote kind. */
    readonly group: string;
    /**
     * Where its art comes from, one string each: `item/<texture>` (a bag
     * icon on the CDN), `objects/<key>` (a furniture or swatch sheet),
     * `atlas/<tileset>/<variant>` (a dungeon tileset swatch), `code` (pixels
     * written in an accessory row), `anim/<name>`, `portrait/<emotion>`,
     * `particle/<sheet>` or `glyph/<text>` (an emote).
     */
    readonly art: readonly string[];
    readonly placeholder: ManifestPlaceholder;
    /** Every place it comes from. Empty only for a retired entry; the spec holds that. */
    readonly sources: readonly ManifestSource[];
    readonly ownership: ManifestOwnership;
    readonly availability: ManifestAvailability;
    /** Set from `releases.ts` (doc 43 §2.6), or `'registry'` for an `ItemDef.retired` row. */
    readonly retiredIn?: string;
}
