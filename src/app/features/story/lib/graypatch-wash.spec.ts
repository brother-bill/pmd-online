import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { GRAYPATCH_WASH_COLOR, GraypatchWash } from './graypatch-wash';

interface TweenConfig {
    targets: { value: number };
    value: number;
    duration: number;
    onUpdate?: () => void;
    onComplete?: () => void;
}

/** Tweens held until the spec steps them: `run(i, t)` lerps, `finish(i)` lands. */
function tweenHarness() {
    const tweens: (TweenConfig & { from: number; stopped: boolean })[] = [];
    return {
        tweens,
        add: (cfg: TweenConfig) => {
            const entry = { ...cfg, from: cfg.targets.value, stopped: false };
            tweens.push(entry);
            return { stop: () => void (entry.stopped = true) };
        },
        run(index: number, t: number) {
            const tw = tweens[index]!;
            tw.targets.value = tw.from + (tw.value - tw.from) * t;
            tw.onUpdate?.();
        },
        finish(index: number) {
            const tw = tweens[index]!;
            tw.targets.value = tw.value;
            tw.onComplete?.();
        },
    };
}

function shapeStub() {
    const shape = {
        alpha: 1,
        depth: 0,
        destroyed: false,
        ellipses: [] as number[][],
        setScrollFactor: () => shape,
        setDepth: (d: number) => ((shape.depth = d), shape),
        setAlpha: (a: number) => ((shape.alpha = a), shape),
        destroy: () => void (shape.destroyed = true),
        clear: () => shape,
        fillStyle: () => shape,
        fillEllipse: (...args: number[]) => (shape.ellipses.push(args), shape),
    };
    return shape;
}

/** A Canvas-renderer / jsdom-mock scene: no `renderer.gl`, no camera filters. */
function canvasScene() {
    const harness = tweenHarness();
    const rects: (ReturnType<typeof shapeStub> & { color: number })[] = [];
    const graphics: ReturnType<typeof shapeStub>[] = [];
    const events = new TestEventEmitter();
    const scene = {
        cameras: { main: { width: 800, height: 450 } },
        add: {
            rectangle: (_x: number, _y: number, _w: number, _h: number, color: number) => {
                const rect = Object.assign(shapeStub(), { color });
                rects.push(rect);
                return rect;
            },
            graphics: () => {
                const g = shapeStub();
                graphics.push(g);
                return g;
            },
        },
        tweens: { add: harness.add },
        events,
    } as unknown as Phaser.Scene;
    return { scene, harness, rects, graphics, events };
}

/** A WebGL scene whose camera filter list records what is added and removed. */
function webglScene() {
    const harness = tweenHarness();
    const events = new TestEventEmitter();
    const colorMatrix = () => {
        const matrix = {
            alpha: 1,
            calls: [] as string[],
            grayscale: (v: number) => (matrix.calls.push(`grayscale(${v})`), matrix),
            brightness: (v: number) => (matrix.calls.push(`brightness(${v})`), matrix),
        };
        return { colorMatrix: matrix };
    };
    const filterList = (): {
        list: object[];
        removed: object[];
        cleared: number;
        [k: string]: unknown;
    } => {
        const fl = {
            list: [] as object[],
            removed: [] as object[],
            cleared: 0,
            addColorMatrix: () => {
                const f = colorMatrix();
                fl.list.push(f);
                return f;
            },
            addVignette: (x: number, y: number, radius: number, strength: number, color: number) => {
                const f = { kind: 'vignette', x, y, radius, strength, color };
                fl.list.push(f);
                return f;
            },
            addMask: (mask: unknown) => {
                const f = { kind: 'mask', mask };
                fl.list.push(f);
                return f;
            },
            addParallelFilters: () => {
                const f = { kind: 'parallel', top: filterList(), bottom: filterList(), blend: { destroy: vi.fn() } };
                fl.list.push(f);
                return f;
            },
            remove: (f: object) => {
                fl.list.splice(fl.list.indexOf(f), 1);
                fl.removed.push(f);
                return fl;
            },
            clear: () => {
                fl.cleared++;
                fl.list.length = 0;
                return fl;
            },
        };
        return fl;
    };
    const internal = filterList();
    const maskGraphics: ReturnType<typeof shapeStub>[] = [];
    const scene = {
        renderer: { gl: {} },
        cameras: { main: { width: 800, height: 450, filters: { internal, external: filterList() } } },
        add: { rectangle: vi.fn(), graphics: vi.fn() },
        make: {
            graphics: () => {
                const g = shapeStub();
                maskGraphics.push(g);
                return g;
            },
        },
        tweens: { add: harness.add },
        events,
    } as unknown as Phaser.Scene;
    return { scene, harness, internal, maskGraphics, events };
}

describe('GraypatchWash — fallback (no WebGL camera filters)', () => {
    it('draws the old flat wash, its alpha scaled by the amount', async () => {
        const { scene, harness, rects } = canvasScene();
        const wash = new GraypatchWash(scene);
        expect(wash.mode).toBe('overlay');
        expect(wash.active).toBe(false);

        const done = wash.wash(1, 600);
        expect(rects).toHaveLength(1);
        expect(rects[0]!.color).toBe(GRAYPATCH_WASH_COLOR);
        expect(rects[0]!.alpha).toBe(0);
        harness.run(0, 0.5);
        expect(rects[0]!.alpha).toBeCloseTo(0.2);
        harness.finish(0);
        await done;
        expect(rects[0]!.alpha).toBeCloseTo(0.4);
        expect(wash.snapshot()).toEqual({ active: true, amount: 1, mode: 'overlay', region: false });
    });

    it('heal tweens back to nothing, takes the overlay down and resolves', async () => {
        const { scene, harness, rects } = canvasScene();
        const wash = new GraypatchWash(scene);
        await wash.wash(1, 0);
        const healed = wash.heal(900);
        expect(harness.tweens[0]!.duration).toBe(900);
        harness.finish(0);
        await healed;
        expect(rects[0]!.destroyed).toBe(true);
        expect(wash.active).toBe(false);
        expect(wash.amount).toBe(0);
    });

    it('a region draws a feathered ellipse instead of a full-screen rectangle', async () => {
        const { scene, rects, graphics } = canvasScene();
        const wash = new GraypatchWash(scene, {
            region: { x: 100, y: 200, radiusX: 40, radiusY: 20 },
            overlayDepth: 2.5,
        });
        await wash.wash(1, 0);
        expect(rects).toHaveLength(0);
        expect(graphics).toHaveLength(1);
        expect(graphics[0]!.depth).toBe(2.5);
        // Outermost ring is the region itself, centred on it
        expect(graphics[0]!.ellipses[0]).toEqual([100, 200, 80, 40]);
        expect(graphics[0]!.ellipses.length).toBeGreaterThan(1);
    });

    it('a superseded wash resolves at once and the new target wins', async () => {
        const { scene, harness } = canvasScene();
        const wash = new GraypatchWash(scene);
        let firstDone = false;
        void wash.wash(1, 600).then(() => (firstDone = true));
        harness.run(0, 0.5);
        const second = wash.heal(300);
        await Promise.resolve();
        expect(firstDone).toBe(true);
        expect(harness.tweens[0]!.stopped).toBe(true);
        harness.finish(1);
        await second;
        expect(wash.active).toBe(false);
    });

    it('scene shutdown destroys it, and destroy settles a pending tween', async () => {
        const { scene, rects, events } = canvasScene();
        const wash = new GraypatchWash(scene);
        const pending = wash.wash(1, 600);
        events.emit('shutdown');
        await pending;
        expect(rects[0]!.destroyed).toBe(true);
        expect(wash.active).toBe(false);
        expect(events.listenerCount('shutdown')).toBe(0);
        // Inert afterwards
        await wash.wash(1, 0);
        expect(rects).toHaveLength(1);
    });
});

describe('GraypatchWash — the reveal cue', () => {
    it('fires once as a heal starts, before the colour has come back', async () => {
        const { scene, harness } = canvasScene();
        const revealCue = vi.fn();
        const wash = new GraypatchWash(scene, { revealCue });
        await wash.wash(1, 0);
        expect(revealCue).not.toHaveBeenCalled();

        const healed = wash.heal(900);
        expect(revealCue).toHaveBeenCalledOnce();
        expect(wash.amount).toBe(1);
        harness.finish(0);
        await healed;
        expect(revealCue).toHaveBeenCalledOnce();
    });

    it('a silent heal gives the colour back without it', async () => {
        const { scene, harness } = canvasScene();
        const revealCue = vi.fn();
        const wash = new GraypatchWash(scene, { revealCue });
        await wash.wash(0.55, 0);
        const healed = wash.heal(600, { silent: true });
        harness.finish(0);
        await healed;
        expect(wash.active).toBe(false);
        expect(revealCue).not.toHaveBeenCalled();
    });

    it('says nothing with no gray to lift: a clear view, a heal already under way, a destroyed wash', async () => {
        const { scene, harness } = canvasScene();
        const revealCue = vi.fn();
        const wash = new GraypatchWash(scene, { revealCue });
        await wash.heal(0);
        expect(revealCue).not.toHaveBeenCalled();

        await wash.wash(1, 0);
        void wash.heal(900);
        harness.run(0, 0.3);
        void wash.heal(400);
        expect(revealCue).toHaveBeenCalledOnce();

        await wash.wash(1, 0);
        wash.destroy();
        await wash.heal(900);
        expect(revealCue).toHaveBeenCalledOnce();
    });

    it('a partial heal mid-wash still counts: the gray was coming in', async () => {
        const { scene, harness } = canvasScene();
        const revealCue = vi.fn();
        const wash = new GraypatchWash(scene, { revealCue });
        void wash.wash(1, 600);
        harness.run(0, 0.4);
        void wash.heal(900);
        expect(revealCue).toHaveBeenCalledOnce();
    });
});

describe('GraypatchWash — camera filters (WebGL)', () => {
    it('adds a grayscale ColorMatrix and a cool vignette, both driven by the amount', async () => {
        const { scene, harness, internal } = webglScene();
        const wash = new GraypatchWash(scene);
        expect(wash.mode).toBe('filter');

        const done = wash.wash(0.8, 600);
        const [cm, vignette] = internal.list as [
            { colorMatrix: { alpha: number; calls: string[] } },
            { kind: string; radius: number; strength: number },
        ];
        expect(cm.colorMatrix.calls).toEqual(['grayscale(1)', 'brightness(0.92)']);
        expect(cm.colorMatrix.alpha).toBe(0);
        expect(vignette.kind).toBe('vignette');
        expect(vignette.radius).toBeGreaterThan(Math.SQRT1_2); // reaches the corners
        expect(vignette.strength).toBe(0);

        harness.run(0, 0.5);
        expect(cm.colorMatrix.alpha).toBeCloseTo(0.4);
        harness.finish(0);
        await done;
        expect(cm.colorMatrix.alpha).toBeCloseTo(0.8);
        expect(vignette.strength).toBeGreaterThan(0);
        expect(wash.snapshot()).toMatchObject({ active: true, amount: 0.8, mode: 'filter' });
        expect(scene.add.rectangle).not.toHaveBeenCalled();
    });

    it('heal removes both filters from the camera', async () => {
        const { scene, harness, internal } = webglScene();
        const wash = new GraypatchWash(scene);
        await wash.wash(1, 0);
        const added = [...internal.list];
        const healed = wash.heal(500);
        harness.finish(0);
        await healed;
        expect(internal.list).toHaveLength(0);
        expect(internal.removed).toEqual(added);
        expect(wash.active).toBe(false);
    });

    it('a region desaturates only a masked branch, blended back over the original', async () => {
        const { scene, internal, maskGraphics } = webglScene();
        const wash = new GraypatchWash(scene, { region: { x: 10, y: 20, radiusX: 30, radiusY: 15 } });
        await wash.wash(1, 0);
        expect(internal.list).toHaveLength(1); // no vignette for a region by default
        const parallel = internal.list[0] as {
            kind: string;
            top: { list: { kind?: string; mask?: unknown; colorMatrix?: { alpha: number } }[]; cleared: number };
            bottom: { cleared: number };
            blend: { destroy: () => void };
        };
        expect(parallel.kind).toBe('parallel');
        expect(parallel.top.list[0]!.colorMatrix!.alpha).toBe(1);
        expect(parallel.top.list[1]!.kind).toBe('mask');
        expect(parallel.top.list[1]!.mask).toBe(maskGraphics[0]);
        expect(maskGraphics[0]!.ellipses[0]).toEqual([10, 20, 60, 30]);

        wash.destroy();
        expect(parallel.top.cleared).toBe(1);
        expect(parallel.bottom.cleared).toBe(1);
        expect(parallel.blend.destroy).toHaveBeenCalled();
        expect(internal.removed).toEqual([parallel]);
        expect(maskGraphics[0]!.destroyed).toBe(true);
    });

    it('a camera torn down first (null filter list) does not throw on destroy', async () => {
        const { scene, internal } = webglScene();
        const wash = new GraypatchWash(scene);
        await wash.wash(1, 0);
        (internal as { list: unknown }).list = null;
        expect(() => wash.destroy()).not.toThrow();
        expect(wash.active).toBe(false);
    });

    it('falls back to the overlay when the camera has filters but the renderer is Canvas', async () => {
        const { scene } = webglScene();
        (scene as unknown as { renderer: object }).renderer = {};
        const rect = { setScrollFactor: () => rect, setDepth: () => rect, setAlpha: () => rect, destroy: vi.fn() };
        (scene.add.rectangle as ReturnType<typeof vi.fn>).mockReturnValue(rect);
        const wash = new GraypatchWash(scene);
        expect(wash.mode).toBe('overlay');
        await wash.wash(1, 0);
        expect(scene.add.rectangle).toHaveBeenCalledOnce();
    });
});
