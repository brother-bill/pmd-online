import { BALANCE } from '../../config/balance.config';

/**
 * A body shown as a shadow in a story scene (owner 2026-11-29: "pecharunt
 * shadow in act 3"): the buyer glimpsed at the end of Chime's chain (A3-3d)
 * and between the stash's shelves (A3-4a), long before the Chasm names it.
 *
 * It is the species' own sprite tinted black. A multiply tint by black
 * keeps every pixel's alpha and zeroes its color, so the shape stays the
 * sprite's exact outline and its idle animation still plays, which is what
 * lets a player know the shape again at the bottom of the Chasm. The
 * ground shadow under it is hidden: a shape in the dark casts none.
 *
 * Pure Phaser calls on the parts it is handed, so the dungeon's Keeper
 * stage and the square's painting cast share it.
 */

/** The black a silhouette is tinted with. */
export const SILHOUETTE_TINT = 0x000000;

/** What a silhouette needs of a sprite: a tint and an alpha. */
export interface SilhouettePart {
    setTint(color: number): unknown;
    setAlpha(alpha: number): unknown;
}

/** What it needs of a scene: a tween. */
export interface SilhouetteTweens {
    add(config: { targets: unknown; alpha: number; duration: number; onComplete?: () => void }): unknown;
}

/**
 * Turn `sprite` into a silhouette and fade it in to `BALANCE.storySilhouette.alpha`
 * (at once when `still`). `groundShadow`, when the body has one, is hidden.
 * Resolves once it is fully in.
 */
export function showSilhouette(
    tweens: SilhouetteTweens,
    sprite: SilhouettePart,
    opts: { still: boolean; groundShadow?: { setVisible(visible: boolean): unknown } | null },
): Promise<void> {
    const { alpha, fadeInMs } = BALANCE.storySilhouette;
    sprite.setTint(SILHOUETTE_TINT);
    opts.groundShadow?.setVisible(false);
    if (opts.still || fadeInMs <= 0) {
        sprite.setAlpha(alpha);
        return Promise.resolve();
    }
    sprite.setAlpha(0);
    return new Promise(resolve => {
        tweens.add({ targets: sprite, alpha, duration: fadeInMs, onComplete: () => resolve() });
    });
}

/** Fade a silhouette out (at once when `still`). Resolves once it is gone; the caller destroys it. */
export function hideSilhouette(tweens: SilhouetteTweens, sprite: SilhouettePart, opts: { still: boolean }): Promise<void> {
    const { fadeOutMs } = BALANCE.storySilhouette;
    if (opts.still || fadeOutMs <= 0) {
        sprite.setAlpha(0);
        return Promise.resolve();
    }
    return new Promise(resolve => {
        tweens.add({ targets: sprite, alpha: 0, duration: fadeOutMs, onComplete: () => resolve() });
    });
}
