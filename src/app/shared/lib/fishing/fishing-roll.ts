/**
 * The bite roll: what is on the line (doc 27 §4–§6). Rolled the moment the
 * bite lands, independent of the player's reaction — a missed strike or a
 * snapped line discards the result and the next cast re-rolls.
 *
 * Every roll consumes EXACTLY DRAWS_PER_ROLL seeded draws through the
 * rng.ts helpers, junk or Pokémon alike, so the stream position after a
 * roll never depends on the outcome (the one-draw-per-helper rule, applied
 * at the roll level). fishing-roll.spec.ts pins this.
 */
import { BALANCE } from '../../config/balance.config';
import {
    FISH_TIERS,
    FISHING_JUNK,
    type FishingJunkEntry,
    type FishingRodId,
    type FishPoolEntry,
    type FishTier,
    tierWeightFor,
} from '../../config/fishing.config';
import { chance, gameplayRng, randInt } from '../dungeon/rng';

export interface CatchRollContext {
    rod: FishingRodId;
    pools: Record<FishTier, readonly FishPoolEntry[]>;
    /** Freed-Keeper rule: legendary X is fishable only after its dungeon. */
    isKeeperFreed(dungeonId: string): boolean;
    /** Today's contest species (shiny floor applies to it), if any. */
    contestSpecies?: string | null;
}

export type FishingCatch =
    | {
          kind: 'pokemon';
          entry: FishPoolEntry;
          tier: FishTier;
          shiny: boolean;
          sizeCm: number;
          isContest: boolean;
      }
    | { kind: 'junk'; junk: FishingJunkEntry; berryItemId: string | null };

/** Fixed draws per roll: junk gate, table pick, entry pick, shiny, size. */
export const DRAWS_PER_ROLL = 5;

/** One draw: weighted index into `weights` (enemy-spawner roulette shape). */
function weightedIndex(weights: readonly number[]): number {
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = gameplayRng() * total;
    for (let i = 0; i < weights.length; i++) {
        roll -= weights[i];
        if (roll <= 0) return i;
    }
    return weights.length - 1;
}

/** Species eligible in a tier under this rod/progress context. */
export function eligibleInTier(
    tier: FishTier,
    ctx: CatchRollContext,
): readonly FishPoolEntry[] {
    if (tier !== 'legendary') return ctx.pools[tier];
    return ctx.pools.legendary.filter(
        e => e.keeperDungeonId !== undefined && ctx.isKeeperFreed(e.keeperDungeonId),
    );
}

export function rollBite(ctx: CatchRollContext): FishingCatch {
    // Draw 1: junk gate.
    const isJunk = chance(BALANCE.fishJunkChance);

    if (isJunk) {
        // Draw 2: junk table pick.
        const junk = FISHING_JUNK[weightedIndex(FISHING_JUNK.map(j => j.weight))];
        // Draw 3: berry pick (or a burned draw to keep the count fixed).
        let berryItemId: string | null = null;
        if (junk.kind === 'berry' && junk.itemIds) {
            berryItemId = junk.itemIds[randInt(junk.itemIds.length)];
        } else {
            randInt(1);
        }
        // Draws 4–5: burned — junk has no shiny or size.
        randInt(1);
        randInt(1);
        return { kind: 'junk', junk, berryItemId };
    }

    // Draw 2: tier roll. Empty/gated tiers weigh 0 (the Super Rod alone does
    // not open the legendary tier — a Keeper must be freed too).
    const tierWeights = FISH_TIERS.map(tier =>
        eligibleInTier(tier, ctx).length > 0 ? tierWeightFor(ctx.rod, tier) : 0,
    );
    const tier = FISH_TIERS[weightedIndex(tierWeights)];
    const eligible = eligibleInTier(tier, ctx);

    // Draw 3: species pick (uniform within the tier).
    const entry = eligible[randInt(eligible.length)];
    const isContest = ctx.contestSpecies != null && entry.species === ctx.contestSpecies;

    // Draw 4: shiny. Mainline-rare 1/1024; the Super Rod and the daily
    // contest species floor the odds at 1/512 (doc 27 §5).
    const shinyChance =
        ctx.rod === 'super' || isContest
            ? BALANCE.fishShinyChanceSuperRod
            : BALANCE.fishShinyChance;
    const shiny = chance(shinyChance);

    // Draw 5: size variance.
    const variance =
        BALANCE.fishSizeVarianceMin +
        gameplayRng() * (BALANCE.fishSizeVarianceMax - BALANCE.fishSizeVarianceMin);
    const sizeCm = Math.max(1, Math.round(entry.baseSizeCm * variance));

    return { kind: 'pokemon', entry, tier, shiny, sizeCm, isContest };
}
