/**
 * Act 2's epilogue, A2-5e (doc 68 §2.7): the beats after the act card.
 *
 * Its own small campaign, gated on `act2.complete`, because a complete
 * campaign hands out nothing more: an epilogue beat declared in Act 2 could
 * never be due (the note at the end of `act2.campaign.ts`). Nothing here is
 * required for Act 2, and nothing reads these beats as a gate yet.
 *
 * - **The Kecleon brothers' dinner** (the square): the next square entry
 *   after the act card. Doc 68 makes it conditional on the Kecleon board
 *   quest (`kecleon-messages`), which is not built, so it plays for every
 *   save for now (a builder's decision, doc 68 §8); when the quest lands,
 *   gate this beat on it.
 * - **Ampharos goes to Saltlight** (told from the Landing over black, the
 *   same staging A2-1a uses: Saltlight has no map yet). Found there, never
 *   pushed; the square nudges.
 *
 * Mewtwo's pay-off (the third A2-5e beat) is not built: it needs a revisit
 * home in Western Cave, long cleared by then. Persian's water rights are
 * the dinner's last line.
 *
 * No clock: the epilogue is not one of the campaign's real-time waits
 * (doc 68 §3.7), it is simply what the town does next.
 */
import { Scenes } from '../../../../shared/enums/scenes';
import type { Gate } from '../../../../shared/lib/progression-gate/gate';
import { defineCampaign } from '../campaign';

/** The epilogue opens once Act 2's completion beat is stamped (after the old well). */
export const ACT2_EPILOGUE_GATE: Gate = { kind: 'beat', beat: 'act2.complete' };

export const KECLEON_DINNER_BEAT = 'act2.epilogue.kecleon-dinner';
export const SALTLIGHT_EPILOGUE_BEAT = 'act2.epilogue.saltlight';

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
            // A2-5e: one table, two shops, no apology (`act2-kecleon-dinner.ts`).
            id: KECLEON_DINNER_BEAT,
            home: { kind: 'hub' },
            patience: 0,
            priority: 40,
        },
        {
            // A2-5e: Ampharos and Lanturn light the lighthouse for one night
            // (`act2-saltlight-epilogue.ts`), told over black from the Landing.
            id: SALTLIGHT_EPILOGUE_BEAT,
            home: { kind: 'district', id: Scenes.DistrictSouth },
            pushAt: [],
            nudgeKey: 'story.campaign.nudge.saltlight-epilogue',
        },
    ],
});
