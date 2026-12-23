import { InjectionToken } from '@angular/core';
import type { FishingRodId } from '../../../shared/config/fishing/fishing.config';

/** One cast into a floor's water (doc 27 §2.3). */
export interface DungeonFishingSpot {
    /** The dungeon being run, which names the pool the cast rolls on. */
    dungeonId: string;
    floor: number;
    /**
     * The seed of the cast's own stream, never the floor's. The caller mints
     * it: `mixSeed(mixSeed(floorSeed, turnNumber), hashString(selfId))`, so
     * two players casting on the same turn roll apart.
     */
    seed: number;
}

/** What the pond's records made of a cast's catch. */
export interface DungeonCatchRecorded {
    /** Pond tickets this catch paid: 0 once the day's cap is spent. */
    ticketsAwarded: number;
    /** The day's ticket cap is reached, by this catch or before it. */
    ticketCapReached: boolean;
    /** The better rod this catch unlocked, if it did. */
    rodUnlocked: Exclude<FishingRodId, 'old'> | null;
}

/** What a cast came to. Whatever it caught is already saved. */
export type DungeonCastOutcome =
    /** The player holds no rod: nothing was rolled. */
    | { kind: 'no-rod' }
    /** No bite, or a junk roll, which a dungeon reads the same way. */
    | { kind: 'nothing' }
    /** A Pokémon landed in storage. */
    | ({
          kind: 'caught';
          species: string;
          shiny: boolean;
          sizeCm: number;
          level: number;
      } & DungeonCatchRecorded)
    /** A shiny storage had no room for: caught, and waiting at the Guild Register. */
    | ({ kind: 'held'; species: string; sizeCm: number } & DungeonCatchRecorded)
    /** A Pokémon bit and storage had no room: nothing was saved. */
    | { kind: 'storage-full'; species: string };

/**
 * Fishing as a dungeon run sees it (doc 27 §2.3).
 *
 * The dungeon comes before fishing in `FEATURE_ORDER`, so it cannot import
 * the fishing service. It asks through this token, which the fishing feature
 * fills. Without a provider there is no rod, and a cast catches nothing.
 *
 * The turn, the water beside the leader and the floor's catch cap
 * (`BALANCE.dungeonFishCatchesPerFloor`) are the dungeon's to check; the
 * bite, the roll and the save are behind `cast`.
 */
export interface DungeonFishing {
    /** Whether the player holds any rod, so whether Fish is offered at all. */
    hasRod(): Promise<boolean>;
    cast(spot: DungeonFishingSpot): Promise<DungeonCastOutcome>;
}

export const DUNGEON_FISHING = new InjectionToken<DungeonFishing>('DUNGEON_FISHING', {
    providedIn: 'root',
    factory: () => ({
        hasRod: () => Promise.resolve(false),
        cast: () => Promise.resolve({ kind: 'no-rod' }),
    }),
});
