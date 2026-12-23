import { paintSpotCells } from './paint-spots';
import type { PaintCell, SpotPaintStats } from './paint-spots';
import { PORTRAIT_SIZE, portraitFaceOf, SPRITE_PITCH, spriteHeadOf } from './spinda-head';
import type { SpotFrame } from './spinda-head';
import { isSpotSeed, spotsOf } from './spot-pattern';
import { SPINDA_PORTRAIT_RAMPS, SPINDA_SPRITE_RAMPS } from './spot-ramps';
import type { SpindaCoat } from './spot-ramps';

/**
 * Spinda's spots: a pattern per Spinda, painted from a seed over
 * SpriteCollab's own art (doc 94, approach A: a painted copy per Spinda,
 * made once at load). Pure: no Phaser, three.js or DOM, so Phaser
 * (`PokemonSpriteManager`), three.js (`PmdSpriteSheets`), the DOM (the
 * portraits, the emote strip) and node scripts share it. Every entry point
 * mutates the RGBA pixels it is given, in place.
 */

export type { HeadEllipse, PaintCell, SpotPaintStats } from './paint-spots';
export type { PortraitFace, SpindaFrameHeads, SpindaHeadRow, SpotFrame } from './spinda-head';
export { FACING_YAW, PORTRAIT_SIZE, SPINDA_HEAD, SPINDA_PORTRAIT_FACES, SPRITE_PITCH, portraitFaceOf, spriteHeadOf } from './spinda-head';
export type { Spot } from './spot-pattern';
export { SPOT_SEED_MAX, isSpotSeed, spotsOf } from './spot-pattern';
export type { SpindaCoat, SpotRamps } from './spot-ramps';
export { SPINDA_COATS, SPINDA_PORTRAIT_RAMPS, SPINDA_SPRITE_RAMPS, spindaCoat } from './spot-ramps';

/**
 * A portrait's spot radii against the sprite's. The portrait's face is about
 * twice the sprite's head and drawn with far less of it hidden by ears and
 * eyes, so the same angular radius reads as a bigger spot; this brings the
 * two to one look (doc 94 §8).
 */
export const PORTRAIT_SPOT_SCALE = 0.75;

const NO_PAINT: SpotPaintStats = { erased: 0, painted: 0, kept: 0 };

const spriteCells = (frames: readonly SpotFrame[]): PaintCell[] =>
    frames.map(f => ({ x: f.x, y: f.y, w: f.w, h: f.h, head: spriteHeadOf(f) }));

/**
 * Paint a seed's spots on a Spinda sheet, in place: on every frame and
 * facing, the stock spots erased and the seed's painted on the head, in the
 * coat's ramps. A frame with no head dot is left as the stock art. A seed
 * that is not one (`isSpotSeed`: 0 is SpriteCollab's own art, chosen on
 * purpose) leaves every pixel as it is.
 */
export function paintSpotFrames(
    pixels: Uint8ClampedArray | Uint8Array,
    width: number,
    frames: readonly SpotFrame[],
    seed: number,
    coat: SpindaCoat,
): SpotPaintStats {
    if (!isSpotSeed(seed)) return { ...NO_PAINT };
    return paintSpotCells(pixels, width, spriteCells(frames), SPINDA_SPRITE_RAMPS[coat], spotsOf(seed), { pitch: SPRITE_PITCH });
}

/** Erase the stock spots from a Spinda sheet and paint none, in place: plain fur where SpriteCollab drew spots. */
export function eraseSpotFrames(
    pixels: Uint8ClampedArray | Uint8Array,
    width: number,
    frames: readonly SpotFrame[],
    coat: SpindaCoat,
): SpotPaintStats {
    return paintSpotCells(pixels, width, spriteCells(frames), SPINDA_SPRITE_RAMPS[coat], [], { pitch: SPRITE_PITCH });
}

/**
 * Paint a seed's spots on one Spinda portrait, in place: the same pattern as
 * the sprite's, straight on, in the portrait's own ramps. `emotion` is the
 * portrait's name (`Normal`, `Happy^` for SpriteCollab's mirror), and (`x`,
 * `y`) its top-left corner in the pixels. A mirrored portrait reuses its
 * base's face with x flipped and paints the pattern unmirrored, so the left
 * cheek's spot stays on the left cheek. An emotion with no face row, or a
 * seed that is not one, leaves every pixel as it is.
 */
export function paintSpotPortrait(
    pixels: Uint8ClampedArray | Uint8Array,
    width: number,
    emotion: string,
    seed: number,
    coat: SpindaCoat,
    x = 0,
    y = 0,
): SpotPaintStats {
    if (!isSpotSeed(seed)) return { ...NO_PAINT };
    const head = portraitFaceOf(emotion, x, y);
    if (!head) return { ...NO_PAINT };
    const cell: PaintCell = { x, y, w: PORTRAIT_SIZE, h: PORTRAIT_SIZE, head };
    return paintSpotCells(pixels, width, [cell], SPINDA_PORTRAIT_RAMPS[coat], spotsOf(seed), { pitch: 0, spotScale: PORTRAIT_SPOT_SCALE, portrait: true });
}
