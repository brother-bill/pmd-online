import { mulberry32 } from '@singularity/pmd-contracts';

import { BALANCE } from '../../../shared/config/balance.config';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import type { FishingRodId } from '../../../shared/config/fishing/fishing.config';
import { chance, withGameplayRng } from '../../../shared/lib/util/rng';
import { dungeonFishingPools } from './dungeon-fishing-pools';
import { type FishingCatch, rollBite } from './fishing-roll';

export interface DungeonCastContext {
    /** The dungeon being run, whose themes choose the pool; undefined for one the registry does not know. */
    def: Pick<DungeonDef, 'themeTags'> | undefined;
    rod: FishingRodId;
    /** The player's `fishingProgressLevel`. */
    progressLevel: number;
}

/** What a cast brings up: a Pokémon, or null for nothing. */
export type DungeonCastRoll = Extract<FishingCatch, { kind: 'pokemon' }> | null;

/**
 * One cast into a floor's water (doc 27 §2.3), on the cast's own stream and
 * never the floor's, so the turn engine's draws (and every co-op peer's) are
 * the same whether or not anybody fished.
 */
export function rollDungeonCast(seed: number, ctx: DungeonCastContext): DungeonCastRoll {
    return withGameplayRng(mulberry32(seed), () => drawDungeonCast(ctx));
}

/**
 * The cast's draws, on whichever gameplay stream is running: one when nothing
 * bites, and the bite plus the pond's `DRAWS_PER_ROLL` when something does.
 * A junk roll takes all of them and is nothing too, because pond junk goes to
 * the town bag and a run has its own.
 */
export function drawDungeonCast(ctx: DungeonCastContext): DungeonCastRoll {
    if (!chance(BALANCE.dungeonFishBiteChance)) return null;
    const caught = rollBite({
        rod: ctx.rod,
        pools: dungeonFishingPools(ctx.def),
        progressLevel: ctx.progressLevel,
        // The daily contest is the pond's: no shiny floor and no bonus here.
        contestSpecies: null,
    });
    return caught.kind === 'pokemon' ? caught : null;
}
