import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { SCENE_PACK_FORMAT, SCENE_PACK_VERSION, type ScenePack, type ScenePackScene } from '@singularity/pmd-contracts';
import { STORY_LIGHT_TINTS } from '../../story/scenes/story-staging';
import { PAINTED_ANCHORS, paintedPoint, PAINTED_LEAD_PLACES } from '../lib/painted-anchors';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { PaintedPackStage, type PaintedLead, type PaintedStageDeps } from './painted-pack-stage';

/**
 * The painted stage (doc 90 §1.4, §2; PS-5) over a scene stand-in whose
 * tweens land at once: the blank stage held over the room, the cast pinned
 * at its anchors (the leads only in a scene that stages them), a walk to an
 * anchor, a black that hides the cast, a missing picture drawn as an empty
 * frame, a scene's light, and the room's music and everything else put
 * back when the stage comes down. The camera is 320 by 180 at zoom 1, so a
 * painting pixel is a screen pixel and a point reads as itself.
 */

interface FakeObject {
    x: number;
    y: number;
    alpha: number;
    visible: boolean;
    active: boolean;
    depth: number;
    scrollFactor: number;
    scaleX: number;
    displayHeight: number;
    [method: string]: unknown;
}

function fakeObject(x = 0, y = 0): FakeObject {
    const object = { x, y, alpha: 1, visible: true, active: true, depth: 0, scrollFactor: 1, scaleX: 1, displayHeight: 24 } as FakeObject;
    const chain = (fn: (...args: never[]) => void) => (...args: never[]) => (fn(...args), object);
    Object.assign(object, {
        setScrollFactor: chain((value: number) => void (object.scrollFactor = value)),
        setDepth: chain((value: number) => void (object.depth = value)),
        setAlpha: chain((value: number) => void (object.alpha = value)),
        setVisible: chain((value: boolean) => void (object.visible = value)),
        setPosition: chain((px: number, py: number) => void ((object.x = px), (object.y = py))),
        setScale: chain((value: number) => void (object.scaleX = value)),
        setOrigin: chain(() => undefined),
        setAngle: chain(() => undefined),
        setTint: chain(() => undefined),
        setTintMode: chain(() => undefined),
        setBlendMode: chain(() => undefined),
        lineStyle: chain(() => undefined),
        strokeRect: chain(() => undefined),
        fillStyle: chain(() => undefined),
        fillCircle: chain(() => undefined),
        destroy: vi.fn(() => void (object.active = false)),
    });
    return object;
}

function fakeScene() {
    const listeners = new Map<string, Set<() => void>>();
    const rectangles: FakeObject[] = [];
    const graphics: FakeObject[] = [];
    const scene = {
        cameras: { main: { width: 320, height: 180, zoom: 1, worldView: { y: 0 } } },
        add: {
            rectangle: (x: number, y: number) => {
                const rect = fakeObject(x, y);
                rectangles.push(rect);
                return rect;
            },
            image: () => fakeObject(),
            graphics: () => {
                const g = fakeObject();
                graphics.push(g);
                return g;
            },
        },
        tweens: {
            add: (config: { targets: object | object[]; duration?: number; onComplete?: () => void; [key: string]: unknown }) => {
                const { targets, duration: _duration, onComplete, ease: _ease, ...props } = config;
                for (const target of Array.isArray(targets) ? targets : [targets]) Object.assign(target, props);
                onComplete?.();
                return { stop: () => undefined };
            },
            killTweensOf: () => undefined,
        },
        textures: { exists: () => false },
        time: { delayedCall: (_ms: number, fn: () => void) => fn() },
        events: {
            on: (event: string, fn: () => void) => void (listeners.get(event) ?? listeners.set(event, new Set()).get(event)!).add(fn),
            off: (event: string, fn: () => void) => void listeners.get(event)?.delete(fn),
        },
    };
    return { scene: scene as unknown as Phaser.Scene, rectangles, graphics, listeners };
}

interface FakeActor {
    species: string;
    sprite: FakeObject;
    shadow: FakeObject;
    direction: string;
    driver: Record<string, unknown>;
    destroy: ReturnType<typeof vi.fn>;
    [key: string]: unknown;
}

function setup(pack: ScenePack, opts: { reducedMotion?: boolean; hero?: PaintedLead } = {}) {
    const { scene, rectangles, graphics, listeners } = fakeScene();
    const spawned: FakeActor[] = [];
    const cast = {
        spawn: vi.fn(async (species: string) => {
            const sprite = fakeObject();
            const actor: FakeActor = {
                species,
                sprite,
                shadow: fakeObject(),
                direction: 'down',
                moving: false,
                scriptTurns: 0,
                cast: { species },
                driver: { playWalk: vi.fn(), setIdle: vi.fn(), pinDepth: vi.fn(), preloadAnimations: vi.fn(async () => undefined), posed: false },
                face(direction: string) {
                    actor.direction = direction;
                },
                turnForTalk: vi.fn(),
                destroy: vi.fn(() => void (sprite.active = false)),
            };
            spawned.push(actor);
            return actor;
        }),
    };
    const director = {
        wait: vi.fn(async () => undefined),
        flashWhite: vi.fn(async () => undefined),
        rumble: vi.fn(() => 0),
        emote: vi.fn(async () => undefined),
        fadeToWhite: vi.fn(async () => undefined),
        fadeFromWhite: vi.fn(async () => undefined),
        panTo: vi.fn(async () => undefined),
        cancelled: false,
    };
    const music = { current: vi.fn(() => 'room-theme'), play: vi.fn(), stop: vi.fn() };
    const sfx = { play: vi.fn() };
    const deps: PaintedStageDeps = {
        scene,
        director: director as unknown as PaintedStageDeps['director'],
        cast: cast as unknown as PaintedStageDeps['cast'],
        pack,
        leads: { hero: opts.hero ?? { species: 'Pikachu', variant: { shiny: true } }, partner: { species: 'Eevee' } },
        music,
        sfx,
        reducedMotion: () => opts.reducedMotion === true,
        currentSpeaker: () => null,
        picture: async () => null,
        isActive: () => true,
    };
    const stage = new PaintedPackStage(deps);
    return { stage, spawned, director, music, sfx, rectangles, graphics, listeners, cast };
}

function pack(scenes: ScenePackScene[], cast: ScenePack['cast'] = [], images: ScenePack['images'] = []): ScenePack {
    return {
        format: SCENE_PACK_FORMAT,
        version: SCENE_PACK_VERSION,
        id: '00000000-0000-4000-8000-000000000000',
        title: { text: 'T' },
        lang: 'en',
        cast,
        premises: [],
        images,
        acts: [{ id: 'a', title: { text: 'A' }, scenes }],
        start: { act: 'a', scene: scenes[0]!.id },
    };
}

const scene = (id: string, extra: Partial<ScenePackScene> = {}): ScenePackScene => ({ id, title: { text: id }, stage: { blank: true }, blocks: [], ...extra });
const actOf = (p: ScenePack) => p.acts[0]!;

describe('PaintedPackStage', () => {
    it('pins the present cast at their anchors, and the leads only in a scene that stages them', async () => {
        const p = pack(
            [scene('talk'), scene('walk', { blocks: [{ kind: 'direction', do: 'walk', who: 'hero', to: { at: 'center' } }] })],
            [{ id: 'nib', species: 'Bidoof', present: true, place: { at: 'left', step: { x: 1, y: 0 } } }, { id: 'later', species: 'Mew' }],
        );
        const { stage, spawned } = setup(p);

        await stage.setScene(actOf(p), p.acts[0]!.scenes[0]!);
        expect(spawned.map(actor => actor.species)).toEqual(['Bidoof']);
        const nib = paintedPoint({ at: 'left', step: { x: 1, y: 0 } })!;
        expect([spawned[0]!.sprite.x, spawned[0]!.sprite.y]).toEqual([nib.x, nib.y]);
        expect(spawned[0]!.sprite.scrollFactor).toBe(0);

        await stage.setScene(actOf(p), p.acts[0]!.scenes[1]!);
        expect(spawned[0]!.destroy).toHaveBeenCalled();
        expect(spawned.slice(1).map(actor => actor.species).sort()).toEqual(['Bidoof', 'Pikachu']);
        const hero = spawned.find(actor => actor.species === 'Pikachu')!;
        const heroAt = paintedPoint(PAINTED_LEAD_PLACES.hero)!;
        expect([hero.sprite.x, hero.sprite.y]).toEqual([heroAt.x, heroAt.y]);
    });

    it.each<[string, SpriteVariant]>([
        ['Marowak-Alola', { form: '0001' }],
        ['Unown', { form: '0001' }],
        ['Bulbasaur', { shiny: true, look: '0001' }],
    ])('draws a %s lead in its whole coat, and a cast member in its own', async (species, variant) => {
        const p = pack(
            [scene('s', { blocks: [{ kind: 'direction', do: 'walk', who: 'hero', to: { at: 'center' } }] })],
            [{ id: 'nib', species: 'Bidoof', present: true }, { id: 'mew', species: 'Mew', shiny: true, present: true }],
        );
        const { stage, cast } = setup(p, { hero: { species, variant } });
        await stage.setScene(actOf(p), p.acts[0]!.scenes[0]!);
        const drawn = Object.fromEntries((cast.spawn.mock.calls as unknown[][]).map(call => [call[0], call[2]]));
        expect(drawn).toEqual({
            Bidoof: { footing: 'air' },
            Mew: { footing: 'air', variant: { shiny: true } },
            [species]: { footing: 'air', variant },
        });
    });

    it('brings a member on with `{ enter }`, walks it to an anchor, turns it toward another, and takes it off', async () => {
        const p = pack([scene('s')], [{ id: 'nib', species: 'Bidoof', present: true, place: { at: 'left' } }, { id: 'mew', species: 'Mew', place: { at: 'right' } }]);
        const { stage, spawned } = setup(p, { reducedMotion: true });
        await stage.setScene(actOf(p), p.acts[0]!.scenes[0]!);

        await stage.direct({ kind: 'direction', do: 'enter', who: 'mew' });
        const mew = spawned.find(actor => actor.species === 'Mew')!;
        expect([mew.sprite.x, mew.sprite.y]).toEqual([PAINTED_ANCHORS['right']!.x, PAINTED_ANCHORS['right']!.y]);

        await stage.direct({ kind: 'direction', do: 'walk', who: 'mew', to: { at: 'center' } });
        expect([mew.sprite.x, mew.sprite.y]).toEqual([PAINTED_ANCHORS['center']!.x, PAINTED_ANCHORS['center']!.y]);
        expect(mew.direction).toBe('left');

        await stage.direct({ kind: 'direction', do: 'face', who: 'nib', to: 'mew' });
        expect(spawned.find(actor => actor.species === 'Bidoof')!.direction).toBe('right');
        await stage.direct({ kind: 'direction', do: 'face', who: 'nib', to: 'up' });
        expect(spawned.find(actor => actor.species === 'Bidoof')!.direction).toBe('up');

        await stage.direct({ kind: 'direction', do: 'leave', who: 'mew' });
        expect(mew.destroy).toHaveBeenCalled();
    });

    it('pops a glyph over a body pinned with the painting, through the director', async () => {
        const p = pack([scene('s')], [{ id: 'nib', species: 'Bidoof', present: true }]);
        const { stage, director } = setup(p);
        await stage.setScene(actOf(p), p.acts[0]!.scenes[0]!);
        await stage.direct({ kind: 'direction', do: 'emote', who: 'nib', glyph: '!' });
        expect(director.emote).toHaveBeenCalledWith(expect.anything(), '!', expect.any(Number), undefined, expect.objectContaining({ scrollFactor: 0 }));
    });

    it('hides the cast under a `{ black }` and shows it again when the black lifts', async () => {
        const p = pack([scene('s')], [{ id: 'nib', species: 'Bidoof', present: true }]);
        const { stage, spawned } = setup(p);
        await stage.setScene(actOf(p), p.acts[0]!.scenes[0]!);
        await stage.direct({ kind: 'direction', do: 'black', on: true, memory: true });
        expect(spawned[0]!.sprite.visible).toBe(false);
        await stage.direct({ kind: 'direction', do: 'black', on: false });
        expect(spawned[0]!.sprite.visible).toBe(true);
    });

    it('answers a picture this device lacks with its slot, and draws the empty frame', async () => {
        const slot = { id: 'pic', hash: 'b'.repeat(64), alt: { text: 'A well' }, width: 320, height: 180 };
        const p = pack([scene('s', { stage: { image: 'pic' } })], [], [slot]);
        const { stage, graphics } = setup(p);
        expect(await stage.setScene(actOf(p), p.acts[0]!.scenes[0]!)).toEqual({ missingPicture: slot });
        expect(graphics).toHaveLength(1);
    });

    it('tints a scene by its light and clears the tint for the next scene', async () => {
        const p = pack([scene('night', { light: 'night' }), scene('day')]);
        const { stage, rectangles } = setup(p);
        await stage.setScene(actOf(p), p.acts[0]!.scenes[0]!);
        const tint = rectangles.filter(rect => rect.alpha === STORY_LIGHT_TINTS.night[0]!.alpha);
        expect(tint).toHaveLength(1);
        await stage.setScene(actOf(p), p.acts[0]!.scenes[1]!);
        expect(tint[0]!.active).toBe(false);
    });

    it('plays a scene\'s music and the room\'s own track back when the stage comes down, and leaves nothing behind', async () => {
        const p = pack([scene('s', { music: 'boss-theme' })], [{ id: 'nib', species: 'Bidoof', present: true }]);
        const { stage, music, spawned, listeners } = setup(p);
        await stage.setScene(actOf(p), p.acts[0]!.scenes[0]!);
        expect(music.play).toHaveBeenCalledWith('boss-theme', expect.anything());
        expect(listeners.get('update')?.size).toBe(1);

        await stage.strike();
        expect(music.play).toHaveBeenLastCalledWith('room-theme', expect.anything());
        expect(spawned[0]!.destroy).toHaveBeenCalled();
        expect(listeners.get('update')?.size).toBe(0);
        await stage.strike();
        expect(music.play).toHaveBeenCalledTimes(2);
    });

    it('leaves the music alone when no scene changes it', async () => {
        const p = pack([scene('s')]);
        const { stage, music } = setup(p);
        await stage.setScene(actOf(p), p.acts[0]!.scenes[0]!);
        await stage.strike();
        expect(music.play).not.toHaveBeenCalled();
        expect(music.stop).not.toHaveBeenCalled();
    });

    it('plays a mood\'s reveal sound and marks the Keeper on arrival', async () => {
        const p = pack([scene('s', { arrival: 'loud' })], [{ id: 'keeper', species: 'Zapdos', present: true }]);
        const { stage, sfx, director } = setup(p);
        await stage.setScene(actOf(p), p.acts[0]!.scenes[0]!);
        expect(sfx.play).toHaveBeenCalledWith('EVT_Roar');
        expect(director.emote).toHaveBeenCalledWith(expect.anything(), '!', expect.any(Number), undefined, expect.objectContaining({ scrollFactor: 0 }));
    });

    it('skips what a painting cannot draw, and the lines play on', async () => {
        const p = pack([scene('s')], [{ id: 'keeper', species: 'Ho-Oh', present: true }]);
        const { stage, director } = setup(p);
        await stage.setScene(actOf(p), p.acts[0]!.scenes[0]!);
        await stage.direct({ kind: 'direction', do: 'pan', who: 'keeper' });
        await stage.direct({ kind: 'direction', do: 'fire', state: 'lit' });
        await stage.direct({ kind: 'direction', do: 'chains', who: 'keeper', state: 'taut' });
        expect(director.panTo).not.toHaveBeenCalled();
    });
});
