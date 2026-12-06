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
import { BALANCE } from '../../../shared/config/balance.config';
import {
    FISH_TIERS,
    FISHING_JUNK,
    type FishingJunkEntry,
    type FishingRodId,
    type FishPoolEntry,
    type FishTier,
    fishOpen,
    tierWeightFor,
} from '../../../shared/config/fishing/fishing.config';
import { dungeonLevel, getDungeonById } from '../../../shared/config/dungeon-registry';
import { chance, gameplayRng, randInt, weightedIndex } from '../../../shared/lib/util/rng';

export interface CatchRollContext {
    rod: FishingRodId;
    pools: Record<FishTier, readonly FishPoolEntry[]>;
    /**
     * The player's `fishingProgressLevel`: the deepest dungeon level they
     * have cleared. A species bites only once its `opensAtLevel` is reached.
     */
    progressLevel: number;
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
    | {
          kind: 'junk';
          junk: FishingJunkEntry;
          /** Draw 3's pick: the berry, or a `material` row's item. Named for the berry, which came first. */
          berryItemId: string | null;
      };

/** Fixed draws per roll: junk gate, table pick, entry pick, shiny, size. */
export const DRAWS_PER_ROLL = 5;

/**
 * How far into the story the player has fished their way, for the progress
 * gate (owner, 2026-12-06): the highest dungeon level among the dungeons
 * they have cleared, 0 before the first clear. A clear rather than an
 * unlock, because the gate is the point where the team has met that depth's
 * species in the wild, not where a door to them opened. An id the registry
 * does not know adds nothing.
 */
export function fishingProgressLevel(clearedIds: Iterable<string>): number {
    let level = 0;
    for (const id of clearedIds) {
        const def = getDungeonById(id);
        if (def) level = Math.max(level, dungeonLevel(def.index));
    }
    return level;
}

/**
 * The level a catch lands at: `BALANCE.fishCatchLevel`, capped at the
 * leader's level (owner, 2026-12-06) and never below 1. With no leader to
 * read (an empty party) the cap does not apply.
 */
export function catchLevel(leaderLevel: number | undefined): number {
    const cap =
        leaderLevel !== undefined && Number.isFinite(leaderLevel)
            ? Math.floor(leaderLevel)
            : BALANCE.fishCatchLevel;
    return Math.max(1, Math.min(BALANCE.fishCatchLevel, cap));
}

/** Species eligible in a tier at the player's progress. */
export function eligibleInTier(
    tier: FishTier,
    ctx: CatchRollContext,
): readonly FishPoolEntry[] {
    return ctx.pools[tier].filter(entry => fishOpen(entry, ctx.progressLevel));
}

export function rollBite(ctx: CatchRollContext): FishingCatch {
    // Draw 1: junk gate.
    const isJunk = chance(BALANCE.fishJunkChance);

    if (isJunk) {
        // Draw 2: junk table pick.
        const junk = FISHING_JUNK[weightedIndex(FISHING_JUNK.map(j => j.weight))];
        // Draw 3: the berry's or material's pick (or a burned draw to keep
        // the count fixed).
        let berryItemId: string | null = null;
        if ((junk.kind === 'berry' || junk.kind === 'material') && junk.itemIds) {
            berryItemId = junk.itemIds[randInt(junk.itemIds.length)];
        } else {
            randInt(1);
        }
        // Draws 4–5: burned — junk has no shiny or size.
        randInt(1);
        randInt(1);
        return { kind: 'junk', junk, berryItemId };
    }

    // Draw 2: tier roll. A tier with nothing open at this progress weighs 0,
    // and so does one the rod cannot reach. Commons always have base-stage
    // species open, so some tier always has weight.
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
