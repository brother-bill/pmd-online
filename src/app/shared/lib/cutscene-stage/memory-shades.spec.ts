import { describe, expect, it, vi } from 'vitest';
import { StoryScript } from '../../../features/story/lib/story-script';
import { placeStoryActor } from '../../../features/story/scenes/story-backdrops';
import { BACKDROP_UNDER_CAST_DEPTH, type BackdropPoint, type HeldBlack } from '../../../features/story/scenes/story-staging';
import { MemoryShades, SILHOUETTE_LOOK, type MemoryShadesHost } from './memory-shades';
import { CROSSING_SHAPES } from '../../../features/dungeon/scenes/keeper-scenes.act4';

/**
 * Calyrex's crossing (owner playtest 2026-11-29): remembered shapes stood on
 * a blank stage, each the hero's or the Partner's own sprite filled with one
 * ink and lit from behind; hopped (the little dance), walked, faded, and
 * taken down with the black. The held black here is a stage whose point IS
 * the screen point (scale 1), and tweens land at once.
 */

interface Fake {
    x: number;
    y: number;
    alpha: number;
    active: boolean;
    tint?: number;
    [method: string]: unknown;
}

function fake(x = 0, y = 0): Fake {
    const object: Fake = { x, y, alpha: 1, active: true };
    const chain = (fn: (...args: never[]) => void) => (...args: never[]) => (fn(...args), object);
    Object.assign(object, {
        setTint: chain((tint: number) => void (object.tint = tint)),
        setTintMode: chain(() => undefined),
        setVisible: chain(() => undefined),
        setScrollFactor: chain(() => undefined),
        setDepth: chain(() => undefined),
        setBlendMode: chain(() => undefined),
        setAlpha: chain((alpha: number) => void (object.alpha = alpha)),
        fillStyle: chain(() => undefined),
        fillCircle: chain(() => undefined),
        destroy: vi.fn(() => void (object.active = false)),
    });
    return object;
}

function held(canStage: boolean): HeldBlack {
    return {
        hasBackdrop: false,
        canStage,
        place: async (obj: unknown, at: BackdropPoint) => {
            Object.assign(obj as Fake, { x: at.x, y: at.y });
            return canStage;
        },
        screenPoint: (at: BackdropPoint) => (canStage ? { ...at } : null),
        moveTo: async (obj: unknown, at: BackdropPoint) => void Object.assign(obj as Fake, { x: at.x, y: at.y }),
    } as unknown as HeldBlack;
}

function harness() {
    const spawned: {
        species: string;
        sprite: Fake;
        driver: { setIdle: ReturnType<typeof vi.fn>; playWalk: ReturnType<typeof vi.fn>; holdFrame: ReturnType<typeof vi.fn>; playNamed: ReturnType<typeof vi.fn> };
        destroy: ReturnType<typeof vi.fn>;
    }[] = [];
    const lights: Fake[] = [];
    const ctx = {
        script: new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
            partner: { species: 'Eevee', dexNo: 133, name: 'Pal' },
        }),
        bossTile: { x: 5, y: 5 },
        spawn: vi.fn(async (species: string) => {
            const driver = {
                setIdle: vi.fn(),
                playWalk: vi.fn(),
                pinDepth: vi.fn(),
                holdFrame: vi.fn(() => true),
                playNamed: vi.fn(),
                hasAnimationInManifest: () => true,
                getAnimDurationMs: () => 300,
            };
            const actor = { species, sprite: fake(), shadow: fake(), driver, destroy: vi.fn() };
            spawned.push(actor);
            return actor;
        }),
        scene: {
            time: { delayedCall: (_ms: number, done: () => void) => done() },
            add: {
                graphics: (at: { x: number; y: number }) => {
                    const light = fake(at.x, at.y);
                    lights.push(light);
                    return light;
                },
            },
            tweens: {
                add: vi.fn((config: { targets: Fake | Fake[]; onComplete?: () => void; [prop: string]: unknown }) => {
                    const { targets, onComplete, duration: _d, ease: _e, yoyo, ...props } = config;
                    // A yoyo comes back where it started.
                    if (!yoyo) for (const target of [targets].flat()) Object.assign(target, props);
                    onComplete?.();
                }),
                killTweensOf: vi.fn(),
            },
        },
    } as unknown as MemoryShadesHost;
    return { ctx, spawned, lights };
}

const STAGING = { place: placeStoryActor, lightDepth: BACKDROP_UNDER_CAST_DEPTH };

describe('MemoryShades', () => {
    it("stands the crossing's figures in the hero's and the Partner's own shapes, inked, each lit from behind", async () => {
        const h = harness();
        const shades = new MemoryShades<HeldBlack>(h.ctx, false, STAGING);
        const stage = held(true);
        await shades.stand(stage, CROSSING_SHAPES.you);
        await shades.stand(stage, CROSSING_SHAPES.them);
        await shades.stand(stage, CROSSING_SHAPES.well);
        expect(h.spawned.map(actor => actor.species)).toEqual(['Pikachu', 'Pikachu', 'Eevee']);
        for (const actor of h.spawned) expect(actor.sprite.tint).toBe(SILHOUETTE_LOOK.ink);
        expect(h.spawned.map(actor => ({ x: actor.sprite.x, y: actor.sprite.y }))).toEqual([CROSSING_SHAPES.you.at, CROSSING_SHAPES.them.at, CROSSING_SHAPES.well.at]);
        expect(h.lights.map(light => ({ x: light.x, y: light.y }))).toEqual([CROSSING_SHAPES.you.at, CROSSING_SHAPES.them.at, CROSSING_SHAPES.well.at]);
        expect(h.lights.every(light => light.alpha === 1)).toBe(true);
    });

    it('does the little dance in place, walks to the far voice, and fades one figure out alone', async () => {
        const h = harness();
        const shades = new MemoryShades<HeldBlack>(h.ctx, false, STAGING);
        const stage = held(true);
        await shades.stand(stage, CROSSING_SHAPES.you);
        await shades.stand(stage, CROSSING_SHAPES.them);
        const [you, them] = h.spawned;
        await shades.act(stage, { shade: 'them', hop: 2 });
        expect({ x: them.sprite.x, y: them.sprite.y }).toEqual(CROSSING_SHAPES.them.at);
        expect(h.ctx.scene.tweens.add).toHaveBeenCalledWith(expect.objectContaining({ targets: them.sprite, yoyo: true }));
        await shades.act(stage, { shade: 'them', out: true });
        expect(them.destroy).toHaveBeenCalled();
        expect(h.lights[1].active).toBe(false);
        await shades.act(stage, { shade: 'you', to: CROSSING_SHAPES.toward, ms: 2600 });
        expect({ x: you.sprite.x, y: you.sprite.y }).toEqual(CROSSING_SHAPES.toward);
        expect(you.driver.playWalk).toHaveBeenCalledOnce();
        expect(h.lights[0]).toMatchObject(CROSSING_SHAPES.toward);
        expect(you.destroy).not.toHaveBeenCalled();
        await shades.release(900);
        expect(you.destroy).toHaveBeenCalled();
    });

    it('under Reduce motion nobody hops or walks: the figure is cut to its point', async () => {
        const h = harness();
        const shades = new MemoryShades<HeldBlack>(h.ctx, true, STAGING);
        const stage = held(true);
        await shades.stand(stage, CROSSING_SHAPES.you);
        await shades.act(stage, { shade: 'you', hop: 2 });
        expect(h.ctx.scene.tweens.add).not.toHaveBeenCalledWith(expect.objectContaining({ yoyo: true }));
        await shades.act(stage, { shade: 'you', to: CROSSING_SHAPES.toward });
        expect(h.spawned[0].driver.playWalk).not.toHaveBeenCalled();
        expect({ x: h.spawned[0].sprite.x, y: h.spawned[0].sprite.y }).toEqual(CROSSING_SHAPES.toward);
    });

    it('does the little dance in place: two held walk frames, a hop facing the way it faces, then rest', async () => {
        const h = harness();
        const shades = new MemoryShades<HeldBlack>(h.ctx, false, STAGING);
        const stage = held(true);
        await shades.stand(stage, { ...CROSSING_SHAPES.them, facing: 'up' });
        const [them] = h.spawned;
        them.driver.setIdle.mockClear();
        await shades.act(stage, { shade: 'them', dance: true });
        expect(them.driver.holdFrame.mock.calls).toEqual([['Walk', 'left', 1], ['Walk', 'right', 3]]);
        expect(them.driver.playNamed).toHaveBeenCalledExactlyOnceWith('Hop', 'up');
        expect(them.driver.setIdle).toHaveBeenLastCalledWith('up');
        // Danced where it stands: the figure and its light have not moved, and no lift was tweened.
        expect({ x: them.sprite.x, y: them.sprite.y }).toEqual(CROSSING_SHAPES.them.at);
        expect(h.ctx.scene.tweens.add).not.toHaveBeenCalledWith(expect.objectContaining({ yoyo: true }));
        // Still inked: the dance plays frames, it never takes the silhouette's fill off.
        expect(them.sprite.tint).toBe(SILHOUETTE_LOOK.ink);
    });

    it('under Reduce motion the shade still does the two-step, with no hop', async () => {
        const h = harness();
        const shades = new MemoryShades<HeldBlack>(h.ctx, true, STAGING);
        const stage = held(true);
        await shades.stand(stage, CROSSING_SHAPES.you);
        await shades.act(stage, { shade: 'you', dance: true });
        expect(h.spawned[0].driver.holdFrame).toHaveBeenCalledTimes(2);
        expect(h.spawned[0].driver.playNamed).not.toHaveBeenCalled();
    });

    it('stands nobody on a black that cannot stage, and acts on nobody who is not there', async () => {
        const h = harness();
        const shades = new MemoryShades<HeldBlack>(h.ctx, false, STAGING);
        await shades.stand(held(false), CROSSING_SHAPES.you);
        await shades.stand(null, CROSSING_SHAPES.you);
        expect(h.ctx.spawn).not.toHaveBeenCalled();
        await expect(shades.act(held(true), { shade: 'you', hop: 1 })).resolves.toBeUndefined();
        shades.dismiss();
    });
});
