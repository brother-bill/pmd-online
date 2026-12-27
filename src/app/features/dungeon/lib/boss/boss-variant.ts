import { BALANCE } from '../../../../shared/config/balance.config';
import { isLegendarySpecies } from '../../../../shared/lib/pokemon-data/legendary';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data/pmd-generations';
import { floorSeedFrom } from '../../../../shared/lib/util/rng';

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
 *   `BALANCE.shinyBossChance` (`storyBossShiny`) from the run seed under
 *   the run's coat salt when the floor builds, so nothing before the run
 *   can name its coat, an expedition code included (`floor-contents.ts`,
 *   owner 2026-12-10), and a resumed run keeps it (owner 2026-12-19). A legendary or a mythical
 *   story boss rolls `BALANCE.legendaryShinyChance` instead
 *   (`storyBossShinyChance`, owner 2026-12-12).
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
 * A story boss's coat: a pure hash of the run's CONTENTS seed
 * (`DungeonRunService.contentsRunSeed`, the run seed under its coat salt), the
 * floor and the boss's spawn slot, never a gameplay draw, so every party
 * member holding the starter's salt sees the same coat whenever their boss
 * floor builds. Unchanged from the run-seed roll on a run with no salt. The
 * formula is pmd-contracts' `bossCoatRoll` too, and changes only with it
 * (`coat-roll-vectors.spec.ts`).
 *
 * A party member still on a build from before 2026-12-10 rolls the coat off
 * the bare run seed, so for that one boss its screen can show a different
 * coat from a newer starter's. Only the look and the recruit offer differ,
 * never the fight, and a reload onto the new build ends it. Rolling off the
 * bare seed again would put the coat back in the shared code, which is what
 * this function exists to stop.
 */
export function storyBossShiny(
    contentsRunSeed: number,
    floor: number,
    spawnIndex: number,
    odds: number = BALANCE.shinyBossChance,
): boolean {
    return (floorSeedFrom(contentsRunSeed, floor ^ ((spawnIndex + 1) << 16)) >>> 8) / 0x1000000 < odds;
}

/**
 * A story boss's shiny odds, the `odds` its `storyBossShiny` roll takes:
 * `BALANCE.shinyBossChance`, or for a legendary or a mythical the same
 * `BALANCE.legendaryShinyChance` it rolls in the wild (owner, 2026-12-12).
 * The Pit trial and the weekly raid never roll (`bossAlwaysShiny`).
 */
export function storyBossShinyChance(species: string): number {
    return isLegendarySpecies(species) ? BALANCE.legendaryShinyChance : BALANCE.shinyBossChance;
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
