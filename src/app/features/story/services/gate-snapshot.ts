/**
 * The one builder that turns a local save into a `GateSnapshot` (doc 21
 * §2.1). Every consumer of the gate grammar — town features (doc 19),
 * dungeon unlocks (doc 21 M-B), and whatever comes next — reads THIS, so
 * the same beat id means the same thing in all of them.
 *
 * Every field comes from RxDB. There is no branch here that could reach the
 * network, which is doc 21 §6's OFF-1 held at the only place it could ever
 * be broken: the snapshot, not the evaluator.
 */

import type { GateSnapshot } from '../../../shared/lib/progression-gate/gate';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';

/**
 * The story record stores beats and choices under a `spine.` storage prefix
 * (StoryStateService); gates speak the service-level ids `markBeat()` takes.
 * Stripping here is what lets a config author write `act1.guild-induction`
 * and have it match.
 */
function stripSpine(key: string): string {
    return key.startsWith('spine.') ? key.slice('spine.'.length) : key;
}

export interface GateSnapshotInput {
    profile: Pick<PmdProfile, 'story' | 'rankPoints'>;
    /** Every dungeon id this save has cleared. */
    clearedIds: ReadonlySet<string>;
    /** Regions already arrived at, carried from the save (doc 21 §3.5). */
    arrivedRegionIds?: ReadonlySet<string>;
}

export function buildGateSnapshot(input: GateSnapshotInput): GateSnapshot {
    const story = input.profile.story;
    const beats = new Set(
        Object.entries(story?.beats ?? {})
            .filter(([, done]) => done === true)
            .map(([key]) => stripSpine(key)),
    );
    const choices = Object.fromEntries(
        Object.entries(story?.choices ?? {}).map(([key, option]) => [stripSpine(key), option]),
    );

    // Clear COUNTS aren't persisted yet (doc 21 M-E) — cleared = 1. Nothing
    // shipped asks for `times > 1`, and `regions.config.spec.ts` keeps it
    // that way until the counts are real.
    const clearedCounts: Record<string, number> = {};
    for (const id of input.clearedIds) clearedCounts[id] = 1;

    return {
        beats,
        choices,
        clearedCounts,
        rankTier: rankForRp(input.profile.rankPoints).tier,
        // Not tracked yet — doc 21 M-E's revisit economy fills these.
        //
        // `keys` stays empty on purpose now that #220 ships a thing called a
        // Key. That one opens a sealed staircase and is spent on the floor
        // that dropped it; it is a bag item, not a progression key item, and
        // feeding it here would make a door in the web open and shut again
        // as the player used it — which is the one thing doc 21 §3.5 forbids.
        // The story's key items (the masks, the Stellar Lamp, the bells) stay
        // out for the same reason: they come and go with beats, and are
        // read through `heldKeyItems` (`story-key-items.config.ts`), never here.
        tokens: {},
        keys: new Set(),
        regions: new Set(input.arrivedRegionIds ?? []),
    };
}
