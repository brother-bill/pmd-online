import { clamp } from '../util/clamp';
import { offViewClearancePx } from './off-view';

/**
 * The painted frame a cutscene plays in, and the rule that keeps its cast
 * inside it (owner, R1: on the beach the Partner walked in across the black
 * bars, "it should appear in frame correctly … same with the Smeargle or any
 * other pokemon from other cutscenes who enter from the edges where there is
 * black").
 *
 * The game is 1080 tall and as wide as the window allows (16:9 up to 22:9),
 * so a stage painted for 16:9 shows bare camera background past both ends
 * of its art on a wider screen. Two things together keep an actor off it:
 *
 * - **The clamp** (`clampToFrame`): wherever a script puts an actor, or
 *   sends one, it is held to the art or to its WINGS, the strip just past
 *   the art's edge one actor wide (`offViewClearancePx`, the same clearance
 *   an off-view mark uses). A spot on the art is untouched; a spot further
 *   out than the wing is pulled back to it. So an entry starts at the art's
 *   edge and an exit ends there, never out at the camera's edge with the
 *   whole black margin to cross.
 * - **The curtain** (`curtainRects`): the stage paints the camera's own
 *   background over everything past the art, above the cast. That is the
 *   choice between "clip the actor to the art" and "hide it until it
 *   crosses the edge" (decided: clip). An actor walks on from behind the
 *   art's edge a pixel at a time, shadow, hat and "!" with it, the way an
 *   actor steps out of the wings; hidden instead, it would pop in whole a
 *   body's width inside the edge. And the curtain is the margin's own
 *   color, so it adds nothing to the picture.
 *
 * A stage whose scene dresses its own margin (an outdoor map's letterbox
 * mirror, `district-letterbox.ts`) takes the clamp from its ground's bounds
 * (`StageGround.bounds`) and draws no curtain. There a walker already keeps
 * to the map's ground, and a map at least as big as the view keeps the
 * camera inside it, so a wing is out of the camera's sight anyway.
 */

/** A world-px rectangle. */
export interface StageRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** What a stage knows of the art it plays on (`CutsceneStage`'s `frame`). */
export interface StageFrame {
    /** The painted rect, world px: what the cast stands on. */
    art: StageRect;
    /**
     * The color past the art (the camera's background, 0xRRGGBB). Given, the
     * stage curtains everything past the art's edge in it, above the cast.
     * Absent, the scene dresses its own margin and nothing is drawn.
     */
    curtain?: number;
}

/** An actor's drawn size, world px; a size that is not a number counts as none. */
export interface DrawnSize {
    width?: number;
    height?: number;
}

/**
 * How far past each edge of the art an actor of this drawn size may stand:
 * its whole drawn width (left and right) or height (top and bottom), never
 * under the floor, plus the margin (`offViewClearancePx`). Out there it is
 * wholly past the art's edge, behind the curtain.
 */
export function wingReach(size: DrawnSize = {}): { x: number; y: number } {
    return {
        x: offViewClearancePx(size.width === undefined ? [] : [size.width]),
        y: offViewClearancePx(size.height === undefined ? [] : [size.height]),
    };
}

/**
 * `point` held to the art and its wings: unchanged anywhere on the art or
 * within an actor's reach of it (`wingReach`), and pulled back to that
 * reach on any axis it is further out on.
 */
export function clampToFrame<T extends { x: number; y: number }>(point: T, art: StageRect, size?: DrawnSize): { x: number; y: number } {
    const reach = wingReach(size);
    return {
        x: clamp(point.x, art.x - reach.x, art.x + art.width + reach.x),
        y: clamp(point.y, art.y - reach.y, art.y + art.height + reach.y),
    };
}

/** Is `point` on the art itself (its edges included)? */
export function onArt(point: { x: number; y: number }, art: StageRect): boolean {
    return point.x >= art.x && point.x <= art.x + art.width && point.y >= art.y && point.y <= art.y + art.height;
}

/**
 * How far out the curtain reaches past each edge of the art, world px: past
 * the widest view any stage has shown (the beach's 880 px over 640 px of art
 * leaves 120 a side) many times over, so a zoomed-out camera does not see
 * past it either.
 */
export const STAGE_CURTAIN_REACH_PX = 4096;

/**
 * The curtain's depth: over the cast (a stage actor is pinned at its
 * script's depth, tens) and the director's emotes and sparkles (8000),
 * under its stripe wipe (9000) and a scene's own fade cover (the beach's
 * 10 000), which are screen effects over the whole view.
 */
export const STAGE_CURTAIN_DEPTH = 8500;

/**
 * The four curtains around `art`, world px: a left and a right one the full
 * height (corners included), and a top and a bottom one between them. Only
 * what is past the art: none overlaps it.
 */
export function curtainRects(art: StageRect, reach = STAGE_CURTAIN_REACH_PX): StageRect[] {
    const right = art.x + art.width;
    const bottom = art.y + art.height;
    return [
        { x: art.x - reach, y: art.y - reach, width: reach, height: art.height + reach * 2 },
        { x: right, y: art.y - reach, width: reach, height: art.height + reach * 2 },
        { x: art.x, y: art.y - reach, width: art.width, height: reach },
        { x: art.x, y: bottom, width: art.width, height: reach },
    ];
}
