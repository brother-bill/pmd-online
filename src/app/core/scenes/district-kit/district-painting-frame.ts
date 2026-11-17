import type Phaser from 'phaser';

/**
 * Phaser's name for the frame that covers a whole texture — the painting
 * itself, as opposed to any slice later cut out of it.
 *
 * `TextureManager.addImage()` creates it; `Texture.get(undefined)` does NOT
 * return it, it returns `frames[this.firstFrame]`, which is a different
 * thing the moment anything cuts a frame (see `addPaintingFrame`). So every
 * draw of a whole painting names this rather than leaving the frame off.
 */
export const BASE_FRAME = '__BASE';

/**
 * Cut a named slice out of a painting that is ALSO drawn whole.
 *
 * The Landing went black on re-entry for exactly this (owner, 2026-09-21):
 * Phaser's `Texture.add()` moves `firstFrame` off `__BASE` the first time a
 * custom frame lands on a texture, and `Texture.get(undefined)` — which is
 * what `add.image(x, y, key)` with no frame resolves through — returns
 * `frames[firstFrame]`. `createPierDeck` cuts one 56×8 plank out of the
 * Landing's painting AFTER the painting is drawn, so the first visit was
 * fine and every later visit (warm texture, frame already there) drew that
 * plank strip at (0,0) instead of the 504×576 map. The sea, the flower beds
 * and every Pokémon came up normally — other textures, or explicit frames —
 * which is what made it read as "the background is just black".
 *
 * So a cut pins `firstFrame` back: borrowing a slice of a painting must not
 * change what the painting IS. That is the half of the guard that protects
 * frameless draws elsewhere; `BASE_FRAME` at the draw sites is the half that
 * protects the map from a future cut nobody routed through here.
 */
export function addPaintingFrame(
    texture: Phaser.Textures.Texture,
    name: string,
    rect: { x: number; y: number; w: number; h: number },
): void {
    if (texture.has(name)) return;
    texture.add(name, 0, rect.x, rect.y, rect.w, rect.h);
    if (texture.has(BASE_FRAME)) texture.firstFrame = BASE_FRAME;
}
