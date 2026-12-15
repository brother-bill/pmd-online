/**
 * Act 2's epilogue, A2-5e (doc 68 §2.7): the beats after the act card.
 *
 * Its own small campaign, gated on `act2.complete`, because a complete
 * campaign hands out nothing more: an epilogue beat declared in Act 2 could
 * never be due (the note at the end of `act2.campaign.ts`). Nothing here is
 * required for Act 2, and nothing reads these beats as a gate yet.
 *
 * - **The Kecleon brothers' dinner** (the square): the next square entry
 *   after the act card, if the team carried both messages (doc 68 §2.7).
 *   That is the Kecleon board quest (`kecleon-messages`), two story quests
 *   from Jirachi's day 2 on (`story-quests.ts`), whose second claim records
 *   `KECLEON_MESSAGES_BEAT` (`KECLEON_CUSTOMER_GATE`). Until 2026-12-14 the
 *   gate stood in with `square.post-intro`, the first time the player opened
 *   the trade post; a save that played the dinner then keeps it, since a
 *   played beat is never taken back. The beat is optional, and once Act 3's
 *   opener (`act3.square-skips`) has played without it, it is never due:
 *   that scene and Act 4's festival each have a "the brothers stayed apart"
 *   line for a save without the dinner. Its priority sits above that opener
 *   so a save that carried both messages always sees the dinner first.
 * - **Ampharos goes to Saltlight**: told from the Landing over the
 *   `saltlight-dusk` painting, the same staging A2-1a uses. Saltlight has
 *   its own map (`SaltlightScene`, `region-saltlight`), which draws the lamp
 *   lit once this beat has played. Found at the Landing, never pushed; the
 *   square nudges.
 *
 * - **Mewtwo pays off** (Western Cave's boss floor): Mewtwo asked in Act 1
 *   to hear who called the hero (`story.act1.mewtwo.outro.4`). Western Cave
 *   is long cleared by now, so its home is the boss floor of the next VISIT
 *   (#6489): the director hands that floor this beat, the floor plays
 *   `MEWTWO_PAYOFF` instead of the revisit, and the fall records it
 *   (`BOSS_ENCOUNTERS['western-cave'].story`). Every visit after says
 *   `MEWTWO_HEARD`. A save that never met Mewtwo cannot be owed it
 *   (`requires: act1.mewtwo`). The square nudges; the cave never pushes
 *   anything but its own floor.
 *
 * Persian's water rights are the dinner's last line.
 *
 * No clock: the epilogue is not one of the campaign's real-time waits
 * (doc 68 §3.7), it is simply what the town does next.
 */
import { Scenes } from '../../../../shared/enums/scenes';
import type { Gate } from '../../../../shared/lib/progression-gate/gate';
import { defineCampaign } from '../campaign';
import { ACT3_BEATS } from './act3.campaign';

/** The epilogue opens once Act 2's completion beat is stamped (after the old well). */
export const ACT2_EPILOGUE_GATE: Gate = { kind: 'beat', beat: 'act2.complete' };

/**
 * The beat the Kecleon board quest's second leg records when claimed (doc
 * 68 §2.9's `kecleon-messages`: the team carried a message both ways). A
 * beat no campaign owns; `kecleon-messages-back` in `story-quests.ts` names
 * it as its `setsBeat`.
 */
export const KECLEON_MESSAGES_BEAT = 'quest.kecleon-messages';

/**
 * "The team carried both messages": the Kecleon board quest's second leg was
 * claimed (`kecleon-messages-back`, whose `setsBeat` is the one writer of
 * `KECLEON_MESSAGES_BEAT`, through `StoryQuestService.recordClaim`).
 */
export const KECLEON_CUSTOMER_GATE: Gate = { kind: 'beat', beat: KECLEON_MESSAGES_BEAT };

export const KECLEON_DINNER_BEAT = 'act2.epilogue.kecleon-dinner';
export const SALTLIGHT_EPILOGUE_BEAT = 'act2.epilogue.saltlight';
export const MEWTWO_PAYOFF_BEAT = 'act2.epilogue.mewtwo';

export const ACT2_EPILOGUE_CAMPAIGN = defineCampaign({
    id: 'act2-epilogue',
    // After Act 2 (20): a tie-break only.
    order: 25,
    nameKey: 'story.campaign.act2-epilogue.name',
    blurbKey: 'story.campaign.act2-epilogue.blurb',
    gate: ACT2_EPILOGUE_GATE,
    completionBeat: 'act2.epilogue.complete',
    beats: [
        {
            // A2-5e: one table, two counters, no apology (`act2-kecleon-dinner.ts`).
            id: KECLEON_DINNER_BEAT,
            requires: KECLEON_CUSTOMER_GATE,
            home: { kind: 'hub' },
            patience: 0,
            // Above Act 3's opener (92), which is due on the same square entry.
            priority: 95,
            required: false,
            // A3-0a played without it: the brothers' Act 3 has begun apart.
            excludes: [ACT3_BEATS.squareSkips],
        },
        {
            // A2-5e: Ampharos and Lanturn light the lighthouse for one night
            // (`act2-saltlight-epilogue.ts`), told over its painting from the Landing.
            id: SALTLIGHT_EPILOGUE_BEAT,
            home: { kind: 'district', id: Scenes.DistrictSouth },
            pushAt: [],
            nudgeKey: 'story.campaign.nudge.saltlight-epilogue',
        },
        {
            // A2-5e: "So. You found who called you." On Western Cave's boss
            // floor, the next visit after the act card (`MEWTWO_PAYOFF`).
            id: MEWTWO_PAYOFF_BEAT,
            requires: { kind: 'beat', beat: 'act1.mewtwo' },
            home: { kind: 'boss', dungeonId: 'western-cave' },
            pushAt: ['boss-floor'],
            dismissible: false,
            nudgeKey: 'story.campaign.nudge.mewtwo-epilogue',
        },
    ],
});
