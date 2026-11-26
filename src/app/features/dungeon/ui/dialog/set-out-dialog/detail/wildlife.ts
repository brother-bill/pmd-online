import { dungeonNameById, getDungeonById } from '../../../../../../shared/config/dungeon-registry';
import {
    WILD_TIERS,
    speciesInTier,
    wildlifeTiers,
    type WildTier,
    type WildlifeEntry,
} from '../../../../lib/wildlife/wildlife-tiers';
import type { DungeonSpawnTables } from '../../../../services/dungeon-spawn-tables.service';
import type { GateTranslate } from '../../dungeon-select-dialog/gate-rows';

/**
 * The detail pane's Local wildlife section, resolved (doc 69 §4.1, ticket
 * G3): every word decided here, so the reveal rule is specified in one pure
 * function and the component only lays it out.
 *
 * **The reveal rule (owner).** Common and uncommon species always show.
 * Rare and very rare show ONE "?" tile per tier until the local player has
 * cleared the place once (`ProgressService.isCleared`, never a peer's), then
 * every species shows. One tile per tier rather than one per species, so the
 * count is not given away either. A tier with no species is left out.
 *
 * **The Pit** changes its wildlife every five floors, so it gets a sentence
 * instead of a list. **The raid** shows its source dungeon's pool, revealed
 * by that dungeon's own clear.
 *
 * **While the spawn tables load** (they are fetched on demand, #4924) a
 * dungeon or raid gets the heading and a "checking" sentence in the note
 * slot, no tiers. The Pit needs no table, so it answers at once.
 */

/** One tier's row: its species in display order, or a single "?" while hidden. */
export interface GateWildTier {
    readonly tier: WildTier;
    readonly label: string;
    /** Species names, empty while `hidden`. */
    readonly species: readonly string[];
    /** Rare and very rare before the first clear: one "?" tile stands for the tier. */
    readonly hidden: boolean;
    /** The "?" tile's spoken name (and tooltip), '' when not hidden. */
    readonly hiddenLabel: string;
}

export interface GateWildlife {
    /** The dungeon whose table this is: the async faces are keyed on it. */
    readonly key: string;
    readonly heading: string;
    readonly tiers: readonly GateWildTier[];
    /** A sentence in place of (or under) the tiers: the Pit's, the loading line, or the hidden-tier hint. */
    readonly note: string;
}

export type GateWildlifeSource =
    | { readonly kind: 'dungeon'; readonly dungeonId: string; readonly cleared: boolean }
    | { readonly kind: 'raid'; readonly sourceDungeonId: string; readonly cleared: boolean }
    | { readonly kind: 'pit' };

const HIDDEN_TIERS: ReadonlySet<WildTier> = new Set<WildTier>(['rare', 'veryRare']);

const TIER_KEY: Readonly<Record<WildTier, string>> = {
    common: 'set_out.wildlife.tier.common',
    uncommon: 'set_out.wildlife.tier.uncommon',
    rare: 'set_out.wildlife.tier.rare',
    veryRare: 'set_out.wildlife.tier.very_rare',
};

/** The tiers of one table under the reveal rule. Exposed for the spec. */
export function revealTiers(
    t: GateTranslate,
    entries: readonly WildlifeEntry[],
    cleared: boolean,
): GateWildTier[] {
    const out: GateWildTier[] = [];
    for (const tier of WILD_TIERS) {
        const species = speciesInTier(entries, tier);
        if (species.length === 0) continue;
        const label = t(TIER_KEY[tier]);
        const hidden = !cleared && HIDDEN_TIERS.has(tier);
        out.push({
            tier,
            label,
            species: hidden ? [] : species,
            hidden,
            hiddenLabel: hidden ? t('set_out.wildlife.hidden_tile', { tier: label }) : '',
        });
    }
    return out;
}

/**
 * The section for one selected place, or null when there is nothing to show.
 * `tables` is `DungeonSpawnTablesService.tables()`: null while it loads.
 */
export function gateWildlife(
    t: GateTranslate,
    source: GateWildlifeSource,
    tables: DungeonSpawnTables | null,
): GateWildlife | null {
    const heading = t('set_out.wildlife.heading');
    if (source.kind === 'pit') {
        return { key: 'pit', heading, tiers: [], note: t('set_out.wildlife.pit') };
    }
    const dungeonId = source.kind === 'raid' ? source.sourceDungeonId : source.dungeonId;
    if (!getDungeonById(dungeonId)) return null;
    if (!tables) return { key: dungeonId, heading, tiers: [], note: t('set_out.wildlife.loading') };
    const tiers = revealTiers(t, wildlifeTiers(dungeonId, tables), source.cleared);
    if (tiers.length === 0) return null;
    const anyHidden = tiers.some(tier => tier.hidden);
    const note = anyHidden
        ? t('set_out.wildlife.hidden_note')
        : source.kind === 'raid'
          ? t('set_out.wildlife.raid', { dungeon: dungeonNameById(t, dungeonId)! })
          : '';
    return { key: dungeonId, heading, tiers, note };
}

/** Every species whose face the section shows: the async load's input. */
export function visibleWildSpecies(wildlife: GateWildlife | null): string[] {
    return wildlife ? wildlife.tiers.flatMap(tier => tier.species) : [];
}
