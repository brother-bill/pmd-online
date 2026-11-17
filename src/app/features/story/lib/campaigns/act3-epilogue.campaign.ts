/**
 * Act 3's epilogue, §10.1 of doc 70: the beats after the act card.
 *
 * Its own small campaign, gated on `act3.complete`, for the reason Act 2's
 * epilogue is (`act2-epilogue.campaign.ts`): a complete campaign hands out
 * nothing more. Built with part 2 (2026-11-03) and released with the act.
 *
 * Both beats play on the square (`act3-north-cutscenes.ts`): the board has
 * no notice-with-a-choice or pay action yet (doc 70 §14 item 15), so the
 * letter is read out at the board and the charter is settled at Persian's
 * bank, the two places §10.1 names. Doc 70 §19.1 records the call.
 */
import type { Gate } from '../../../../shared/lib/progression-gate/gate';
import { defineCampaign } from '../campaign';

/** The epilogue opens once Act 3's completion beat is stamped (after the map). */
export const ACT3_EPILOGUE_GATE: Gate = { kind: 'beat', beat: 'act3.complete' };

export const CHARIZARD_LETTER_BEAT = 'act3.epilogue.charizard-letter';
export const OVERDUE_CHARTER_BEAT = 'act3.epilogue.charter';

export const ACT3_EPILOGUE_CAMPAIGN = defineCampaign({
    id: 'act3-epilogue',
    // After Act 3 (30): a tie-break only.
    order: 35,
    nameKey: 'story.campaign.act3-epilogue.name',
    blurbKey: 'story.campaign.act3-epilogue.blurb',
    gate: ACT3_EPILOGUE_GATE,
    completionBeat: 'act3.epilogue.complete',
    beats: [
        {
            // §10.1: Charizard's letter, on the board, the next morning
            // (the first square entry after the act card).
            id: CHARIZARD_LETTER_BEAT,
            home: { kind: 'hub' },
            patience: 0,
            priority: 40,
            dismissible: false,
        },
        {
            // §10.1: the OVERDUE charter pinned to the board, paid or left
            // at Persian's bank (`alakazam-charter`; if trimmed, `leave`).
            // Required while declared, as Act 2's epilogue beats are: a
            // complete epilogue would hand it out to nobody.
            id: OVERDUE_CHARTER_BEAT,
            requires: { kind: 'beat', beat: CHARIZARD_LETTER_BEAT },
            home: { kind: 'hub' },
            patience: 0,
            priority: 38,
        },
    ],
});
