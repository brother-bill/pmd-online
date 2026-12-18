import type { Mission } from '@singularity/pmd-contracts';
import { getPMDSpecies } from '../../../../shared/lib/pokemon-data';
import type {
    RewardSceneReward,
    RewardSceneSpec,
    RewardSceneThanker,
} from '../../../story/lib/reward-scene';

/**
 * The reward scene a board claim plays (owner brief 2026-10-13), or null for
 * a claim that keeps the board's own "Claimed …" notice.
 *
 * - **Story quest** — the client steps up; on a rescue job the Pokémon they
 *   sent you after stands beside them and says its own thank-you. The
 *   quest's outro is read first (it says what the job came to), then the
 *   client hands the rewards over.
 * - **Player rescue** — the fallen team's leader (the species the marker
 *   wore in the dungeon) thanks the rescuer. On a shared SOS another
 *   rescuer reached first (`pointsOnly`), it says the reward went to them
 *   and hands over the rescue points alone. A completion past the pair caps
 *   (`rpWithheld`, #6390) is paid no rank points: the caller passes the
 *   mission with its `rp` at 0, so none is handed over.
 * - **Daily job** — no scene. Those are the grind, and claiming three of
 *   them in a row keeps the board open with its notice line.
 *
 * Rewards are offered money, then items (the job's own, then a rescue's
 * attached thank-you), then rank points: the order the claim paid them in,
 * with the rank — whose ceremony follows the scene — last.
 *
 * `handout: false` leaves the rewards out (zero rewards is a thank-you with
 * no handout): the square's arrival (doc 82 §3) plays a quest's outro and
 * thanks this way, because its summary panel lists every reward once.
 */
export function claimRewardScene(
    mission: Mission,
    outro?: readonly string[],
    itemName?: (itemId: string) => string,
    options: { pointsOnly?: boolean; rpWithheld?: boolean; handout?: boolean } = {},
): RewardSceneSpec | null {
    if (mission.kind === 'daily') return null;
    // A shared SOS another rescuer reached first (`pointsOnly`, a player
    // rescue only): the reward went to them, so the scene hands over the
    // rank points alone, as the turn-in paid them.
    const pointsOnly = options.pointsOnly === true && mission.kind === 'player-rescue';
    const rewards: RewardSceneReward[] = [];
    // No handout: the thank-you and the outro alone.
    const handout = options.handout !== false;
    if (handout && !pointsOnly) {
        if (mission.reward.money > 0) rewards.push({ kind: 'money', amount: mission.reward.money });
        if (mission.reward.item) rewards.push({ kind: 'item', itemId: mission.reward.item });
        if (mission.reward.bonusItem) rewards.push({ kind: 'item', itemId: mission.reward.bonusItem });
    }
    if (handout && mission.reward.rp > 0) rewards.push({ kind: 'rp', amount: mission.reward.rp });

    if (mission.kind === 'player-rescue') {
        // `target` is the fallen leader's species (rescueJobToMission). A
        // code rescue that could not name one carries a placeholder that is
        // no Pokémon at all ('Substitute') — nobody to stage, only the handout.
        const thankers: RewardSceneThanker[] =
            mission.target && getPMDSpecies(mission.target)
            ? [
                  {
                      species: mission.target,
                      lines: [
                          { key: 'story.reward.thanks.rescue.1', emotion: 'Joyous' },
                          // A points-only rescue says why there is no item:
                          // another rescuer reached the team first. The SOS
                          // offer is named otherwise: the fallen team set it
                          // aside for whoever saved them (owner 2026-12-02).
                          // Past the pair caps too (#6390): nothing was
                          // paid, so the line thanks without promising points.
                          pointsOnly && options.rpWithheld === true
                              ? { key: 'story.reward.thanks.rescue.no-points' }
                              : pointsOnly
                              ? { key: 'story.reward.thanks.rescue.points-only' }
                              : mission.reward.bonusItem
                              ? { key: 'story.reward.thanks.rescue.offer', params: { item: itemName?.(mission.reward.bonusItem) ?? mission.reward.bonusItem } }
                              : { key: 'story.reward.thanks.rescue.2' },
                      ],
                  },
              ]
            : [];
        return { thankers, rewards };
    }

    const thankers: RewardSceneThanker[] = [
        { species: mission.client, lines: [{ key: 'story.reward.thanks.client.1' }] },
    ];
    // A rescue quest's `target` is the Pokémon brought home (Whismur's
    // sibling, Growlithe's grandfather); on the other types it is an item
    // or an outlaw, who has nothing to thank anybody for.
    if (mission.type === 'rescue' && mission.target) {
        thankers.push({
            species: mission.target,
            lines: [{ key: 'story.reward.thanks.rescued.1', emotion: 'Joyous' }],
        });
    }
    return { thankers, narration: outro ? [...outro] : undefined, rewards };
}
