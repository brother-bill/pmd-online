import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { LIGHT_ASCEND, ascendAsLight } from './light-ascend';

/**
 * The Act 4 farewell's light (owner playtest 2026-11-29): the body whitens
 * into an orb, the orb climbs off the top of the view shedding twinkles,
 * and fades; under Reduce motion the body and a still glow fade where they
 * stand. Tweens land at once here, so what is asserted is where each thing
 * ends and what is left behind.
 */

interface Fake {
    x: number;
    y: number;
    alpha: number;
    scale: number;
    scaleX: number;
    scaleY: number;
    visible: boolean;
    active: boolean;
    tint: number | null;
    displayHeight: number;
    destroyed: boolean;
    [method: string]: unknown;
}

function fake(x = 0, y = 0): Fake {
    const object: Fake = { x, y, alpha: 1, scale: 1, scaleX: 2, scaleY: 2, visible: true, active: true, tint: null, displayHeight: 40, destroyed: false };
    const chain = (fn: (...args: never[]) => void) => (...args: never[]) => (fn(...args), object);
    Object.assign(object, {
        setTint: chain((tint: number) => void (object.tint = tint)),
        clearTint: chain(() => void (object.tint = null)),
        setTintMode: chain(() => undefined),
        setScale: chain((sx: number, sy?: number) => void ((object.scaleX = sx), (object.scaleY = sy ?? sx), (object.scale = sx))),
        setAlpha: chain((alpha: number) => void (object.alpha = alpha)),
        setVisible: chain((visible: boolean) => void (object.visible = visible)),
        setDepth: chain(() => undefined),
        setBlendMode: chain(() => undefined),
        setOrigin: chain(() => undefined),
        setText: chain(() => undefined),
        fillStyle: chain(() => undefined),
        fillCircle: chain(() => undefined),
        style: { update: () => undefined },
        destroy: () => void ((object.destroyed = true), (object.active = false)),
    });
    return object;
}

function scene(viewTop = 100) {
    const drawn: Fake[] = [];
    const twinkles: Fake[] = [];
    const timers: { remove: ReturnType<typeof vi.fn> }[] = [];
    const host = {
        cameras: { main: { worldView: { top: viewTop } } },
        add: {
            graphics: (at: { x: number; y: number }) => {
                const orb = fake(at.x, at.y);
                drawn.push(orb);
                return orb;
            },
            text: (x: number, y: number) => {
                const star = fake(x, y);
                twinkles.push(star);
                return star;
            },
        },
        tweens: {
            add: vi.fn((config: { targets: Fake | Fake[]; onComplete?: () => void; repeat?: number; [prop: string]: unknown }) => {
                const { targets, onComplete, duration: _d, ease: _e, yoyo: _y, repeat, ...props } = config;
                // A looping sway never completes; everything else lands at once.
                if (repeat !== -1) for (const target of [targets].flat()) Object.assign(target, props);
                onComplete?.();
                return { stop: vi.fn() };
            }),
            killTweensOf: vi.fn(),
        },
        time: {
            addEvent: vi.fn((config: { callback: () => void }) => {
                // Two twinkles shed on the way up.
                config.callback();
                config.callback();
                const timer = { remove: vi.fn() };
                timers.push(timer);
                return timer;
            }),
        },
    };
    return { host: host as unknown as Phaser.Scene, drawn, twinkles, timers, tweens: host.tweens };
}

describe('ascendAsLight', () => {
    it('whitens the body into an orb that climbs above the view, sheds twinkles, and leaves nothing behind', async () => {
        const s = scene(100);
        const sprite = fake(160, 300);
        const shadow = fake(160, 300);
        await ascendAsLight(s.host, { sprite: sprite as never, shadow: shadow as never }, { reducedMotion: false });
        const [orb] = s.drawn;
        // Up from the chest, past the top of what the camera sees.
        expect(orb.y).toBeLessThanOrEqual(100 - LIGHT_ASCEND.overshootPx);
        expect(orb.destroyed).toBe(true);
        // Two on the way up and a last burst of five, every one gone.
        expect(s.twinkles).toHaveLength(7);
        expect(s.twinkles.every(star => star.destroyed)).toBe(true);
        expect(s.timers[0].remove).toHaveBeenCalled();
        // The body: hidden, its tint and scale put back.
        expect(sprite).toMatchObject({ visible: false, alpha: 0, tint: 0xffffff, scaleX: 2, scaleY: 2 });
        expect(shadow.visible).toBe(false);
    });

    it('under Reduce motion fades the body and a still glow where they stand: nothing climbs, nothing twinkles', async () => {
        const s = scene(100);
        const sprite = fake(160, 300);
        await ascendAsLight(s.host, { sprite: sprite as never }, { reducedMotion: true });
        const [orb] = s.drawn;
        expect(orb.y).toBe(300 - 40 * 0.4);
        expect(s.twinkles).toEqual([]);
        expect(s.timers).toEqual([]);
        expect(orb.destroyed).toBe(true);
        expect(sprite).toMatchObject({ visible: false, alpha: 0 });
    });

    it('does nothing for a body that is already gone', async () => {
        const s = scene();
        const sprite = fake();
        sprite.active = false;
        await ascendAsLight(s.host, { sprite: sprite as never }, { reducedMotion: false });
        expect(s.drawn).toEqual([]);
    });
});
