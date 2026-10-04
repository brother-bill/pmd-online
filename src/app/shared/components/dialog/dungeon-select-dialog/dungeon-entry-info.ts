import type { TypeName } from '@pkmn/data';
import type { DungeonDef } from '../../../config/dungeon-registry';
import { recommendedLevel } from '../../../config/dungeon-registry';
import { RAID_DUNGEON_LEVEL } from '../../../config/raid-config';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { previewLevelSync } from '../../../lib/dungeon/dojo/level-sync';
import { firstClearLevelCap } from '../../../lib/dungeon/progression/first-clear-cap';
import { pmdGenerations } from '../../../lib/pokemon-data/pmd-generations';
import { getPMDSpecies } from '../../../lib/pokemon-data/pmd-species-adapter';
import { calcPMDTypeEffectiveness } from '../../../lib/pokemon-data/pmd-type-effectiveness';

/**
 * The facts the gate's info pane states before anything is entered — the
 * data half of the two-step entry (player feedback, 2026-09-24: "with the
 * new dungeon menu you can't check the level, and you can misclick and
 * accidentally send your team into a level that's too strong").
 *
 * DOM-free and translation-free, so the numbers can be pinned by a spec
 * without a component. Every number comes from a registry or config
 * function; nothing here is a literal.
 */

/**
 * The level a run is "recommended for": the dungeon level, which is the
 * enemy level on its FIRST floor. The floors then ramp to DL+4 and the boss
 * stands at DL+5 (`enemyLevelForFloor`, `bossLevel`), so a team at the
 * recommended level meets its equals at the door and something above it at
 * the end — which is the curve doc 02 §3 was tuned to.
 *
 * The raid uses the same rule on its own curve: `RAID_DUNGEON_LEVEL`, which
 * is `raidEnemyLevel(1)`.
 */
export function recommendedLevelFor(def: DungeonDef): number {
    return recommendedLevel(def.index);
}

export function raidRecommendedLevel(): number {
    return RAID_DUNGEON_LEVEL;
}

/** The first-clear cap as the gate states it (doc 02 §3.1). */
export interface FirstClearCapPreview {
    /** The level every member above it enters at — the recommended level. */
    readonly level: number;
    /** The members it touches, in party order, with their own levels. */
    readonly affected: readonly { readonly species: string; readonly ownLevel: number }[];
}

/**
 * What the first-clear cap will do to this party in this dungeon, or null
 * when there is no cap (the dungeon has been cleared). The cap itself and
 * who it touches come from the same functions the dungeon scene builds its
 * entrants with, so the pane cannot promise a rule the run then breaks.
 */
export function firstClearCapPreview(
    def: DungeonDef,
    cleared: boolean,
    party: readonly PmdRosterEntry[],
): FirstClearCapPreview | null {
    const level = firstClearLevelCap(def, { kind: 'expedition', cleared });
    if (level === null) return null;
    const affected = previewLevelSync(party, level)
        .filter(row => row.levelSynced)
        .map(row => ({ species: row.species, ownLevel: row.ownLevel }));
    return { level, affected };
}

/**
 * The same preview for an ONLINE party, from the gate of the member who
 * would start the run (owner, 2026-10-05). The starter is the host, and a
 * host who has not cleared the dungeon caps everyone who enters with them —
 * a teammate who HAS cleared it included — so `cleared` is the viewer's own
 * record and every entrant is measured against the one cap. A host who has
 * cleared it leaves each teammate to their own record, which this client
 * cannot read: null, and the pane states plain levels as it always did.
 */
export function partyFirstClearCapPreview(
    def: DungeonDef,
    cleared: boolean,
    entrants: readonly { readonly species: string; readonly level: number }[],
): FirstClearCapPreview | null {
    const level = firstClearLevelCap(def, { kind: 'expedition', cleared });
    if (level === null) return null;
    const affected = entrants
        .filter(entrant => entrant.level > level)
        .map(entrant => ({ species: entrant.species, ownLevel: entrant.level }));
    return { level, affected };
}

/**
 * The team's strongest member — what the under-level warning compares.
 * The HIGHEST level, not the average: a carried low-level ally is the whole
 * point of a mixed party, and warning a Lv 40 leader off a Lv 30 dungeon
 * because their partner is Lv 8 would train players to ignore the warning.
 * Null for no team at all (the pane says "no party" instead).
 */
export function teamTopLevel(levels: readonly number[]): number | null {
    return levels.length === 0 ? null : Math.max(...levels);
}

/** Under-levelled: the strongest member is below the recommended level. */
export function isUnderLevel(teamTop: number | null, recommended: number | null): boolean {
    return teamTop !== null && recommended !== null && teamTop < recommended;
}

export interface BossMatchup {
    /** The boss's own types, as the dex names them. */
    readonly types: readonly string[];
    /**
     * Attack types that land super-effectively on it under PMD's own
     * multipliers (`calcPMDTypeEffectiveness`) — so Ground on Ho-Oh is NOT
     * here: mainline's immunity is PMD's 0.5x, and 1.4 x 0.5 is resisted.
     * Strongest first, then by name.
     */
    readonly weakTo: readonly string[];
}

/**
 * A boss's types and weaknesses, or null when the dex does not know the
 * species — the pane then omits the lines rather than guessing.
 */
export function bossMatchup(species: string): BossMatchup | null {
    const info = getPMDSpecies(species);
    if (!info || info.types.length === 0) return null;
    const gen = pmdGenerations.get(9);
    const weakTo: { name: string; factor: number }[] = [];
    for (const type of gen.types) {
        // The chart's placeholder rows are not attack types anyone uses.
        if (type.name === '???' || type.name === 'Stellar') continue;
        const factor = calcPMDTypeEffectiveness(type.name as TypeName, [...info.types], gen);
        if (factor > 1) weakTo.push({ name: type.name, factor });
    }
    weakTo.sort((a, b) => b.factor - a.factor || a.name.localeCompare(b.name));
    return { types: [...info.types], weakTo: weakTo.map(entry => entry.name) };
}
