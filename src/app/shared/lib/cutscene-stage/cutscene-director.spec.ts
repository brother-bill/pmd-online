import { vi } from 'vitest';
import type Phaser from 'phaser';
import { CutsceneDirector } from './cutscene-director';
import { BALANCE } from '../../config/balance.config';
import { setReducedMotionOverride } from '../motion/reduced-motion';
import { MIN_FLASH_SPACING_MS, whiteFlashShape } from '../rendering/white-flash-curve';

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

describe('CutsceneDirector white flashes (owner R9: the one white flash)', () => {
    /** A camera whose flash and fade run when asked, and the waits the director asked for. */
    function flashScene() {
        const flashEffect = { alpha: 1, progress: 0, isRunning: false };
        const fadeEffect = { alpha: 0, progress: 0, isRunning: false, direction: true };
        const noop = () => undefined;
        const listeners = { on: noop, once: noop, off: noop };
        const flashes: number[] = [];
        const fades: [string, number][] = [];
        const main = {
            ...listeners,
            scene: { events: listeners },
            flashEffect,
            fadeEffect,
            flash: (ms: number) => {
                flashes.push(ms);
                flashEffect.isRunning = true;
            },
            fadeIn: (ms: number) => {
                fades.push(['in', ms]);
                Object.assign(fadeEffect, { isRunning: true, direction: false, alpha: 1 });
            },
            fadeOut: (ms: number) => {
                fades.push(['out', ms]);
                Object.assign(fadeEffect, { isRunning: true, direction: true, alpha: 0 });
            },
        };
        const waits: number[] = [];
        const scene = {
            cameras: { main },
            time: { delayedCall: (ms: number, fn: () => void) => (waits.push(ms), fn()) },
        } as unknown as Phaser.Scene;
        return { scene, main, flashes, fades, waits };
    }

    afterEach(() => setReducedMotionOverride(undefined));

    it('draws the shaped flash, never a full-white cut, with its sound each time', async () => {
        const { scene, main, flashes, waits } = flashScene();
        const onFlash = vi.fn();
        await new CutsceneDirector(scene, { onFlash }).flashWhite(2, 160, 120);
        const shape = whiteFlashShape(160, false);
        expect(flashes).toEqual([shape.totalMs, shape.totalMs]);
        expect(main.flashEffect.alpha).toBe(0);
        expect(onFlash).toHaveBeenCalledTimes(2);
        // Onset to onset, then the last one's whole fade.
        expect(waits).toEqual([shape.totalMs + 120, shape.totalMs]);
    });

    it('keeps two flashes a third of a second apart however short the gap', async () => {
        const { scene, waits } = flashScene();
        await new CutsceneDirector(scene).flashWhite(3, 1, 0);
        expect(waits.slice(0, 2).every(ms => ms >= MIN_FLASH_SPACING_MS)).toBe(true);
    });

    it('under reduced motion keeps the beat and its sound, as the faint wash', async () => {
        setReducedMotionOverride(true);
        const { scene, main, flashes, waits } = flashScene();
        const onFlash = vi.fn();
        await new CutsceneDirector(scene, { onFlash }).flashWhite(1, 180);
        expect(flashes).toHaveLength(1);
        expect(onFlash).toHaveBeenCalledOnce();
        expect(waits).toEqual([whiteFlashShape(180, true).totalMs]);
        // Phaser's flash starts at its own alpha 1; the shaper takes it to the wash's curve.
        expect(main.flashEffect.alpha).toBeLessThanOrEqual(BALANCE.whiteFlash.reducedMotionPeak);
    });

    it('fades to and from white at the length asked, onto the shared curve', async () => {
        const { scene, main, fades } = flashScene();
        const director = new CutsceneDirector(scene);
        void director.fadeToWhite(450);
        expect(fades).toEqual([['out', 450]]);
        // Shaped at once: the eased curve starts from no white.
        expect(main.fadeEffect.alpha).toBe(0);
        void director.fadeFromWhite(300);
        expect(fades.at(-1)).toEqual(['in', 300]);
        expect(main.fadeEffect.alpha).toBe(1);
    });
});

describe('CutsceneDirector.rumble (owner playtest 2026-11-29: the one soft shake)', () => {
    /** A scene whose camera is a recorder and whose clock the test moves. */
    function rumbleScene() {
        const clock = { now: 0 };
        const shakes: { duration: number; intensity: number }[] = [];
        const events = { on: vi.fn(), once: vi.fn(), off: vi.fn() };
        const effect = { isRunning: false, progress: 0, _offsetX: 0, _offsetY: 0 };
        const camera = {
            scene: { events },
            zoom: 5,
            shakeEffect: effect,
            on: vi.fn(),
            once: vi.fn(),
            off: vi.fn(),
            shake: (duration: number, intensity: number) => {
                shakes.push({ duration, intensity });
                // Each one plays out before the next ask (the cap and gap are under test, not stacking).
                effect.isRunning = false;
            },
        };
        const scene = { cameras: { main: camera }, time: clock } as unknown as Phaser.Scene;
        return { scene, clock, shakes };
    }

    afterEach(() => setReducedMotionOverride(undefined));

    it('plays a named strength on the camera\'s own shake at intensity 0 (the curve does the moving)', () => {
        const { scene, shakes } = rumbleScene();
        const ms = new CutsceneDirector(scene).rumble('light');
        expect(ms).toBe(BALANCE.cameraRumble.strengths.light.ms);
        expect(shakes).toEqual([{ duration: BALANCE.cameraRumble.strengths.light.ms, intensity: 0 }]);
    });

    it('none under reduced motion, the setting\'s or the scene\'s own', () => {
        const { scene, shakes } = rumbleScene();
        expect(new CutsceneDirector(scene).rumble('heavy', { reducedMotion: true })).toBe(0);
        setReducedMotionOverride(true);
        expect(new CutsceneDirector(scene).rumble('heavy')).toBe(0);
        expect(shakes).toHaveLength(0);
    });

    it('a burst is one bump: none within minGapMs of the last', () => {
        const { scene, clock, shakes } = rumbleScene();
        const director = new CutsceneDirector(scene);
        expect(director.rumble('nudge')).toBeGreaterThan(0);
        clock.now = BALANCE.cameraRumble.minGapMs - 1;
        expect(director.rumble('nudge')).toBe(0);
        clock.now = BALANCE.cameraRumble.minGapMs;
        expect(director.rumble('nudge')).toBeGreaterThan(0);
        expect(shakes).toHaveLength(2);
    });

    it('capped per scene: a director plays maxPerScene and no more; the next scene starts afresh', () => {
        const { scene, clock, shakes } = rumbleScene();
        const director = new CutsceneDirector(scene);
        for (let i = 0; i < BALANCE.cameraRumble.maxPerScene + 3; i++) {
            director.rumble('light');
            clock.now += BALANCE.cameraRumble.minGapMs;
        }
        expect(shakes).toHaveLength(BALANCE.cameraRumble.maxPerScene);
        expect(new CutsceneDirector(scene).rumble('light')).toBeGreaterThan(0);
    });
});

describe('CutsceneDirector.dance (the little dance, doc 71 §15 item 9)', () => {
    function dancer(facing?: 'up' | 'down') {
        const calls: string[] = [];
        const actor = {
            sprite: { active: true },
            driver: {
                ...(facing ? { facing } : {}),
                holdFrame: (name: string, direction: string, frame: number) => (calls.push(`hold ${name} ${direction} ${frame}`), true),
                getWalkFrameCount: () => 4,
                playNamed: (name: string, direction: string) => void calls.push(`play ${name} ${direction}`),
                setIdle: (direction: string) => void calls.push(`idle ${direction}`),
                hasAnimationInManifest: () => true,
                getAnimDurationMs: () => 300,
            },
        };
        return { actor, calls };
    }
    function timedScene() {
        const { scene } = fakeScene();
        const waits: number[] = [];
        Object.assign(scene, { time: { delayedCall: (ms: number, done: () => void) => (waits.push(ms), done()) } });
        return { scene, waits };
    }

    afterEach(() => setReducedMotionOverride(undefined));

    it("plays the one choreography on the scene's clock and rests the body facing the way it faced", async () => {
        const { scene, waits } = timedScene();
        const { actor, calls } = dancer('up');
        await expect(new CutsceneDirector(scene).dance(actor, { reducedMotion: false })).resolves.toEqual({ hopped: true });
        expect(calls).toEqual(['hold Walk left 1', 'hold Walk right 3', 'play Hop up', 'idle up']);
        expect(waits).toEqual([BALANCE.littleDance.stepMs, BALANCE.littleDance.stepMs, 300]);
    });

    it("under the player's Reduce motion is the two-step with no hop, facing down by default", async () => {
        setReducedMotionOverride(true);
        const { scene } = timedScene();
        const { actor, calls } = dancer();
        await new CutsceneDirector(scene).dance(actor);
        expect(calls).toEqual(['hold Walk left 1', 'hold Walk right 3', 'idle down']);
    });

    it('stops halfway when asked: the first step, then at rest', async () => {
        const { scene, waits } = timedScene();
        const { actor, calls } = dancer('up');
        await expect(new CutsceneDirector(scene).dance(actor, { reducedMotion: false, halfway: true })).resolves.toEqual({ hopped: false });
        expect(calls).toEqual(['hold Walk left 1', 'idle up']);
        expect(waits).toEqual([BALANCE.littleDance.stepMs]);
    });

    it('does nothing for a body with no driver, or one already gone', async () => {
        const { scene, waits } = timedScene();
        const director = new CutsceneDirector(scene);
        await expect(director.dance({ sprite: { active: true } })).resolves.toEqual({ hopped: false });
        const { actor, calls } = dancer();
        actor.sprite.active = false;
        await director.dance(actor);
        expect(calls).toEqual([]);
        expect(waits).toEqual([]);
    });
});
