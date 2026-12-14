import {
    ACT2_COMPLETE_CARD,
    ACT3_COMPLETE_CARD,
    type ActCompleteData,
} from '../ui/dialog/act-complete-dialog/act-complete-dialog.component';
import type { StoryBackdrop } from '../scenes/story-backdrops';

/**
 * An act card the credits roll shows once its act is finished (doc 71
 * A4-6a: "the act cards' three moments each"): the card itself, the beat
 * that finishes the act, and the painting each moment stands on, in the
 * card's order.
 */
export interface CreditsRollActRow {
    readonly completionBeat: string;
    readonly card: Pick<ActCompleteData, 'titleKey' | 'momentKeys'>;
    /**
     * Each moment's scene's story painting (`STORY_BACKDROPS`). Null for a
     * scene played on a map or a floor that has no painting of its own: its
     * still is the caption on the plain dark panel.
     */
    readonly paintings: readonly (StoryBackdrop | null)[];
}

/**
 * The act cards in the roll, in order. Act 1 has no card. Act 4's card
 * (`ACT4_COMPLETE_CARD`) opens after the Return, which plays after these
 * credits, so its act is never finished when they roll and it has no row.
 */
export const CREDITS_ROLL_ACTS: readonly CreditsRollActRow[] = [
    {
        completionBeat: 'act2.complete',
        card: ACT2_COMPLETE_CARD,
        paintings: [
            // "The sky told the sea and the land to stop.": the Clash (A2-3d).
            'sealed-coast-clash',
            // "Jirachi went home to sleep, and you waved.": its Keeper floor in Wish Cave.
            null,
            // "At the old well, you learned who wished.": the square at night (A2-5d).
            null,
        ],
    },
    {
        completionBeat: 'act3.complete',
        card: ACT3_COMPLETE_CARD,
        paintings: [
            // "At the top of the tower, {{partner}} said no to going home.": the door of dusk (A3-2a).
            'door-of-dusk',
            // "Team Rascal's stash had a label on every lost thing.": the stash (A3-3b).
            'hideout',
            // "Alakazam read the road off a mountain…": the summit (A3-7d).
            'vast-ice-summit',
        ],
    },
];
