import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { hideSilhouette, showSilhouette, SILHOUETTE_TINT } from './silhouette';

/**
 * A story scene's shadow (owner 2026-11-29: the buyer glimpsed before the
 * Chasm): the sprite tinted black so its outline stays its own, the ground
 * shadow hidden, and a fade the reduced-motion setting skips.
 */
function parts() {
    const sprite = { setTint: vi.fn().mockReturnThis(), setAlpha: vi.fn().mockReturnThis() };
    const ground = { setVisible: vi.fn().mockReturnThis() };
    const tweens = { add: vi.fn((config: { onComplete?: () => void }) => config.onComplete?.()) };
    return { sprite, ground, tweens };
}

describe('showSilhouette', () => {
    it('tints the sprite black, hides its ground shadow and fades it in to the silhouette alpha', async () => {
        const { sprite, ground, tweens } = parts();
        await showSilhouette(tweens, sprite, { still: false, groundShadow: ground });
        expect(SILHOUETTE_TINT).toBe(0x000000);
        expect(sprite.setTint).toHaveBeenCalledWith(SILHOUETTE_TINT);
        expect(ground.setVisible).toHaveBeenCalledWith(false);
        expect(sprite.setAlpha).toHaveBeenCalledWith(0);
        expect(tweens.add).toHaveBeenCalledWith(expect.objectContaining({ targets: sprite, alpha: BALANCE.storySilhouette.alpha, duration: BALANCE.storySilhouette.fadeInMs }));
    });

    it('under reduced motion shows it at once, with no tween', async () => {
        const { sprite, tweens } = parts();
        await showSilhouette(tweens, sprite, { still: true });
        expect(sprite.setTint).toHaveBeenCalledWith(SILHOUETTE_TINT);
        expect(sprite.setAlpha).toHaveBeenCalledWith(BALANCE.storySilhouette.alpha);
        expect(tweens.add).not.toHaveBeenCalled();
    });

    it('is a shape, not a cut-out: never fully opaque', () => {
        expect(BALANCE.storySilhouette.alpha).toBeGreaterThan(0.5);
        expect(BALANCE.storySilhouette.alpha).toBeLessThan(1);
    });
});

describe('hideSilhouette', () => {
    it('fades it out, or at once under reduced motion', async () => {
        const moving = parts();
        await hideSilhouette(moving.tweens, moving.sprite, { still: false });
        expect(moving.tweens.add).toHaveBeenCalledWith(expect.objectContaining({ alpha: 0, duration: BALANCE.storySilhouette.fadeOutMs }));
        const still = parts();
        await hideSilhouette(still.tweens, still.sprite, { still: true });
        expect(still.sprite.setAlpha).toHaveBeenCalledWith(0);
        expect(still.tweens.add).not.toHaveBeenCalled();
    });
});
