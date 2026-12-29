/**
 * The Pit's orders for `PitRunSim` (doc 106), on the shipped code: the order
 * of a day is the shared rule's (`pitLapOrder`), and the strength of a floor
 * and of a guardian are the game's own (`pit-strength.ts`). What is here is
 * the what-ifs a run of the game never has: today's levels alone in the order
 * of a day, a day dealt again, and a strength times a number.
 *
 * Nothing in the game reads this file. `pit-order.spec.ts` holds its orders to
 * the ones a run is laid by.
 */
import { PIT_RESHUFFLED_DAYS, pitLapOrder } from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY, getDungeonById, type DungeonDef, type SpawnEntry } from '../../app/shared/config/dungeon-registry';
import { PIT_SEGMENT_FLOORS, pitSegmentDef } from '../../app/shared/config/pit-config';
import { pitGuardianStrength, pitWildStrength } from '../../app/features/dungeon/lib/pit-strength';
import { PIT_STRENGTH } from '../../app/shared/lib/pit-order/pit-order';
import type { FoeStrength } from '../../app/features/dungeon/lib/turn-system/entity-types';

/** The dungeon a floor of the Pit wears. */
export type PitOrder = (floor: number) => DungeonDef;

/** The main quest's order, which every run is on while the switch is off. */
export const TODAY: PitOrder = pitSegmentDef;

/**
 * The order of game day `day`: as the shared rule deals it, its list of days
 * included, or with `again` said, as first dealt (false) or shuffled again
 * (true), whatever the list says. It keeps the laps it has dealt, where
 * `pitFloorDef` shuffles one for every floor it is asked.
 */
export function dayOrder(day: string, again: boolean = PIT_RESHUFFLED_DAYS.includes(day)): PitOrder {
    const laps: DungeonDef[][] = [];
    return floor => {
        const stretch = Math.floor((floor - 1) / PIT_SEGMENT_FLOORS);
        const lap = Math.floor(stretch / DUNGEON_REGISTRY.length);
        if (!laps[lap]) {
            const dungeons = pitLapOrder(day, lap, again ? [day] : []);
            if (!dungeons) throw new Error(`No order for ${day}, lap ${lap}`);
            laps[lap] = dungeons.map(id => getDungeonById(id)!);
        }
        return laps[lap][stretch % DUNGEON_REGISTRY.length]!;
    };
}

/**
 * How a floor's foes are brought to the floor's strength: `level`, by their
 * level alone, as in the main quest's order; `floor`, as the game does it in
 * the order of a day.
 */
export type PitLeveling = 'level' | 'floor';

export interface PitOrderOptions {
    order: PitOrder;
    leveling: PitLeveling;
    /** The strengths the floors have (`PitRunRules.pitStrength`). Absent: a new run's. */
    pitStrength?: number;
    /** Times the strength of a floor's wild Pokémon, for a what-if. */
    wildScale?: (floor: number) => number;
    /** Times the strength of a trial's guardian. On `level` it is the guardian's number itself (`PIT_GUARDIAN_STRENGTH`). */
    bossScale?: number;
}

/** Nothing changed: a foe as its species and level make it. */
const AS_IT_IS: FoeStrength = { stats: 1, exp: 1 };

export function wildFit(options: PitOrderOptions, floor: number, pool: readonly SpawnEntry[]): FoeStrength {
    const { stats, exp } = (options.leveling === 'floor' && pitWildStrength(floor, pool, { pitStrength: options.pitStrength ?? PIT_STRENGTH })) || AS_IT_IS;
    return { stats: stats * (options.wildScale?.(floor) ?? 1), exp };
}

export function bossFit(options: PitOrderOptions, def: DungeonDef, floor: number): FoeStrength {
    const { stats, exp } = (options.leveling === 'floor' && pitGuardianStrength(def.id, floor)) || AS_IT_IS;
    return { stats: stats * (options.bossScale ?? 1), exp };
}
