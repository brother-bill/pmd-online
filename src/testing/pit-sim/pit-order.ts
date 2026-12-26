/**
 * What-if orders of the Pit's dungeons, and the ways to keep a floor as hard
 * as its number whichever dungeon stands on it (doc 106). For `PitRunSim`
 * alone: nothing in the game reads this file, and today's order is
 * `pitSegmentDef`.
 *
 * Levels, EXP rules, item bands and shops already read the floor number in the
 * Pit, never the dungeon. What is left of a dungeon's own strength is the base
 * stats of who lives there, so that is what a `PitLeveling` works on. The
 * strength of a floor and of a guardian are the game's own (`pit-strength.ts`).
 */
import { DUNGEON_REGISTRY, type DungeonDef, type SpawnEntry } from '../../app/shared/config/dungeon-registry';
import { mulberry32 } from '@singularity/pmd-contracts';
import { PIT_BOSS_INTERVAL, PIT_SEGMENT_FLOORS, pitFloorInBand, pitSegmentDef } from '../../app/shared/config/pit-config';
import { DUNGEON_SPAWN_TABLES } from '../../app/features/dungeon/config/dungeon-spawn-tables.generated';
import { baseStatTotal, pitGuardianStrength, pitWildStrength } from '../../app/features/dungeon/lib/pit-strength';
import type { FoeStrength } from '../../app/features/dungeon/lib/turn-system/entity-types';
import { pmdGenerations } from '../../app/shared/lib/pokemon-data';
import { mixSeed } from '../../app/shared/lib/util/rng';

/** Which dungeon each stretch of five floors wears, a lap of all of them. */
export type PitOrder = readonly DungeonDef[];

/**
 * How a floor's foes are brought to the floor's strength:
 * - `level`: their level alone, as the Pit does today.
 * - `stats`: every foe's base stats times one factor a floor, so the floor's
 *   average is the floor's budget. A guardian has a budget of its own.
 * - `stages`: a foe is swapped for the member of its evolution line nearest to
 *   the budget. A guardian has no stages, so it stays as it is.
 * - `both`: the swap, then the factor for what is left.
 */
export type PitLeveling = 'level' | 'stats' | 'stages' | 'both';

export interface PitOrderOptions {
    order: PitOrder;
    leveling: PitLeveling;
    /** Times the budget of a floor's wild Pokémon, for a what-if. */
    wildScale?: (floor: number) => number;
    /** Times the budget of a trial's guardian. */
    bossScale?: number;
    /** Guardians by the measured table (`pitGuardianStrength`), in place of one base stat total for all of them. */
    measuredGuardians?: boolean;
}

/** Today's order, a lap of it. */
export const TODAY: PitOrder = Array.from({ length: DUNGEON_REGISTRY.length }, (_, i) => pitSegmentDef(i * PIT_SEGMENT_FLOORS + 1));

export function dungeonAt(order: PitOrder, floor: number): DungeonDef {
    return order[Math.floor((floor - 1) / PIT_SEGMENT_FLOORS) % order.length]!;
}

/** Does this stretch (0-based) end on a trial? */
export function isTrialStretch(stretch: number): boolean {
    return ((stretch + 1) * PIT_SEGMENT_FLOORS) % PIT_BOSS_INTERVAL === 0;
}

/**
 * The dungeons where a strong team falls far more often than the wild
 * Pokémon's strength says (doc 106 §3.4): Ghosts, Levitate and Shedinja, which
 * many teams can hardly hurt. Weaker foes do not cure it (a fifth off their
 * base stats and they fell nearly as often), so the guard is where they stand.
 */
export const WALLS: ReadonlySet<string> = new Set([
    'dark-wasteland', 'spacial-cliffs', 'buried-relic', 'temporal-tower', 'dusk-forest', 'dark-hill', 'barren-valley', 'concealed-ruins',
]);

export interface PitOrderRules {
    /** Down to this floor no stretch wears one of `WALLS`. */
    wallsBelow?: number;
}

/**
 * All 104 dungeons in an order drawn from `seed`: a full shuffle, then a swap
 * for each stretch that holds one it may not. A dungeon whose guardian is a
 * pack (Bidoof, Meltan) never stands on a trial's stretch: its prize could not
 * be one Pokémon.
 */
export function drawOrder(seed: number, rules: PitOrderRules = {}): PitOrder {
    const draw = mulberry32(mixSeed(seed, 0x0d6e4));
    const order = [...DUNGEON_REGISTRY];
    for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(draw() * (i + 1));
        [order[i], order[j]] = [order[j]!, order[i]!];
    }
    const fits = (def: DungeonDef, stretch: number) =>
        !(isTrialStretch(stretch) && (def.boss.count ?? 1) > 1) &&
        !(stretch * PIT_SEGMENT_FLOORS < (rules.wallsBelow ?? 0) && WALLS.has(def.id));
    for (let i = 0; i < order.length; i++) {
        while (!fits(order[i]!, i)) {
            const j = Math.floor(draw() * order.length);
            if (fits(order[j]!, i) && fits(order[i]!, j)) [order[i], order[j]] = [order[j]!, order[i]!];
        }
    }
    return order;
}

/** The base stat total of a trial's guardian: Lugia's and Rayquaza's, today's first two. */
const BOSS_BUDGET = 680;

const GEN = pmdGenerations.get(9);

/** Every species of `species`' evolution line that can be reached from it, itself included. */
function lineOf(species: string): string[] {
    const start = GEN.species.get(species);
    if (!start) return [species];
    const line = new Set<string>([start.name]);
    let below = start;
    while (below.prevo) {
        const prevo = GEN.species.get(below.prevo);
        if (!prevo || line.has(prevo.name)) break;
        line.add(prevo.name);
        below = prevo;
    }
    const above = [...(start.evos ?? [])];
    while (above.length > 0) {
        const evo = GEN.species.get(above.pop()!);
        if (!evo || line.has(evo.name)) continue;
        line.add(evo.name);
        above.push(...(evo.evos ?? []));
    }
    return [...line];
}

/** The member of `species`' line whose base stats are nearest to `budget`. */
export function stageFor(species: string, budget: number): string {
    const far = (name: string) => Math.abs(baseStatTotal(name) - budget);
    return lineOf(species).reduce((best, name) => (far(name) < far(best) ? name : best), species);
}

/** The pool of a dungeon on `floor`, as the Pit lays its bands. */
export function pitPool(def: DungeonDef, floor: number): SpawnEntry[] {
    return (DUNGEON_SPAWN_TABLES[def.id] ?? []).filter(entry => pitFloorInBand(floor, entry.floors, def.floors));
}

/** Nothing changed: a foe as its species and level make it. */
const AS_IT_IS: FoeStrength = { stats: 1, exp: 1 };

export function wildFit(options: PitOrderOptions, floor: number, pool: readonly SpawnEntry[]): FoeStrength {
    if (options.leveling !== 'stats' && options.leveling !== 'both') return AS_IT_IS;
    const { stats, exp } = pitWildStrength(floor, pool) ?? AS_IT_IS;
    return { stats: stats * (options.wildScale?.(floor) ?? 1), exp };
}

export function bossFit(options: PitOrderOptions, def: DungeonDef, floor: number): number {
    if (options.leveling !== 'stats' && options.leveling !== 'both') return 1;
    const measured = options.measuredGuardians ? pitGuardianStrength(def.id, floor) : undefined;
    return (measured?.stats ?? BOSS_BUDGET / baseStatTotal(def.boss.species)) * (options.bossScale ?? 1);
}
