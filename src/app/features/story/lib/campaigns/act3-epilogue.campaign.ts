/**
 * Act 3's epilogue, §10.1 of doc 70: the beats after the act card.
 *
 * Its own small campaign, gated on `act3.complete`, for the reason Act 2's
 * epilogue is (`act2-epilogue.campaign.ts`): a complete campaign hands out
 * nothing more. Built with part 2 (2026-11-03) and released with the act.
 *
 * Both beats are the board's (doc 70 §14 item 15, #6490): each is a notice
 * with an action (`board-notices.ts`), the letter a `read` and the charter a
 * `pay`. The button hands over to the square's staged scenes
 * (`act3-north-cutscenes.ts`, through `provideSquareBoardScenes`): the
 * letter is read out at the board and the charter settled at Persian's bank,
 * the two places §10.1 names. Neither is pushed on square entry any more
 * (`pushAt: []`): the notice is where the player finds it.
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
            // §10.1: Charizard's letter, pinned to the board from the
            // morning after the act card.
            id: CHARIZARD_LETTER_BEAT,
            home: { kind: 'board' },
            pushAt: [],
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
            home: { kind: 'board' },
            pushAt: [],
            patience: 0,
            priority: 38,
        },
    ],
});
