import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data';
import { isLegendarySpecies } from '../../../shared/lib/pokemon-data/legendary';
import { bossDropItem } from '../../../shared/lib/rank/rank-engine';
import { mixSeed } from '../../../shared/lib/util/rng';
import { storyBossShiny } from './boss/boss-variant';
import { bossRecruitChance, bossRecruitRoll, type RecruitModifiers } from './progression/recruitment';

/**
 * Who guards the stairs on every tenth floor of the Pit and what it gives
 * (doc 103 §2). Which floors those are is `isPitMiniBossFloor`, the arena is
 * `buildPitMiniArena`, and standing it up, its fall and the shut stairs are
 * `scenes/pit-mini-boss.ts`.
 *
 * Every answer is a pure function of the run's seeds and the floor number, off
 * streams of their own, so a whole party meets the same one, a reload meets it
 * again, and no other roll of the floor moves.
 */

const SPECIES_SALT = 0x3b05510;
const ITEM_SALT = 0x17e3b05;

const ID_PREFIX = 'boss-pit-mini-';

/**
 * Its entity id: `boss-` is a replicated enemy prefix
 * (`REPLICATED_ENEMY_ID_PREFIXES`), and the floor's one id is the same on every
 * client.
 */
export function pitMiniBossId(floor: number): string {
    return `${ID_PREFIX}${floor}`;
}

export function isPitMiniBossId(entityId: string): boolean {
    return entityId.startsWith(ID_PREFIX);
}

function baseStatTotal(species: string): number {
    const stats = getPMDSpecies(species)?.baseStats;
    return stats ? Object.values(stats).reduce((sum, value) => sum + value, 0) : 0;
}

/**
 * One of the strongest wild Pokémon of the floor by base stats
 * (`BALANCE.pitMiniBoss.strongest` of them), never a legendary, and the run's
 * seed picks which. `pool` is the floor's own species in any order. Null when
 * the floor has none to give, and then nobody guards it.
 */
export function pitMiniBossSpecies(runSeed: number, floor: number, pool: readonly string[]): string | null {
    const strongest = [...new Set(pool)]
        .filter(species => !isLegendarySpecies(species))
        .map(species => ({ species, total: baseStatTotal(species) }))
        .sort((a, b) => b.total - a.total || (a.species < b.species ? -1 : 1))
        .slice(0, BALANCE.pitMiniBoss.strongest);
    if (strongest.length === 0) return null;
    const draw = mulberry32(mixSeed(mixSeed(runSeed, SPECIES_SALT), floor));
    return strongest[Math.floor(draw() * strongest.length)].species;
}

/** Its max-HP multiplier: `extraMembers` is every body beyond one player alone (`bossCrowd`), as a trial's is. */
export function pitMiniBossHpScale(extraMembers: number): number {
    return BALANCE.pitMiniBoss.hpMultiplier + BALANCE.pitMiniBoss.hpPerExtraMember * extraMembers;
}

/** The seeds of one visit to the Pit: a resume keeps both, and a new run rolls a new `coatSalt` even on a seed played before. */
export interface PitVisitSeeds {
    runSeed: number;
    coatSalt: number;
}

/** Does it wear the shiny coat? As often as any wild Pokémon, and the same on every client and every resume. */
export function pitMiniBossShiny({ runSeed, coatSalt }: PitVisitSeeds, floor: number): boolean {
    return storyBossShiny(mixSeed(runSeed, coatSalt), floor, 0, BALANCE.shinySpawnChance);
}

/**
 * Does it ask to join (doc 103 §2.3)? A story boss's roll on a revisit
 * (`bossRecruitChance`: 20%, up to 40% with rank and the leader's held item),
 * one a floor and shared by the whole party; a shiny one always asks.
 */
export function pitMiniBossAsks({ runSeed, coatSalt }: PitVisitSeeds, floor: number, mods: RecruitModifiers): boolean {
    return pitMiniBossShiny({ runSeed, coatSalt }, floor)
        || bossRecruitRoll(mixSeed(runSeed, coatSalt), pitMiniBossId(floor)) < bossRecruitChance(mods);
}

/**
 * What each player on the floor gets for it: `rolls` draws from a revisited
 * story boss's pool (`bossDropItem`, no Reviver Seed) at the floor's dungeon
 * level, two of one item as one stack. Off the visit's coat salt, which a
 * resume keeps and a new run rolls: a reload before the fight ends meets the
 * same items again.
 */
export function pitMiniBossItems(
    run: PitVisitSeeds,
    floor: number,
    dungeonLevel: number,
    rolls: number = BALANCE.pitMiniBoss.items,
): { itemId: string; qty: number }[] {
    const draw = mulberry32(mixSeed(mixSeed(mixSeed(run.runSeed, run.coatSalt), ITEM_SALT), floor));
    const items = new Map<string, number>();
    for (let i = 0; i < rolls; i++) {
        const { itemId, qty } = bossDropItem(dungeonLevel, draw(), false);
        items.set(itemId, (items.get(itemId) ?? 0) + qty);
    }
    return [...items].map(([itemId, qty]) => ({ itemId, qty }));
}
