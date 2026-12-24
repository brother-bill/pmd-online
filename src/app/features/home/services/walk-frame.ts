import { BALANCE } from '../../../shared/config/balance.config';
import type { Direction8 } from '../../../shared/types/grid';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';

/**
 * The per-frame vocabulary every 3D walk view reads (doc 58 §1.2): a body,
 * a keyed body, the walk-up prompt, a chat line, a one-shot effect, the
 * dig target, a story's emote and the camera's fade. The room's frame
 * (`Home3dRoomFrame`, `home-3d-overlay.service.ts`) and the camp's
 * (`PlotFrame`, `camp-3d-walk.service.ts`) are both made of these, so a
 * renderer draws a walker, a ghost or a bubble the same way indoors and
 * out. Which px space `x`/`y` are in is the FRAME's contract, not this
 * file's: cell space for the room, plot-world px for the camp.
 *
 * Main chunk, no three.js: the scenes build these every frame.
 */

/**
 * A body this frame. The point is the body's feet.
 *
 * `anim` is the animation the 2D body shows when it is neither its walk nor
 * its rest (`walkFrameAnimation`): a resting mood's `Sleep` on a resident,
 * an emote's `Dance` or a flourish's `Attack` on the walker or a ghost.
 * Absent, a view plays Walk while `moving` and Idle otherwise.
 */
export interface WalkActorFrame {
    readonly species: string;
    readonly variant: SpriteVariant;
    readonly x: number;
    readonly y: number;
    readonly dir: Direction8;
    readonly moving: boolean;
    readonly anim?: string;
    /** On a seat of the packs' in the yard: how high over the ground, in the camp's units. */
    readonly lift?: number;
}

/**
 * The `anim` a frame carries for an animation the 2D body shows
 * (`PMDAnimationDriver.shownAnimation`): the name itself, or undefined for
 * none, for Walk and for Idle, which a view already reads off `moving`.
 */
export function walkFrameAnimation(shown: string | null | undefined): string | undefined {
    return shown && shown !== 'Walk' && shown !== 'Idle' ? shown : undefined;
}

/** The animation a view plays for a body this frame: its `anim`, else Walk while moving, else Idle. */
export function walkActorAnimation(actor: Pick<WalkActorFrame, 'anim' | 'moving'>): string {
    return actor.anim ?? (actor.moving ? 'Walk' : 'Idle');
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

/**
 * How a view poses a body this frame (doc 77 §6): the row it faces, the
 * role it plays, how fast, and whether it sits on a seat.
 */
export interface WalkActorPose {
    readonly dir: Direction8;
    readonly animation: string;
    /** The animation's playback speed: 1, or Walk's run speed while the walker sprints. */
    readonly speed: number;
    /** On a seat: a view draws it over the seat it sits on. */
    readonly seated: boolean;
}

/**
 * The pose 2D shows for a body (doc 77 §6), for a 3D view to show the same.
 *
 * - **Run:** PMD sheets have no run animation, so 2D's walker plays Walk
 *   faster by `BALANCE.walkerRunLegsTimeScale` while it sprints
 *   (`HubWorldPlayer.playWalk`). Only the leader's frame says it runs; a
 *   ghost or a resident walks at 1.
 * - **Sit:** 2D has no sit animation either. The walker stands on the
 *   seat's cell facing down (`PlotScene.sitOn`) at rest, so a seated
 *   leader holds Idle facing down, or what else its body plays (an emote).
 */
export function walkActorPose(actor: WalkActorFrame & { readonly running?: boolean; readonly sitting?: boolean }): WalkActorPose {
    if (actor.sitting) return { dir: 'down', animation: actor.anim ?? 'Idle', speed: 1, seated: true };
    const animation = walkActorAnimation(actor);
    const speed = actor.running && animation === 'Walk' ? BALANCE.walkerRunLegsTimeScale : 1;
    return { dir: actor.dir, animation, speed, seated: false };
}

/**
 * What the walk-up prompt is about, so a 3D view outlines it as the key's
 * target (owner 2026-11-20: "a nice outline hover effect over objects that
 * are interactive"): a placed piece by instance id (the yard's or the
 * room's), the camp's house (its door), the road sign, Sudowoodo's stand,
 * a friend-plot slot's sign, or a ground pickup by node id. A prompt about nothing a
 * view draws as one object (standing up, the pond, a resident, the road
 * home, a room's doorway) has none.
 */
export type WalkPromptTarget =
    | { readonly kind: 'piece'; readonly instanceId: string }
    | { readonly kind: 'house' }
    | { readonly kind: 'sign' }
    | { readonly kind: 'wares' }
    | { readonly kind: 'lot'; readonly slot: number }
    | { readonly kind: 'pickup'; readonly id: string };

/** The walk-up prompt's text, the point it anchors to, and what it is about (absent: nothing to outline). */
export interface WalkPromptFrame {
    readonly text: string;
    readonly x: number;
    readonly y: number;
    readonly target?: WalkPromptTarget;
    /** How far over the ground a 3D view hangs it, world units; the camp's always says (`plotFrame`). */
    readonly lift?: number;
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

/**
 * Which one-shot effect a `WalkEffectFrame` is: the Chimecho ring's rock
 * (`PlotScene.ringBell`), a watering's drops and splash (the owner's, or
 * a live visitor's own pour), an emote's `Emote_*` particle over the
 * walker or a ghost (doc 23 §11.3, gap 5 of the 2026-11-18 parity audit),
 * or a piece whose strip is played by use (a diary, doc 30 A6) opening and
 * held open while its Team Log is up (`opening`) and shutting after
 * (`closing`, for the strip's one run, `usedStripMs`).
 */
export type WalkEffectKind = 'ring' | 'water' | 'emote' | 'opening' | 'closing';

/**
 * A one-shot effect playing this frame. It is listed for the effect's
 * whole lifetime (a ring for `bellSwayMs()`, a watering for its drops and
 * splash) and gone from the first frame after, and its `id` rises across
 * every scene in the page, so a view starts each one exactly once: on the
 * first frame that lists an id it has not seen.
 *
 * - `instanceId`: the placed piece it belongs to (the bell that rocks, the
 *   flower that drinks); absent for an effect on no piece.
 * - `x`/`y`: where it plays, in the frame's px. A ring names the piece's
 *   feet (the point 2D rocks it about), a watering the splash, an emote
 *   the speaker's feet as the particle started.
 * - `sheet`: an emote's particle sheet (`EmoteDef.sheet`); `lift` how far
 *   over those feet 2D plays it, sprite px (over the glyph's bubble,
 *   `placeEmoteParticle`). Absent on every other kind.
 * - `startedMs`: when it started, on `performance.now()`'s clock, which is
 *   the clock a view's animation frame is stamped with (`ThreeStage`'s
 *   `draw(dt, nowMs)`), so `nowMs - startedMs` is how far in it is.
 *
 * A ring is listed under Reduce Motion too: 2D keeps the sound and drops
 * the rock, and each view applies the preference itself the same way.
 */
export interface WalkEffectFrame {
    readonly id: number;
    readonly kind: WalkEffectKind;
    readonly instanceId?: string;
    readonly x: number;
    readonly y: number;
    readonly startedMs: number;
    readonly sheet?: string;
    readonly lift?: number;
}

/**
 * The dig-up carry's target outline (the gold rectangle `updateDigPrompt`
 * draws): its top-left and size, in the frame's px. A frame carries one
 * only while the 2D outline shows.
 */
export interface WalkDigFrame {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/**
 * A story's emotion glyph over a body this frame (`CutsceneDirector.emote`:
 * '!', '?', '…', '♪'): the glyph, its colour, and the feet of the body it
 * pops over, in the frame's px. Listed from the pop to the end of its fade,
 * so a view hangs it over that body's head for as long as 2D shows it.
 */
export interface WalkEmoteFrame {
    readonly glyph: string;
    /** CSS colour, as 2D paints the glyph (`#fff23c`, the director's default). */
    readonly color: string;
    readonly x: number;
    readonly y: number;
}

/**
 * The scene's camera fade or flash this frame (`cameraShade`): how much of
 * the picture it covers, 0 to 1, and its colour. Sleep's fade to black is
 * the one a player sees most; a story's fade to white and its flashes are
 * read the same way. A frame carries one only while it covers anything.
 */
export interface WalkShadeFrame {
    readonly alpha: number;
    /** CSS colour, `rgb(r, g, b)`. */
    readonly color: string;
}
