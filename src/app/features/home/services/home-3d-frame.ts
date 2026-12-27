import type {
    WalkActorFrame,
    WalkChatLine,
    WalkDigFrame,
    WalkEffectFrame,
    WalkEmoteFrame,
    WalkKeyedActorFrame,
    WalkLeaderFrame,
    WalkPromptFrame,
    WalkShadeFrame,
} from './walk-frame';

/**
 * A body in a 3D room this frame (`walk-frame.ts`, shared with the camp's
 * `PlotFrame`). `x`/`y` are cell-space px; the point is the body's feet.
 */
export type Home3dActorFrame = WalkActorFrame;

/** A ghost or a resident: an actor with a stable id to key its billboard on. */
export type Home3dKeyedActorFrame = WalkKeyedActorFrame;

/** One chat line over a speaker in the room (`Home3dRoomFrame.chat`). */
export type Home3dChatLine = WalkChatLine;

/**
 * What a 3D room is showing RIGHT NOW (doc 58 §1.2), read by its renderer
 * (`Home3dScene`) once per animation frame.
 *
 *  - `leader`: our walker. `sitting` is the seat verb (the walker stands on
 *    the chair's cell, input locked); `running` is the sprint, only while
 *    moving.
 *  - `ghosts`: the party-mates in THIS room, filtered exactly as the scene's
 *    own ghosts are (`roomPeers`), each in its town coat.
 *  - `residents`: who lives here, where they have wandered to.
 *  - `prompt`: the walk-up prompt's text and the point it anchors to, or
 *    null whenever the 2D prompt is hidden.
 *  - `roomId`: the room as presence names it (`'tent'` for the tent).
 *  - `chat`: the lines floating over the walker and the ghosts.
 *  - `effects`: the one-shot effects playing (a bell's ring, a watering),
 *    each listed for its lifetime under a rising id (`WalkEffectFrame`);
 *    absent while none plays.
 *  - `dig`: the dig-up carry's target outline while 2D shows it, else absent.
 *  - `gardenDay`: the garden's day the flowers are drawn on, once rolled.
 *  - `emotes`: a story's emotion glyphs up over a body, else absent.
 *  - `shade`: the main camera's fade or flash (sleep's fade to black), else
 *    absent.
 *
 * A body's `anim` (`WalkActorFrame`) is what its 2D sprite plays beyond its
 * walk and rest: a resting mood's Sleep on a resident, an emote's Dance.
 */
export interface Home3dRoomFrame {
    readonly roomId: string;
    readonly leader: WalkLeaderFrame;
    readonly ghosts: readonly Home3dKeyedActorFrame[];
    readonly residents: readonly Home3dKeyedActorFrame[];
    readonly prompt: WalkPromptFrame | null;
    /**
     * The chat lines the 2D room is floating right now (doc 23 §2): who says
     * it — 'self' for our walker, else a ghost's id — and what. The 3D view
     * hangs each over that speaker; a speaker it does not draw is skipped.
     */
    readonly chat?: readonly Home3dChatLine[];
    /** The one-shot effects playing this frame, cell space; absent while none plays. */
    readonly effects?: readonly WalkEffectFrame[];
    /** The dig-up carry's target outline, cell space; absent while 2D shows none. */
    readonly dig?: WalkDigFrame;
    /**
     * The garden's day as of this frame:
     * a roll or a watering that moves it redraws the beds' marks at once.
     * Absent before the scene's first roll.
     */
    readonly gardenDay?: string;
    /** A story's emotion glyphs up this frame, cell space; absent while none shows. */
    readonly emotes?: readonly WalkEmoteFrame[];
    /** The main camera's fade or flash; absent while it covers nothing. */
    readonly shade?: WalkShadeFrame;
}
