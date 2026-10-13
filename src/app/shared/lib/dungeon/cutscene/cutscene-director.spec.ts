import { vi } from 'vitest';
import type Phaser from 'phaser';
import { CutsceneDirector } from './cutscene-director';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/** A glyph as `scene.add.text` hands it to `addCrispText`. */
interface FakeGlyph {
    text: string;
    x: number;
    y: number;
    scale: number;
    alpha: number;
    destroyed: boolean;
    setText(): FakeGlyph;
    setOrigin(): FakeGlyph;
    setScale(scale: number): FakeGlyph;
    setDepth(): FakeGlyph;
    destroy(): void;
}

/** Tweens land their end state and complete inline. */
function fakeScene(): { scene: Phaser.Scene; tweens: Record<string, unknown>[]; glyphs: FakeGlyph[] } {
    const tweens: Record<string, unknown>[] = [];
    const glyphs: FakeGlyph[] = [];
    const scene = {
        add: {
            text: (x: number, y: number, text: string) => {
                const glyph: FakeGlyph = {
                    text,
                    x,
                    y,
                    scale: 1,
                    alpha: 1,
                    destroyed: false,
                    setText: () => glyph,
                    setOrigin: () => glyph,
                    setScale: (scale: number) => ((glyph.scale = scale), glyph),
                    setDepth: () => glyph,
                    destroy: () => void (glyph.destroyed = true),
                };
                glyphs.push(glyph);
                return glyph;
            },
        },
        tweens: {
            add: (config: Record<string, unknown> & { onComplete?: () => void }) => {
                tweens.push(config);
                const target = config['targets'] as Record<string, unknown>;
                for (const prop of ['x', 'y', 'alpha', 'scale']) {
                    if (typeof config[prop] === 'number') target[prop] = config[prop];
                }
                config.onComplete?.();
            },
        },
    } as unknown as Phaser.Scene;
    return { scene, tweens, glyphs };
}

describe('CutsceneDirector.sparkle', () => {
    it('bursts an even ring of sparkles off the head and cleans every one up', async () => {
        const { scene, tweens, glyphs } = fakeScene();
        await new CutsceneDirector(scene).sparkle({ x: 100, y: 200, displayHeight: 40 }, 4, 20);

        expect(glyphs).toHaveLength(4);
        expect(glyphs.every(glyph => glyph.text === '✦' && glyph.destroyed)).toBe(true);
        // Start at the head (y - 0.3 × height), end on a 20px ring — up, right, down, left
        const ends = tweens.map(t => [Math.round(t['x'] as number), Math.round(t['y'] as number)]);
        expect(ends).toEqual([
            [100, 168],
            [120, 188],
            [100, 208],
            [80, 188],
        ]);
        expect(tweens.every(t => t['alpha'] === 0)).toBe(true);
    });

    it('is the same burst every time — no dice', async () => {
        const runs: unknown[] = [];
        for (let i = 0; i < 2; i++) {
            const { scene, tweens } = fakeScene();
            await new CutsceneDirector(scene).sparkle({ x: 0, y: 0 });
            runs.push(tweens.map(t => [t['x'], t['y'], t['delay']]));
        }
        expect(runs[0]).toEqual(runs[1]);
    });
});
