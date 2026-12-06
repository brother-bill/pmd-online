import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { SPARKLE_GOLD } from '../../../shared/lib/cutscene-stage/cutscene-director';
import {
    glintAlpha,
    playShinySparkle,
    SHINY_SPARKLE_DEPTH,
    sparkleCenter,
    sparkleRing,
    type SparkleTarget,
} from './shiny-sparkle';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The sparkle off a wild shiny's first sight (owner 2026-12-06): gold ✦
 * rings with motion on, and under reduced motion one ✦ that only fades, never
 * moves or grows, riding over the sprite.
 */

interface FakeGlyph {
    text: string;
    x: number;
    y: number;
    scale: number;
    alpha: number;
    depth: number;
    color: unknown;
    active: boolean;
    destroyed: boolean;
}

type TweenConfig = Record<string, unknown> & {
    onComplete?: () => void;
    onUpdate?: (tween: { getValue(): number }) => void;
};

/** Tweens complete inline; a counter steps through the values the spec asks for. */
function fakeScene(counterSteps: number[] = [], opts: { holdCounters?: boolean } = {}) {
    const tweens: TweenConfig[] = [];
    const counters: TweenConfig[] = [];
    const glyphs: FakeGlyph[] = [];
    const delays: number[] = [];
    let active = true;
    const scene = {
        sys: { isActive: () => active },
        add: {
            text: (x: number, y: number, text: string, style: Record<string, unknown>) => {
                const glyph = {
                    text, x, y, scale: 1, alpha: 1, depth: 0, color: style['color'], active: true, destroyed: false,
                } as FakeGlyph;
                const api = {
                    setText: () => api,
                    setOrigin: () => api,
                    setScale: (scale: number) => ((glyph.scale = scale), api),
                    setDepth: (depth: number) => ((glyph.depth = depth), api),
                    setAlpha: (alpha: number) => ((glyph.alpha = alpha), api),
                    setPosition: (px: number, py: number) => ((glyph.x = px), (glyph.y = py), api),
                    destroy: () => {
                        glyph.destroyed = true;
                        glyph.active = false;
                    },
                    get active() {
                        return glyph.active;
                    },
                };
                glyphs.push(glyph);
                return api;
            },
        },
        tweens: {
            add: (config: TweenConfig) => {
                tweens.push(config);
                config.onComplete?.();
            },
            addCounter: (config: TweenConfig) => {
                counters.push(config);
                for (const value of counterSteps) config.onUpdate?.({ getValue: () => value });
                if (!opts.holdCounters) config.onComplete?.();
            },
        },
        time: {
            delayedCall: (ms: number, fn: () => void) => {
                delays.push(ms);
                fn();
            },
        },
    } as unknown as Phaser.Scene;
    return { scene, tweens, counters, glyphs, delays, shutDown: () => void (active = false) };
}

const BODY: SparkleTarget = { x: 100, y: 200, displayHeight: 40 };

describe('sparkleRing — the burst, evenly spaced and never rolled', () => {
    it('centers a little above the middle of the body and starts straight up', () => {
        expect(sparkleCenter(BODY)).toEqual({ x: 100, y: 188 });
        const ring = sparkleRing({ x: 0, y: 0 }, 4, 10).map(p => [Math.round(p.x), Math.round(p.y)]);
        expect(ring).toEqual([[0, -10], [10, 0], [0, 10], [-10, 0]]);
    });
});

describe('playShinySparkle — motion on', () => {
    it('bursts every wave of gold stars off the body, above the darkness mask, and cleans each one up', async () => {
        const { scene, tweens, glyphs, delays } = fakeScene();
        await playShinySparkle(scene, () => BODY, false);
        const { stars, waves, waveGapMs } = BALANCE.shinySighting;
        expect(glyphs).toHaveLength(stars * waves);
        expect(glyphs.every(g => g.text === '✦' && g.color === SPARKLE_GOLD.color)).toBe(true);
        expect(glyphs.every(g => g.depth === SHINY_SPARKLE_DEPTH && g.destroyed)).toBe(true);
        expect(SHINY_SPARKLE_DEPTH).toBeGreaterThan(900);
        // Every star flies out, grows and fades, bright until late in its flight
        expect(tweens.every(t => typeof t['x'] === 'number' && (t['scale'] as number) > 1)).toBe(true);
        expect(tweens.every(t => JSON.stringify(t['alpha']) === JSON.stringify({ value: 0, ease: 'Cubic.easeIn' }))).toBe(true);
        // The later waves wait their gap
        expect(delays).toEqual(Array.from({ length: waves - 1 }, (_, i) => (i + 1) * waveGapMs));
    });

    it('a body gone before a wave starts draws nothing more, and the sparkle still ends', async () => {
        const { scene, glyphs } = fakeScene();
        await playShinySparkle(scene, () => null, false);
        expect(glyphs).toHaveLength(0);
    });

    it('a scene no longer running draws nothing', async () => {
        const { scene, glyphs, shutDown } = fakeScene();
        shutDown();
        await playShinySparkle(scene, () => BODY, false);
        expect(glyphs).toHaveLength(0);
    });
});

describe('playShinySparkle — reduced motion', () => {
    it('one star that only fades: no burst, no scale, nothing flying', async () => {
        const { glintInMs, glintHoldMs, glintOutMs } = BALANCE.shinySighting;
        const { scene, tweens, counters, glyphs } = fakeScene([0, glintInMs / 2, glintInMs + 1]);
        await playShinySparkle(scene, () => BODY, true);
        expect(tweens).toHaveLength(0);
        expect(counters).toHaveLength(1);
        expect(counters[0]['duration']).toBe(glintInMs + glintHoldMs + glintOutMs);
        expect(glyphs).toHaveLength(1);
        expect(glyphs[0].scale).toBe(1);
        expect(glyphs[0].destroyed).toBe(true);
    });

    it('rides over the sprite\'s head as it walks, rather than moving on its own', async () => {
        let body: SparkleTarget = BODY;
        const { scene, counters, glyphs } = fakeScene([], { holdCounters: true });
        const done = playShinySparkle(scene, () => body, true);
        // Over the head: the sparkle's center, 0.3 of the frame higher
        expect([glyphs[0].x, glyphs[0].y]).toEqual([100, 176]);
        body = { x: 124, y: 200, displayHeight: 40 };
        counters[0].onUpdate?.({ getValue: () => 10 });
        expect([glyphs[0].x, glyphs[0].y]).toEqual([124, 176]);
        counters[0].onComplete?.();
        await done;
        expect(glyphs[0].destroyed).toBe(true);
    });

    it('fades up, holds and fades out: one rise and one fall', () => {
        const { glintInMs, glintHoldMs, glintOutMs } = BALANCE.shinySighting;
        expect(glintAlpha(0)).toBe(0);
        expect(glintAlpha(glintInMs / 2)).toBeCloseTo(0.5);
        expect(glintAlpha(glintInMs)).toBe(1);
        expect(glintAlpha(glintInMs + glintHoldMs)).toBe(1);
        expect(glintAlpha(glintInMs + glintHoldMs + glintOutMs / 2)).toBeCloseTo(0.5);
        expect(glintAlpha(glintInMs + glintHoldMs + glintOutMs)).toBe(0);
        // Well under three changes a second (WCAG 2.3.1): the whole glint is one pulse
        expect(glintInMs + glintHoldMs + glintOutMs).toBeGreaterThan(1000 / 3);
    });
});
