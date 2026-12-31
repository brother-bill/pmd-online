/**
 * Beams in play (design doc 30 §3.3, ticket A5) — the two numbers the combat
 * VFX path needs that the manifest does not carry.
 *
 * `beam/manifest.json` has `frame_ms: null` for every sheet (the dump only
 * ever recorded frame COUNTS), so anything about timing is the game's own
 * choice and belongs here rather than in a magic literal halfway down
 * `combat-vfx.ts`. The columns have their own file — column-vfx.config.ts,
 * where the colour table lives — because their timing is tied to the
 * fourteen frames of the rise, not to a move.
 */

/**
 * How long a cast beam stays on screen. `Beam`/`Beam_2` are TWO frames, so
 * one cycle at the renderer's 12fps is under 200ms — far too quick to read
 * as a beam crossing a room. Holding the layers looping for this long is
 * what makes it a beam instead of a flicker.
 */
export const BEAM_HOLD_MS = 360;

/**
 * A beam that hit nothing ends where the range rule stopped it
 * (`CombatResult.shotEnd`). One with no end to read (a teammate on an older
 * build) still fires, this many tiles down the attacker's facing. Same
 * reasoning as the whiffed projectile next to it in `combat-vfx.ts`: a cast
 * with no visual reads as dropped input, and the player needs to see the
 * shot go wide.
 */
export const BEAM_WHIFF_TILES = 4;
