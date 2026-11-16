import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { SpriteVariant } from '../../../shared/lib/dungeon/dungeon-player/sprite-variant';

/**
 * The per-frame vocabulary every 3D walk view reads (doc 58 §1.2): a body,
 * a keyed body, the walk-up prompt and a chat line. The room's frame
 * (`Home3dRoomFrame`, `home-3d-overlay.service.ts`) and the camp's
 * (`PlotFrame`, `camp-3d-walk.service.ts`) are both made of these, so a
 * renderer draws a walker, a ghost or a bubble the same way indoors and
 * out. Which px space `x`/`y` are in is the FRAME's contract, not this
 * file's: cell space for the room, plot-world px for the camp.
 *
 * Main chunk, no three.js: the scenes build these every frame.
 */

/** A body this frame. The point is the body's feet. */
export interface WalkActorFrame {
    readonly species: string;
    readonly variant: SpriteVariant;
    readonly x: number;
    readonly y: number;
    readonly dir: Direction8;
    readonly moving: boolean;
}

/** A ghost or a resident: an actor with a stable id to key its billboard on. */
export interface WalkKeyedActorFrame extends WalkActorFrame {
    readonly id: string;
}

/**
 * A story's cast member on the stage this frame (`CutsceneStage.actorFrames`,
 * ticket #3303): a keyed actor plus how opaque it is, 0 while hidden. Its
 * id is unique on its stage only, so a view prefixes it as it does a ghost's.
 */
export interface WalkStageActorFrame extends WalkKeyedActorFrame {
    readonly alpha: number;
}

/** Our walker: an actor plus the sprint and the seat verb. */
export type WalkLeaderFrame = WalkActorFrame & { readonly running: boolean; readonly sitting: boolean };

/** The walk-up prompt's text and the point it anchors to. */
export interface WalkPromptFrame {
    readonly text: string;
    readonly x: number;
    readonly y: number;
}

/**
 * One chat line over a speaker (doc 23 §2): who says it — 'self' for our
 * walker, else a ghost's id — and what. A view hangs each over that
 * speaker; a speaker it does not draw is skipped.
 */
export interface WalkChatLine {
    readonly speaker: string;
    readonly text: string;
}

/**
 * A ground pickup lying on the camp this frame (ticket #3303, step 6): the
 * node's id, the material it pays, and where it lies, in the frame's px.
 * Only nodes the 2D camp has drawn are listed, so a taken one is gone from
 * the next frame.
 */
export interface WalkPickupFrame {
    readonly id: string;
    readonly itemId: string;
    readonly x: number;
    readonly y: number;
}
