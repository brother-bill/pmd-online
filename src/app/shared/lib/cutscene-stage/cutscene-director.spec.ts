import { vi } from 'vitest';
import type Phaser from 'phaser';
import { CutsceneDirector } from './cutscene-director';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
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

describe('CutsceneDirector.activeEmotes (gap 5 of the 2026-11-18 parity audit)', () => {
    /** A glyph that hears its own destroy, as a Phaser game object does; the hold is a timer the spec ends. */
    function emoteScene() {
        const { scene, glyphs } = fakeScene();
        const add = scene.add as unknown as { text: (x: number, y: number, text: string) => FakeGlyph };
        const make = add.text;
        add.text = (x, y, text) => {
            const glyph = make(x, y, text) as FakeGlyph & { active: boolean; once: (event: string, fn: () => void) => void };
            const heard: (() => void)[] = [];
            glyph.active = true;
            glyph.once = (_event, fn) => void heard.push(fn);
            glyph.destroy = () => {
                glyph.destroyed = true;
                glyph.active = false;
                for (const fn of heard) fn();
            };
            return glyph;
        };
        const holds: (() => void)[] = [];
        (scene as unknown as { time: unknown }).time = { delayedCall: (_ms: number, fn: () => void) => void holds.push(fn) };
        return { scene, glyphs, holds };
    }

    it('lists each glyph up, over the feet of the body it pops over as that body stands now, until it fades', async () => {
        const { scene, holds } = emoteScene();
        const director = new CutsceneDirector(scene);
        const partner = { x: 40, y: 80, displayHeight: 30 };
        expect(director.activeEmotes()).toEqual([]);
        const done = director.emote(partner, '!');
        await Promise.resolve();
        expect(director.activeEmotes()).toEqual([{ glyph: '!', color: '#fff23c', x: 40, y: 80 }]);
        partner.x = 56;
        expect(director.activeEmotes()[0].x).toBe(56);
        holds.shift()!();
        await done;
        expect(director.activeEmotes()).toEqual([]);
    });

    it("carries the glyph's own colour", async () => {
        const { scene } = emoteScene();
        const director = new CutsceneDirector(scene);
        void director.emote({ x: 0, y: 0 }, '…', 700, '#ffffff');
        await Promise.resolve();
        expect(director.activeEmotes()).toEqual([{ glyph: '…', color: '#ffffff', x: 0, y: 0 }]);
    });
});
