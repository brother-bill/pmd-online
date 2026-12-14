import { dialogKey } from '../services/dialog/dialog-key';

/**
 * One still of the roll: an act card's moment over its scene's painting.
 * `image` is the painting's CDN path (`STORY_BACKDROPS`), null for a scene
 * told on a map or a floor with no painting of its own: the caption then
 * stands on the plain dark panel, as a Keeper `{ black }` whose painting will
 * not load does.
 */
export interface CreditsRollStill {
    readonly image: string | null;
    /** The moment's line, resolved (`{{partner}}` filled in). */
    readonly caption: string;
}

/** A finished act card: its title and its three moments, each a still. */
export interface CreditsRollAct {
    readonly title: string;
    readonly stills: readonly CreditsRollStill[];
}

/** A vow, in the player's own answer. */
export interface CreditsRollVow {
    /** Which vow (1, 2 or 3): what its label says. */
    readonly ordinal: number;
    /** What was asked, resolved; null when the asking was a silence ("…"). */
    readonly question: string | null;
    /** The answer the player gave, resolved. */
    readonly answer: string;
}

/** A line the Partner says between the roll's blocks, resolved, with who says it. */
export interface CreditsRollLine {
    readonly speaker: string;
    readonly text: string;
}

/**
 * What the credits roll shows besides the name list (doc 71 A4-6a), every
 * piece read off this client's own save and resolved by the scene that
 * opens it: the finished act cards' stills, the vows the player answered,
 * and the Partner's lines between the blocks. The name list is the
 * generated `CREDITS`, which the dialog reads itself.
 */
export interface CreditsRollData {
    readonly acts: readonly CreditsRollAct[];
    readonly vows: readonly CreditsRollVow[];
    readonly told: readonly CreditsRollLine[];
}

/**
 * The credits roll (`features/story`, `CreditsRollDialogComponent`), opened
 * by Pecharunt's scene (a Keeper `{ credits }` direction, `features/dungeon`)
 * and closed back into it.
 */
export const CREDITS_ROLL_DIALOG = dialogKey<CreditsRollData, void>('credits-roll');
