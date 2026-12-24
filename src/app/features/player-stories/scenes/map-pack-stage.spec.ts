import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { SCENE_PACK_FORMAT, SCENE_PACK_VERSION, type ScenePack, type ScenePackScene } from '@singularity/pmd-contracts';
import type { MapStageHold } from '../../town/scenes/district/map-stage-host';
import { mapPlacePoint, mapTilePx } from '../lib/map-anchors';
import { PAINTED_LEAD_PLACES } from '../lib/painted-anchors';
import { stageDirection } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { MapPackStage } from './map-pack-stage';
import type { PaintedLead } from './painted-pack-stage';

/**
 * The map stage (doc 90 §1.4, PS-6) over a scene stand-in whose tweens land
 * at once and a cast stage that records where it stands and walks bodies:
 * the cast at the map's anchors (its own points, `spawn`, and the painted
 * names laid out around `spawn`), a walk routed by the cast stage (set down
 * under Reduce motion), a pan onto a body that the next scene eases back,
 * a black over the map, and the map handed back (the hold released) when
 * the stage comes down.
 *
 * It is the map stage's entry in the staged-cast audit
 * (`hub-cutscene-ground.spec.ts`, by the file's `stage-audit` marker): every
 * body is spawned as a walker on the map's own ground (no `footing`, so the
 * cast stage's default `ground` puts it on the nearest standable spot), and
 * every walk goes through the cast stage's routed `walkTo`. That every
 * anchor's nearest spot is standable, on every map, is
 * `lib/map-anchors.spec.ts`'s.
 */

interface FakeObject {
    x: number;
    y: number;
    alpha: number;
    visible: boolean;
    active: boolean;
    [method: string]: unknown;
}

function fakeObject(x = 0, y = 0): FakeObject {
    const object = { x, y, alpha: 1, visible: true, active: true } as FakeObject;
    const chain = (fn: (...args: never[]) => void) => (...args: never[]) => (fn(...args), object);
    Object.assign(object, {
        setScrollFactor: chain(() => undefined),
        setDepth: chain(() => undefined),
        setAlpha: chain((value: number) => void (object.alpha = value)),
        setVisible: chain((value: boolean) => void (object.visible = value)),
        setOrigin: chain(() => undefined),
        setAngle: chain(() => undefined),
        setScale: chain(() => undefined),
        destroy: vi.fn(() => void (object.active = false)),
    });
    return object;
}

const SPAWN = { x: 400, y: 300 };
const BOARD = { x: 600, y: 200 };

function setup(pack: ScenePack, opts: { reducedMotion?: boolean; hero?: PaintedLead } = {}) {
    const listeners = new Map<string, Set<() => void>>();
    const camera = { width: 320, height: 180, zoom: 1, worldView: { y: 0 }, stopFollow: vi.fn(), centerOn: vi.fn() };
    const scene = {
        cameras: { main: camera },
        add: { rectangle: () => fakeObject(), image: () => fakeObject() },
        tweens: {
            add: (config: { targets: object | object[]; onComplete?: () => void; [key: string]: unknown }) => {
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
    } as unknown as Phaser.Scene;
    const spawned: { species: string; at: { x: number; y: number }; sprite: FakeObject; walkTo: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn>; direction: string }[] = [];
    const cast = {
        spawn: vi.fn(async (species: string, at: { x: number; y: number }) => {
            const sprite = fakeObject(at.x, at.y);
            const actor = {
                species,
                at,
                sprite,
                shadow: fakeObject(at.x, at.y),
                direction: 'down',
                cast: { species },
                scriptTurns: 0,
                turnForTalk: vi.fn(),
                driver: { playWalk: vi.fn(), setIdle: vi.fn(), preloadAnimations: vi.fn(async () => undefined) },
                face(direction: string) {
                    actor.direction = direction;
                },
                walkTo: vi.fn(async (to: { x: number; y: number }) => void ((sprite.x = to.x), (sprite.y = to.y))),
                destroy: vi.fn(() => void (sprite.active = false)),
            };
            spawned.push(actor);
            return actor;
        }),
        place: vi.fn((actor: { sprite: FakeObject }, at: { x: number; y: number }) => void ((actor.sprite.x = at.x), (actor.sprite.y = at.y))),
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
    let live = true;
    const hold = {
        scene,
        director,
        stage: cast,
        points: new Map([['board', BOARD]]),
        spawn: SPAWN,
        isLive: () => live,
        release: vi.fn(() => void (live = false)),
    } as unknown as MapStageHold;
    const music = { current: vi.fn(() => 'town-theme'), play: vi.fn(), stop: vi.fn() };
    const stage = new MapPackStage({
        hold,
        pack,
        leads: { hero: opts.hero ?? { species: 'Pikachu' }, partner: { species: 'Eevee' } },
        music,
        sfx: { play: vi.fn() },
        reducedMotion: () => opts.reducedMotion === true,
        currentSpeaker: () => null,
        picture: async () => null,
    });
    return { stage, spawned, cast, director, camera, hold, music, listeners };
}

function pack(scenes: ScenePackScene[], cast: ScenePack['cast'] = []): ScenePack {
    return {
        format: SCENE_PACK_FORMAT,
        version: SCENE_PACK_VERSION,
        id: '00000000-0000-4000-8000-000000000006',
        title: { text: 'T' },
        lang: 'en',
        cast,
        premises: [],
        images: [],
        acts: [{ id: 'a', title: { text: 'A' }, scenes }],
        start: { act: 'a', scene: scenes[0]!.id },
    };
}

const scene = (id: string, extra: Partial<ScenePackScene> = {}): ScenePackScene => ({ id, title: { text: id }, stage: { map: 'town:square' }, blocks: [], ...extra });
const live = { points: new Map([['board', BOARD]]), spawn: SPAWN };

describe('MapPackStage', () => {
    it('stands the cast at the map’s anchors, and the leads only in a scene that stages them', async () => {
        const p = pack(
            [scene('talk'), scene('walk', { blocks: [{ kind: 'direction', do: 'walk', who: 'hero', to: { at: 'board' } }] })],
            [{ id: 'nib', species: 'Bidoof', present: true, place: { at: 'left' } }, { id: 'clerk', species: 'Kecleon', present: true, place: { at: 'board', step: { x: 0, y: 2 } } }],
        );
        const { stage, spawned } = setup(p);
        await stage.setScene(p.acts[0]!, p.acts[0]!.scenes[0]!);
        expect(spawned.map(actor => [actor.species, actor.at])).toEqual([
            ['Bidoof', { x: SPAWN.x - 4 * mapTilePx(), y: SPAWN.y }],
            ['Kecleon', { x: BOARD.x, y: BOARD.y + 2 * mapTilePx() }],
        ]);
        await stage.setScene(p.acts[0]!, p.acts[0]!.scenes[1]!);
        const hero = spawned.find(actor => actor.species === 'Pikachu')!;
        expect(hero.at).toEqual(mapPlacePoint(live, PAINTED_LEAD_PLACES.hero));
        expect(spawned.filter(actor => actor.species === 'Eevee')).toEqual([]);
    });

    it.each<[string, SpriteVariant]>([
        ['Marowak-Alola', { form: '0001' }],
        ['Unown', { form: '0001' }],
        ['Bulbasaur', { shiny: true, look: '0001' }],
    ])('draws a %s lead in its whole coat, and a cast member in its own', async (species, variant) => {
        const p = pack(
            [scene('s', { blocks: [{ kind: 'direction', do: 'walk', who: 'hero', to: { at: 'board' } }] })],
            [{ id: 'nib', species: 'Bidoof', present: true }, { id: 'mew', species: 'Mew', shiny: true, present: true }],
        );
        const { stage, cast } = setup(p, { hero: { species, variant } });
        await stage.setScene(p.acts[0]!, p.acts[0]!.scenes[0]!);
        const drawn = Object.fromEntries((cast.spawn.mock.calls as unknown[][]).map(call => [call[0], call[2]]));
        expect(drawn).toEqual({ Bidoof: {}, Mew: { variant: { shiny: true } }, [species]: { variant } });
    });

    it('spawns every body as a walker on the map’s ground (the stage audit’s rule), and only a cameo in the air', async () => {
        const p = pack([scene('s', { blocks: [{ kind: 'direction', do: 'walk', who: 'hero', to: { at: 'board' } }] })], [{ id: 'nib', species: 'Bidoof', present: true }, { id: 'mew', species: 'Mew', place: { at: 'board' } }]);
        const { stage, cast } = setup(p);
        await stage.setScene(p.acts[0]!, p.acts[0]!.scenes[0]!);
        await stage.direct({ kind: 'direction', do: 'enter', who: 'mew' });
        const bodies = cast.spawn.mock.calls.map(call => (call as unknown[])[2] as { footing?: string } | undefined);
        expect(bodies).toHaveLength(3);
        for (const opts of bodies) expect(opts?.footing ?? 'ground').toBe('ground');
        await stage.direct({ kind: 'direction', do: 'cameo', species: 'Pidgey', at: { x: 100, y: 40 } });
        expect((cast.spawn.mock.calls.at(-1) as unknown[])[2]).toMatchObject({ footing: 'air' });
    });

    it('walks a body to an anchor through the cast stage (round what is solid), or sets it down under Reduce motion', async () => {
        const p = pack([scene('s')], [{ id: 'nib', species: 'Bidoof', present: true }]);
        const walking = setup(p);
        await walking.stage.setScene(p.acts[0]!, p.acts[0]!.scenes[0]!);
        await walking.stage.direct({ kind: 'direction', do: 'walk', who: 'nib', to: { at: 'board', step: { x: -2, y: 0 } } });
        expect(walking.spawned[0]!.walkTo).toHaveBeenCalledWith({ x: BOARD.x - 2 * mapTilePx(), y: BOARD.y }, expect.any(Number));

        const still = setup(p, { reducedMotion: true });
        await still.stage.setScene(p.acts[0]!, p.acts[0]!.scenes[0]!);
        await still.stage.direct({ kind: 'direction', do: 'walk', who: 'nib', to: { at: 'board' } });
        expect(still.spawned[0]!.walkTo).not.toHaveBeenCalled();
        expect(still.cast.place).toHaveBeenCalledWith(still.spawned[0], BOARD);
        const from = still.spawned[0]!.at;
        expect(still.spawned[0]!.direction).toBe(stageDirection(BOARD.x - from.x, BOARD.y - from.y));
    });

    it('pans onto a body, and eases back to where the player arrived for the next scene', async () => {
        const p = pack([scene('one'), scene('two')], [{ id: 'nib', species: 'Bidoof', present: true, place: { at: 'board' } }]);
        const { stage, director, camera } = setup(p);
        await stage.setScene(p.acts[0]!, p.acts[0]!.scenes[0]!);
        await stage.direct({ kind: 'direction', do: 'pan', who: 'nib' });
        expect(director.panTo).toHaveBeenCalledWith(expect.objectContaining({ x: BOARD.x, y: BOARD.y }), expect.any(Number));
        await stage.setScene(p.acts[0]!, p.acts[0]!.scenes[1]!);
        expect(director.panTo).toHaveBeenLastCalledWith({ x: SPAWN.x, y: SPAWN.y }, expect.any(Number));
        expect(camera.centerOn).toHaveBeenCalledWith(SPAWN.x, SPAWN.y);
    });

    it('hides the cast under a `{ black }` and shows it again when the black lifts', async () => {
        const p = pack([scene('s')], [{ id: 'nib', species: 'Bidoof', present: true }]);
        const { stage, spawned } = setup(p);
        await stage.setScene(p.acts[0]!, p.acts[0]!.scenes[0]!);
        await stage.direct({ kind: 'direction', do: 'black', on: true });
        expect(spawned[0]!.sprite.visible).toBe(false);
        await stage.direct({ kind: 'direction', do: 'black', on: false });
        expect(spawned[0]!.sprite.visible).toBe(true);
    });

    it('hands the map back when it comes down: the cast struck, the room’s music back, the hold released once', async () => {
        const p = pack([scene('s', { music: 'boss-theme' })], [{ id: 'nib', species: 'Bidoof', present: true }]);
        const { stage, spawned, hold, music, listeners } = setup(p);
        await stage.setScene(p.acts[0]!, p.acts[0]!.scenes[0]!);
        expect(stage.isActive()).toBe(true);
        await stage.strike();
        await stage.strike();
        expect(spawned[0]!.destroy).toHaveBeenCalled();
        expect(music.play).toHaveBeenLastCalledWith('town-theme', expect.anything());
        expect(hold.release).toHaveBeenCalledTimes(1);
        expect(listeners.get('update')?.size).toBe(0);
        expect(stage.isActive()).toBe(false);
    });
});
