import { isLegendarySpecies } from '../../../../shared/lib/pokemon-data/legendary';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data/pmd-generations';

/**
 * Which variant a boss spawns as: its forme and its coat, stated once so the
 * Set Out gate's label and the boss floor's spawn cannot disagree (owner,
 * 2026-11-04: "the Arceus raid doesn't specify which type of arceus the
 * players would be seeing").
 *
 * - **Forme.** `BossFloor` spawns a boss from its species NAME:
 *   `createEntityStats(species)` reads that name's types, and
 *   `getPMDSpriteInfo(species)` its dex sprite, which is the base forme's
 *   art. So the forme is the one that name resolves to in the dex, and
 *   `bossForme` reads exactly that entry.
 * - **Coat.** A Pit trial and the weekly raid always guard a shiny
 *   (`bossAlwaysShiny`, which `BossFloor` calls). A story boss rolls
 *   `BALANCE.shinyBossChance` from the run seed when the floor builds, so
 *   nothing before the run can name its coat, unless it is a legendary or
 *   a mythical, which never rolls (`bossMayRollShiny`).
 */

/** The run modes whose boss is shiny without a roll. */
export interface BossCoatContext {
    readonly isPit: boolean;
    readonly isRaid: boolean;
}

/** A Pit trial's legendary is its guaranteed prize, and the raid's IS the shiny. */
export function bossAlwaysShiny(ctx: BossCoatContext): boolean {
    return ctx.isPit || ctx.isRaid;
}

/**
 * Whether a story boss of this species rolls for a shiny coat at all: never
 * a legendary or a mythical (owner, 2026-12-10). A shiny legendary comes
 * from a Pit trial or the weekly raid (`bossAlwaysShiny`), not from a
 * regular dungeon's boss floor, where a later visit could recruit it.
 */
export function bossMayRollShiny(species: string): boolean {
    return !isLegendarySpecies(species);
}

/**
 * A boss species' forme, when the dex names one and the species has others
 * to tell it from: `type` for a species whose formes are its types (Arceus,
 * Silvally: base Arceus is the Normal type), `forme` otherwise (Giratina's
 * Altered, Deoxys's Normal). Null for a species with a single forme, or
 * whose default forme has no name of its own (Kyurem, Dialga).
 */
export type BossForme = { readonly kind: 'type'; readonly type: string } | { readonly kind: 'forme'; readonly forme: string };

export function bossForme(species: string): BossForme | null {
    const gen = pmdGenerations.get(9);
    const entry = gen.species.get(species);
    if (!entry) return null;
    const name = entry.forme || entry.baseForme;
    if (!name) return null;
    const base = gen.species.get(entry.baseSpecies) ?? entry;
    const others = (base.otherFormes ?? []).map(other => other.slice(base.name.length + 1));
    if (others.length === 0) return null;
    const types = new Set<string>([...gen.types].map(type => type.name));
    const byType = [base.baseForme, ...others].every(forme => types.has(forme));
    return byType ? { kind: 'type', type: name } : { kind: 'forme', forme: name };
}
