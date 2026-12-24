/**
 * The Substitute doll: what a Pokémon with no sprite of its own is drawn as,
 * and what the move Substitute stands on the floor.
 *
 * It shares SpriteCollab's id `0000` with that id's base coat, Missingno_, a
 * test drawing: a black and white circle with a frame number in it. The doll
 * is the form `0001` ("Substitute"), in the sprite tree and in the portrait
 * tree alike. Until 2026-12-24 nothing asked for the form, so every body
 * without art was drawn as the circle (owner: "the substitute sprite is
 * better than the 1/2 debug sprite. ideally we can replace that everywhere").
 *
 * The callers go on naming `SUBSTITUTE_SPRITE_ID` alone. The rules that pick
 * a manifest's variant (`baseVariantId` and `drawnVariantId` for a sprite,
 * portrait-face.ts and `PortraitLoaderService` for a face) read this file, so
 * no caller can ask for the doll and get the circle.
 *
 * No imports, so the scripts that sweep the CDN read it too.
 */

/** The doll's id on the CDN: `sprites/0000/`, `portraits/0000/`. */
export const SUBSTITUTE_SPRITE_ID = '0000';

/** The doll's variant of that id. */
export const SUBSTITUTE_VARIANT_ID = '0001';

/**
 * The doll's variant key when `manifest` is the Substitute's, else undefined
 * (any other species, or a manifest that does not carry the doll).
 */
export function substituteVariantOf(
    manifest: { readonly id?: string; readonly variants?: Readonly<Record<string, unknown>> },
): string | undefined {
    return manifest.id === SUBSTITUTE_SPRITE_ID && manifest.variants?.[SUBSTITUTE_VARIANT_ID]
        ? SUBSTITUTE_VARIANT_ID
        : undefined;
}
