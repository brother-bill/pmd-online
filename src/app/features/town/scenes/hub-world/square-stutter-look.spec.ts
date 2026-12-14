import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';

import { playSquareStutter, squareStutterSteps } from './square-stutter-look';
import { STORY_LIGHT_DEPTH, STORY_LIGHT_TINTS } from '../../../story/scenes/story-staging';
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * The square's repeat stutter, drawn (doc 70 §3 A3-0a): a short version of
 * A3-0a's grade flicker (dusk, dawn, night, then the square's own light),
 * with one light rumble; under reduced motion one held dusk grade for the
 * same span, no flicker and no rumble.
 */

interface Tint {
    color: number;
    depth: number;
    destroyed: boolean;
}

/** Just enough Phaser for `lightScene` and a scene clock the spec moves by hand. */
function fakeScene() {
    const tints: Tint[] = [];
    let now = 0;
    const pending: { at: number; fn: () => void; removed: boolean }[] = [];
    const shake = vi.fn();
    const sceneEvents = { on: vi.fn(), once: vi.fn(), off: vi.fn() };
    const camera = {
        width: 1920,
        height: 1080,
        zoom: 3,
        scene: { events: sceneEvents },
        shakeEffect: { isRunning: false, progress: 0, _offsetX: 0, _offsetY: 0 },
        shake,
        on: vi.fn(),
        once: vi.fn(),
        off: vi.fn(),
    };
    const scene = {
        cameras: { main: camera },
        add: {
            rectangle: (_x: number, _y: number, _w: number, _h: number, color: number) => {
                const tint: Tint = { color, depth: 0, destroyed: false };
                tints.push(tint);
                const obj: Record<string, unknown> = {
                    setScrollFactor: () => obj,
                    setDepth: (depth: number) => ((tint.depth = depth), obj),
                    setAlpha: () => obj,
                    destroy: () => void (tint.destroyed = true),
                };
                return obj;
            },
        },
        tweens: { killTweensOf: vi.fn() },
        time: {
            delayedCall: (ms: number, fn: () => void) => {
                const event = { at: now + ms, fn, removed: false };
                pending.push(event);
                return { remove: () => void (event.removed = true) };
            },
        },
    };
    /** Run the clock forward, firing what falls due in order. */
    const advance = (ms: number) => {
        const until = now + ms;
        for (;;) {
            const due = pending.filter(e => !e.removed && e.at <= until).sort((a, b) => a.at - b.at)[0];
            if (!due) break;
            due.removed = true;
            now = due.at;
            due.fn();
        }
        now = until;
    };
    /** The grade on screen now: the light whose first tint layer is up, or 'day'. */
    const showing = () => {
        const live = tints.filter(t => !t.destroyed && t.depth === STORY_LIGHT_DEPTH);
        if (live.length === 0) return 'day';
        const color = live[0].color;
        return (Object.keys(STORY_LIGHT_TINTS) as (keyof typeof STORY_LIGHT_TINTS)[]).find(light => STORY_LIGHT_TINTS[light][0].color === color);
    };
    return { scene: scene as unknown as Phaser.Scene, tints, advance, showing, shake };
}

const LOOK = { gradeMs: 180, gapMs: 80, rumble: 'light' as const };

describe('the square stutter look (doc 70 §3 A3-0a, repeated)', () => {
    it('is A3-0a\'s flicker cut short: dusk, dawn, night, with the square\'s own light between', () => {
        expect(squareStutterSteps(false, LOOK)).toEqual([
            { light: 'dusk', ms: 180 },
            { light: 'day', ms: 80 },
            { light: 'dawn', ms: 180 },
            { light: 'day', ms: 80 },
            { light: 'night', ms: 180 },
        ]);
    });

    it('under reduced motion is one held dusk for the same span', () => {
        expect(squareStutterSteps(true, LOOK)).toEqual([{ light: 'dusk', ms: 3 * 180 + 2 * 80 }]);
    });

    it('is brief: shorter than A3-0a\'s own flicker (3 x 380 + 3 x 160 ms)', () => {
        const total = squareStutterSteps(false).reduce((sum, step) => sum + step.ms, 0);
        expect(total).toBeGreaterThan(0);
        expect(total).toBeLessThan(3 * 380 + 3 * 160);
        expect(BALANCE.squareStutter.look.rumble).toBe('light');
    });

    it('flickers through the grades on the scene clock, rumbles once, and gives the square its light back', async () => {
        const fake = fakeScene();
        const handle = playSquareStutter(fake.scene, { reducedMotion: false, look: LOOK });
        const seen: unknown[] = [fake.showing()];
        for (const ms of [180, 80, 180, 80]) {
            fake.advance(ms);
            seen.push(fake.showing());
        }
        expect(seen).toEqual(['dusk', 'day', 'dawn', 'day', 'night']);
        fake.advance(180);
        expect(fake.showing()).toBe('day');
        await expect(handle.done).resolves.toBe('played');
        expect(fake.tints.every(t => t.destroyed)).toBe(true);
        expect(fake.shake).toHaveBeenCalledTimes(1);
    });

    it('under reduced motion holds one dusk grade for the span, with no flicker and no rumble', async () => {
        const fake = fakeScene();
        const handle = playSquareStutter(fake.scene, { reducedMotion: true, look: LOOK });
        const seen = new Set<unknown>();
        for (let t = 0; t < 3 * 180 + 2 * 80; t += 20) {
            seen.add(fake.showing());
            fake.advance(20);
        }
        expect([...seen]).toEqual(['dusk']);
        expect(fake.showing()).toBe('day');
        await expect(handle.done).resolves.toBe('played');
        expect(fake.shake).not.toHaveBeenCalled();
    });

    it('ends at the next step when a scene or a dialog comes up, and never starts under one', async () => {
        const fake = fakeScene();
        let busy = false;
        const handle = playSquareStutter(fake.scene, { reducedMotion: false, look: LOOK, interrupted: () => busy });
        fake.advance(180);
        busy = true;
        fake.advance(80);
        expect(fake.showing()).toBe('day');
        await expect(handle.done).resolves.toBe('interrupted');

        const blocked = fakeScene();
        const never = playSquareStutter(blocked.scene, { reducedMotion: false, look: LOOK, interrupted: () => true });
        await expect(never.done).resolves.toBe('interrupted');
        expect(blocked.tints).toHaveLength(0);
        expect(blocked.shake).not.toHaveBeenCalled();
    });

    it('cancel takes the grade down at once and fires nothing after', async () => {
        const fake = fakeScene();
        const handle = playSquareStutter(fake.scene, { reducedMotion: false, look: LOOK });
        expect(fake.showing()).toBe('dusk');
        handle.cancel();
        expect(fake.showing()).toBe('day');
        const made = fake.tints.length;
        fake.advance(2_000);
        expect(fake.tints).toHaveLength(made);
        await expect(handle.done).resolves.toBe('cancelled');
    });
});
