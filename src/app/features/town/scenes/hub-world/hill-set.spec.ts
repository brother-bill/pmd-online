import { describe, expect, it, vi } from 'vitest';
import { STORY_LIGHT_DEPTH, STORY_LIGHT_TINTS } from '../../../story/scenes/story-staging';
import { StoryScript } from '../../../story/lib/story-script';
import { HILL_HOP, HILL_SET, raiseHillSet } from './hill-set';

/**
 * The square's evening hill as A1-6 set it, shared with A4-6b and the
 * Return's hill (doc 71 §15 item 13). The scenes' own specs hold their casts
 * to the square's ground; this is the set itself: the fade, the evening, the
 * framing, the seats, and what Reduce motion leaves out.
 */
function harness() {
    const log: string[] = [];
    const sheets: { color: number; depth: number; alpha: number; destroyed: boolean }[] = [];
    const listeners: (() => void)[] = [];
    const camera = {
        width: 640,
        height: 360,
        once: (_event: string, fn: () => void) => void listeners.push(fn),
        off: vi.fn(),
        fadeOut: vi.fn(() => {
            log.push('fadeOut');
            for (const fn of listeners.splice(0)) fn();
        }),
        fadeIn: vi.fn(() => void log.push('fadeIn')),
        stopFollow: vi.fn(() => void log.push('stopFollow')),
        centerOn: vi.fn((x: number, y: number) => void log.push(`centerOn ${x},${y}`)),
    };
    const tweened: Record<string, unknown>[] = [];
    const scene = {
        cameras: { main: camera },
        add: {
            rectangle: vi.fn((_x: number, _y: number, _w: number, _h: number, color: number) => {
                const sheet = { color, depth: 0, alpha: 1, destroyed: false };
                sheets.push(sheet);
                const object = {
                    setScrollFactor: () => object,
                    setDepth: (depth: number) => ((sheet.depth = depth), object),
                    setAlpha: (alpha: number) => ((sheet.alpha = alpha), object),
                    destroy: () => void (sheet.destroyed = true),
                };
                return object;
            }),
        },
        tweens: {
            add: vi.fn((tween: { targets: object; onComplete?: () => void; [prop: string]: unknown }) => {
                const { targets, onComplete, duration: _duration, ...props } = tween;
                tweened.push({ ...props });
                Object.assign(targets, props);
                onComplete?.();
            }),
            killTweensOf: vi.fn(),
        },
        time: { delayedCall: (_ms: number, fn: () => void) => fn() },
    };
    const spawns: { species: string; at: { x: number; y: number }; opts: Record<string, unknown> }[] = [];
    const stage = {
        spawn: vi.fn(async (species: string, at: { x: number; y: number }, opts: Record<string, unknown>) => {
            spawns.push({ species, at, opts });
            return { sprite: { y: at.y, active: true } };
        }),
    };
    return { log, sheets, scene, stage, spawns, tweened, camera };
}

const HILL = { x: 400, y: 120 };

describe('raiseHillSet: the square\'s evening hill (A1-6\'s set)', () => {
    it('fades the square out, brings the evening up over the whole view, and holds the camera up-slope of the hill', async () => {
        const h = harness();
        const set = await raiseHillSet({ scene: h.scene as never, stage: h.stage as never, hill: HILL });
        expect(h.log).toEqual(['fadeOut', 'stopFollow', `centerOn ${HILL.x + HILL_SET.camera.x},${HILL.y + HILL_SET.camera.y}`]);
        // The amber and the violet, A1-6's two sheets: the `dusk` tints.
        expect(h.sheets.map(({ color, depth, alpha }) => ({ color, alpha, depth }))).toEqual(
            STORY_LIGHT_TINTS.dusk.map((layer, i) => ({ color: layer.color, alpha: layer.alpha, depth: STORY_LIGHT_DEPTH + i })),
        );
        set.reveal();
        expect(h.log.at(-1)).toBe('fadeIn');
        set.destroy();
        expect(h.sheets.every(sheet => sheet.destroyed)).toBe(true);
    });

    it('seats the pair in A1-6\'s two seats, facing the town, in their own coats', async () => {
        const h = harness();
        const set = await raiseHillSet({ scene: h.scene as never, stage: h.stage as never, hill: HILL });
        const script = new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Pikachu', dexNo: 25, name: 'Hero', shiny: true },
            partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
        } as never);
        await set.seatPair(script);
        expect(h.spawns.map(spawn => [spawn.species, spawn.at])).toEqual([
            ['Pikachu', { x: HILL.x + HILL_SET.hero.x, y: HILL.y + HILL_SET.hero.y }],
            ['Eevee', { x: HILL.x + HILL_SET.partner.x, y: HILL.y + HILL_SET.partner.y }],
        ]);
        expect(HILL_SET.facing).toBe('down');
        for (const spawn of h.spawns) expect(spawn.opts).toMatchObject({ facing: 'down', depth: HILL_SET.depth });
        expect(h.spawns[0].opts['variant']).toEqual({ shiny: true });
    });

    it('flares a light over the evening and takes it down, and hops a body where it sits', async () => {
        const h = harness();
        const set = await raiseHillSet({ scene: h.scene as never, stage: h.stage as never, hill: HILL });
        await set.flare(0xff8a3d, { peak: 0.35 });
        expect(h.sheets).toHaveLength(3);
        expect(h.sheets[2]).toMatchObject({ color: 0xff8a3d, depth: STORY_LIGHT_DEPTH + 11, destroyed: true });
        const actor = { sprite: { y: 100, active: true } };
        await set.hop(actor as never, 2);
        expect(h.tweened.filter(tween => 'y' in tween).map(tween => tween['y'])).toEqual([100 - HILL_HOP.px, 100, 100 - HILL_HOP.px, 100]);
        expect(actor.sprite.y).toBe(100);
    });

    it('under Reduce motion cuts to the hill: no fade out or in, no flare, no hop', async () => {
        const h = harness();
        const set = await raiseHillSet({ scene: h.scene as never, stage: h.stage as never, hill: HILL, still: true });
        set.reveal();
        await set.flare(0xff8a3d);
        await set.hop({ sprite: { y: 100, active: true } } as never, 2);
        expect(h.camera.fadeOut).not.toHaveBeenCalled();
        expect(h.camera.fadeIn).not.toHaveBeenCalled();
        expect(h.sheets).toHaveLength(2);
        expect(h.scene.tweens.add).not.toHaveBeenCalled();
    });
});
