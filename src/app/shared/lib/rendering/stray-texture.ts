import type Phaser from 'phaser';

/** The parts of Phaser's WebGL renderer read here: every texture it holds, in the order they were made. */
interface TextureOwner {
    glTextureWrappers?: readonly object[];
    deleteTexture?: (texture: object) => unknown;
}

/**
 * Make a `RenderTexture` without the second texture Phaser 4.2.1 leaves
 * behind it.
 *
 * `TextureSource.init` makes a full-size GL texture for every dynamic
 * texture, then `DynamicTexture`'s constructor points the source at its
 * drawing context's own texture and forgets the first one. Nothing draws it
 * and no `destroy()` reaches it, so it stays until the page ends. The
 * Colosseum's stands make eight a seating, and seat again every bout
 * (`e2e/perf/colosseum-memory.spec.ts`). Does nothing on Canvas, or once
 * Phaser stops leaving one.
 */
export function withoutStrayTexture<T extends { texture: unknown }>(scene: Pick<Phaser.Scene, 'renderer'>, make: () => T): T {
    const renderer = scene.renderer as unknown as TextureOwner | null | undefined;
    const already = renderer?.glTextureWrappers?.length ?? 0;
    const made = make();
    const own = (made.texture as { drawingContext?: { texture?: object } | null } | null)?.drawingContext?.texture;
    if (own) for (const texture of renderer?.glTextureWrappers?.slice(already) ?? []) if (texture !== own) renderer?.deleteTexture?.(texture);
    return made;
}
