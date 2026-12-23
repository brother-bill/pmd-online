import { hashString, type Mission } from '@singularity/pmd-contracts';
import { getPMDSpecies } from '../../../../shared/lib/pokemon-data';
import type {
    RewardSceneReward,
    RewardSceneSpec,
    RewardSceneThanker,
} from '../../../story/lib/reward-scene';

/**
 * A daily job's client says one of these, picked by the job's id
 * (`dailyThanksKey`), so three jobs turned in together do not read alike.
 */
export const DAILY_THANKS_KEYS = [
    'story.reward.thanks.daily.1',
    'story.reward.thanks.daily.2',
    'story.reward.thanks.daily.3',
    'story.reward.thanks.daily.4',
] as const;

/** The daily thank-you for a job: the same id always says the same line. */
export function dailyThanksKey(missionId: string): (typeof DAILY_THANKS_KEYS)[number] {
    return DAILY_THANKS_KEYS[hashString(missionId) % DAILY_THANKS_KEYS.length];
}

/**
 * The reward scene a paid turn-in plays, at the board's Claim and on the
 * square's arrival alike (owner briefs 2026-10-13 and 2026-12-19: "the idea
 * is for players to click through their rewards"). Every paid job has
 * one; only rescues keep a pass of their own (`RescueTurnInService`).
 *
 * - **Story quest** — the client steps up; on a rescue job the Pokémon they
 *   sent you after stands beside them and says its own thank-you. The
 *   quest's outro is read first (it says what the job came to), then the
 *   client hands the rewards over.
 * - **Daily job** — the same shape with no outro: the client thanks the
 *   team in one of `DAILY_THANKS_KEYS` (picked by the job's id), the one
 *   rescued stands beside them on a rescue job, and the client hands over.
 * - **Player rescue** — the fallen team's leader (the species the marker
 *   wore in the dungeon) thanks the rescuer. On a shared SOS another
 *   rescuer reached first (`pointsOnly`), it says the reward went to them
 *   and hands over the rescue points alone. When nobody has the reward
 *   (`rewardLeft`: this rescuer was past a cap), it only gives its thanks,
 *   and the caller says why. A completion past the pair caps
 *   (`rpWithheld`, #6390) is paid no rank points: the caller passes the
 *   mission with its `rp` at 0, so none is handed over.
 *
 * Rewards are offered money, then items (the job's own, then a rescue's
 * attached thank-you, then a top-rank notice's `treasure` or type `dust`),
 * then rank points: the order the claim paid them in, with the rank — whose
 * ceremony follows the scene — last. The scene is presentation: every caller
 * has paid before it plays (doc 82 §6).
 */
export function claimRewardScene(
    mission: Mission,
    outro?: readonly string[],
    itemName?: (itemId: string) => string,
    options: { pointsOnly?: boolean; rewardLeft?: boolean; rpWithheld?: boolean; treasure?: string | null; dust?: string | null } = {},
): RewardSceneSpec {
    // A shared SOS this rescuer did not win the reward of (`pointsOnly`, a
    // player rescue only): the scene hands over the rank points alone, as
    // the turn-in paid them.
    const pointsOnly = options.pointsOnly === true && mission.kind === 'player-rescue';
    const rewards: RewardSceneReward[] = [];
    if (!pointsOnly) {
        if (mission.reward.money > 0) rewards.push({ kind: 'money', amount: mission.reward.money });
        if (mission.reward.item) rewards.push({ kind: 'item', itemId: mission.reward.item });
        if (mission.reward.bonusItem) rewards.push({ kind: 'item', itemId: mission.reward.bonusItem });
        if (options.treasure) rewards.push({ kind: 'item', itemId: options.treasure });
        if (options.dust) rewards.push({ kind: 'item', itemId: options.dust });
    }
    if (mission.reward.rp > 0) rewards.push({ kind: 'rp', amount: mission.reward.rp });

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
                          // With the reward still on offer nobody else has
                          // it, so neither of those two lines is true.
                          ...(pointsOnly && options.rewardLeft === true
                              ? []
                              : pointsOnly && options.rpWithheld === true
                              ? [{ key: 'story.reward.thanks.rescue.no-points' }]
                              : pointsOnly
                              ? [{ key: 'story.reward.thanks.rescue.points-only' }]
                              : mission.reward.bonusItem
                              ? [{ key: 'story.reward.thanks.rescue.offer', params: { item: itemName?.(mission.reward.bonusItem) ?? mission.reward.bonusItem } }]
                              : [{ key: 'story.reward.thanks.rescue.2' }]),
                      ],
                  },
              ]
            : [];
        return { thankers, rewards };
    }

    const thankers: RewardSceneThanker[] = [
        {
            species: mission.client,
            lines: [{ key: mission.kind === 'daily' ? dailyThanksKey(mission.id) : 'story.reward.thanks.client.1' }],
        },
    ];
    // A rescue job's `target` is the Pokémon brought home (Whismur's
    // sibling, Growlithe's grandfather, a daily notice's lost one); on the
    // other types it is an item or an outlaw, who has nothing to thank
    // anybody for.
    if (mission.type === 'rescue' && mission.target && getPMDSpecies(mission.target)) {
        thankers.push({
            species: mission.target,
            lines: [{ key: 'story.reward.thanks.rescued.1', emotion: 'Joyous' }],
        });
    }
    return { thankers, narration: outro ? [...outro] : undefined, rewards };
}
