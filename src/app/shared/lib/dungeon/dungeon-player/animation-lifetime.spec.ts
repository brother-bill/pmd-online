import { describe, expect, it } from 'vitest';
import { hasLiveAnimationFrames, hasLiveTextureFrame } from './animation-lifetime';

/** Phaser keeps the Frame object, but destroy() nulls its data and source. */
function frame() {
    return {
        source: {} as object | null,
        data: { sourceSize: { w: 24 } } as { sourceSize: { w: number } } | null,
        get realWidth() { return this.data!.sourceSize.w; },
        destroy() { this.data = null; this.source = null; },
    };
}

describe('animation frame lifetime', () => {
    it('accepts a live animation', () => {
        expect(hasLiveAnimationFrames({ frames: [{ frame: frame() }] })).toBe(true);
    });

    it('rejects a registered animation holding a freed frame, including later frames', () => {
        const freed = frame();
        const animation = { frames: [{ frame: frame() }, { frame: freed }] };
        freed.destroy();
        expect(() => freed.realWidth).toThrow(TypeError);
        expect(hasLiveAnimationFrames(animation)).toBe(false);
    });

    it('rejects missing animations, empty animations, and missing frames', () => {
        expect(hasLiveAnimationFrames(undefined)).toBe(false);
        expect(hasLiveAnimationFrames({ frames: [] })).toBe(false);
        expect(hasLiveAnimationFrames({ frames: [{ frame: null }] })).toBe(false);
    });
});


it('checks selected frames without relying on a texture name', () => {
    expect(hasLiveTextureFrame({ name: 'Idle-Anim_000_000.png' })).toBe(false);
    const selected = frame();
    expect(hasLiveTextureFrame(selected)).toBe(true);
    selected.destroy();
    expect(hasLiveTextureFrame(selected)).toBe(false);
    expect(hasLiveTextureFrame(null)).toBe(false);
});
