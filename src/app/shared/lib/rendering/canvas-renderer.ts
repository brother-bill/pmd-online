/**
 * Is this game drawn by Phaser's Canvas renderer?
 *
 * The render-failure page offers "Play with simple graphics" (2026-12-02,
 * `shell/phaser-game/phaser-game.component.ts`'s `playOnCanvas`), which boots
 * the game on `Phaser.CANVAS`. Phaser 4.2.1's Canvas renderer is a subset of
 * its WebGL one, and the gaps are silent or fatal rather than degraded:
 *
 * - no tint at all (the Canvas renderer has no tint code), so a tint-only
 *   signal (a silhouette, a hit flash, a recolor) is not there;
 * - `NineSlice.renderCanvas` is a no-op, so a nine-sliced frame draws nothing;
 * - `SpriteGPULayer` reads `renderer.renderNodes`, which Canvas lacks, so
 *   building one throws;
 * - `Graphics.fillGradientStyle` pushes eight values and the Canvas renderer
 *   skips five of them, so the last three colors are read as COMMANDS
 *   (`gradient-fill.ts`).
 *
 * The fallbacks, one per gap: `canvas-tint.ts` (tint from pre-tinted
 * frames), `colosseum-crowd-sprites.ts` (the crowd on plain sprites), the
 * drawn frames in `speech-bubble.ts` and the preloader's bar, `gradient-fill.ts`
 * (flat bands), and `district-lighting.ts`'s Canvas night (the light map's
 * MULTIPLY ambient in place of a per-sprite day/night grade).
 *
 * Every fallback asks this one question, so the WebGL path never changes.
 * Duck typed on purpose: a spec's fake scene answers it with no Phaser.
 */

/** `Phaser.CANVAS`, not imported, so this file stays loadable in a spec. */
export const PHASER_CANVAS = 1;

interface RendererLike {
    readonly type?: number;
}

/** A scene, a game, or a renderer: whatever the caller holds. */
export type RendererHolder =
    | { readonly sys?: { readonly game?: { readonly renderer?: RendererLike | null } | null } | null }
    | { readonly game?: { readonly renderer?: RendererLike | null } | null }
    | { readonly renderer?: RendererLike | null }
    | RendererLike
    | null
    | undefined;

/** True only when the holder's renderer is known to be Phaser's Canvas renderer. */
export function isCanvasRenderer(holder: RendererHolder): boolean {
    if (!holder) return false;
    const h = holder as {
        sys?: { game?: { renderer?: RendererLike | null } | null } | null;
        game?: { renderer?: RendererLike | null } | null;
        renderer?: RendererLike | null;
        type?: number;
    };
    const renderer = h.sys?.game?.renderer ?? h.game?.renderer ?? h.renderer ?? (typeof h.type === 'number' ? h : null);
    return renderer?.type === PHASER_CANVAS;
}
