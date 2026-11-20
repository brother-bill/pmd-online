import { describe, expect, it, vi } from 'vitest';
import { backdropTextureKey } from '../../../story/scenes/story-backdrops';
import { STORY_LIGHT_TINTS, type BackdropPoint } from '../../../story/scenes/story-staging';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { CHARIZARD_GOES_ANIMATIONS, CHARIZARD_GOES_STAGING, playCharizardGoes } from './act3-north-cutscenes';
import type { Act2SquareContext } from './act2-square-cutscenes';

/**
 * A3-7c "Charizard goes" over the Observatory's painting at dawn: the team
 * pinned on the camp's snow, who faces whom on which line, and Charizard
 * rising off the top of the frame on "gone". Its marks are held to the
 * painting's pixels by `story-backdrop-anchors.spec.ts`; this is that the
 * scene puts its cast on them, and nowhere on the square.
 *
 * The fake camera is the painting's own 320×180, so a pinned object's
 * screen position IS its painting point. Tweens land at once, and the log
 * records the lift (the painting taken down once faded to nothing) between
 * the lines.
 */

interface FakeObject {
    name: string;
    x: number;
    y: number;
    alpha: number;
    active: boolean;
    width: number;
    height: number;
    [setter: string]: unknown;
}

function fakeObject(name: string, size = { width: 32, height: 32 }): FakeObject {
    const object: FakeObject = { name, x: 0, y: 0, alpha: 1, active: true, ...size };
    const chain = (fn: (...args: number[]) => void) => (...args: number[]) => {
        fn(...args);
        return object;
    };
    Object.assign(object, {
        setScrollFactor: chain(() => undefined),
        setDepth: chain(() => undefined),
        setAngle: chain(() => undefined),
        setVisible: chain(() => undefined),
        setOrigin: chain(() => undefined),
        setAlpha: chain(alpha => void (object.alpha = alpha)),
        setScale: chain(() => undefined),
        setPosition: chain((x, y) => void ((object.x = x), (object.y = y))),
        destroy: vi.fn(() => void (object.active = false)),
    });
    return object;
}

interface Cast {
    species: string;
    opts: { facing?: string; footing?: string };
    sprite: FakeObject;
    walks: string[];
    facing: string | undefined;
}

/** Where each of them stood and faced, as one line was said. */
interface Snapshot {
    at: BackdropPoint;
    alpha: number;
    facing: string | undefined;
}

function context(opts: { still?: boolean; painting?: boolean } = {}) {
    const { still = false, painting: paintingLoaded = true } = opts;
    const cast: Cast[] = [];
    const removed: string[] = [];
    const log: string[] = [];
    const camera = { width: 320, height: 180, shake: vi.fn() };
    // A loader asked only for what is not cached: it answers a 404 at once.
    const errorHandlers = new Set<(file: { key?: string }) => void>();
    const load = {
        isLoading: () => false,
        once: vi.fn(),
        on: vi.fn((_event: string, fn: (file: { key?: string }) => void) => void errorHandlers.add(fn)),
        off: vi.fn((_event: string, fn: (file: { key?: string }) => void) => void errorHandlers.delete(fn)),
        image: vi.fn((key: string) => {
            for (const fn of [...errorHandlers]) fn({ key });
        }),
        start: vi.fn(),
    };
    const scene = {
        cameras: { main: camera },
        assetUrl: (path: string) => `https://cdn.test/${path}`,
        load,
        textures: { exists: (key: string) => key === backdropTextureKey('observatory') && paintingLoaded },
        add: {
            rectangle: vi.fn((_x: number, _y: number, _w: number, _h: number, _color: number) => fakeObject('sheet')),
            image: vi.fn((_x: number, _y: number, key: string) => {
                const image = fakeObject(key, { width: 320, height: 180 });
                const destroy = image['destroy'] as () => void;
                image['destroy'] = vi.fn(() => {
                    if (image.active && image.alpha === 0) log.push('lift');
                    destroy();
                });
                return image;
            }),
        },
        tweens: {
            // A tween that lands at once, as a finished one would.
            add: vi.fn((tween: { targets: object; duration: number; onComplete?: () => void; [prop: string]: unknown }) => {
                const { targets, duration: _duration, onComplete, ...props } = tween;
                Object.assign(targets, props);
                onComplete?.();
            }),
            killTweensOf: vi.fn(),
        },
        time: { delayedCall: vi.fn() },
    };
    const stage = {
        spawn: vi.fn(async (species: string, _at: BackdropPoint, spawnOpts: Cast['opts']) => {
            const member: Cast = { species, opts: spawnOpts, sprite: fakeObject(species), walks: [], facing: spawnOpts.facing };
            cast.push(member);
            return {
                sprite: member.sprite,
                shadow: fakeObject(`${species}-shadow`),
                driver: { pinDepth: vi.fn(), playWalk: (direction: string) => void member.walks.push(direction) },
                face: (direction: string) => void (member.facing = direction),
                species,
            };
        }),
        remove: vi.fn((actor: { species: string }) => void removed.push(actor.species)),
    };
    const hero = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
    const partner = { species: 'Eevee', dexNo: 133, name: 'Partner' };
    const marks = new Map<string, Record<string, Snapshot>>();
    const ctx = {
        scene,
        stage,
        director: { wait: vi.fn(async () => undefined), emote: vi.fn(async () => undefined) },
        script: new StoryScript({ instant: (key: string) => key }, { hero, partner }),
        speciesName: (species: string) => species,
        say: vi.fn(async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
            for (const line of lines) {
                const key = typeof line === 'string' ? line : line.text;
                log.push(key);
                const snapshot: Record<string, Snapshot> = {};
                for (const member of cast) {
                    snapshot[member.species] = {
                        at: { x: Math.round(member.sprite.x), y: Math.round(member.sprite.y) },
                        alpha: member.sprite.alpha,
                        facing: member.facing,
                    };
                }
                marks.set(key, snapshot);
            }
            return {};
        }),
        waypoint: () => ({ x: 500, y: 500 }),
        npcAt: () => null,
        playerSprite: { x: 500, y: 500 },
        reducedMotion: () => still,
        setPlayerVisible: vi.fn(),
        playNightTheme: vi.fn(),
        restoreTheme: vi.fn(),
        restoreCamera: vi.fn(() => void log.push('restoreCamera')),
    };
    return { ctx: ctx as unknown as Act2SquareContext, scene, stage, cast, removed, log, marks };
}

const S = CHARIZARD_GOES_STAGING;
const DAWN = STORY_LIGHT_TINTS.dawn[0].color;
const LINE = 'story.act3.charizard-goes';

describe('playCharizardGoes — A3-7c over the Observatory at dawn', () => {
    it('paints the camp and pins the team on its snow, in the air (off the square), not on the square', async () => {
        const { ctx, scene, cast, marks } = context();
        await playCharizardGoes(ctx, { dragon: 'reshiram' });
        expect(scene.add.image).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), backdropTextureKey('observatory'));
        expect(cast.map(member => member.species).sort()).toEqual(['Alakazam', 'Charizard', 'Tyranitar']);
        for (const member of cast) expect(member.opts.footing, member.species).toBe('air');
        expect(marks.get(`${LINE}.open.1`)).toMatchObject({
            Charizard: { at: S.charizard, facing: 'left' },
            Alakazam: { at: S.alakazam, facing: 'right' },
            Tyranitar: { at: S.tyranitar, facing: 'right' },
        });
        // Across the fire from them: Charizard faces the two, and they face him.
        expect(S.charizard.x).toBeGreaterThan(S.alakazam.x);
        expect(S.alakazam.x).toBeGreaterThan(S.tyranitar.x);
    });

    it('flares the dawn over the painting, and lifts the painting after the last line, before the camera goes back', async () => {
        const { ctx, scene, log } = context();
        await playCharizardGoes(ctx, { dragon: 'reshiram' });
        const colors = scene.add.rectangle.mock.calls.map(call => call[4]);
        expect(colors).toEqual([0x000000, DAWN]);
        expect(log.slice(-3)).toEqual([`${LINE}.stay.1`, 'lift', 'restoreCamera']);
        expect(scene.tweens.add).toHaveBeenCalledWith(expect.objectContaining({ targets: scene.add.image.mock.results[0].value, alpha: 0, duration: 700 }));
    });

    it('turns Alakazam away for "I know" and back for the thanks, and Charizard to the hero for his last word', async () => {
        const { ctx, marks } = context();
        await playCharizardGoes(ctx, { dragon: 'zekrom' });
        expect(marks.get(`${LINE}.1`)?.['Alakazam'].facing).toBe('right');
        expect(marks.get(`${LINE}.2`)?.['Alakazam'].facing).toBe('up');
        expect(marks.get(`${LINE}.4`)?.['Alakazam'].facing).toBe('right');
        expect(marks.get(`${LINE}.zekrom`)?.['Charizard'].facing).toBe('left');
        expect(marks.get(`${LINE}.6`)?.['Charizard'].facing).toBe('left');
        expect(marks.get(`${LINE}.9`)?.['Charizard'].facing).toBe('down');
    });

    it('reads the dragon the team asked, and only that one', async () => {
        for (const dragon of ['reshiram', 'zekrom'] as const) {
            const { ctx, log } = context();
            await playCharizardGoes(ctx, { dragon });
            expect(log).toContain(`${LINE}.${dragon}`);
            expect(log).not.toContain(`${LINE}.${dragon === 'reshiram' ? 'zekrom' : 'reshiram'}`);
        }
    });

    it('on "gone" Charizard rises off the snow and leaves off the top, facing away, with Tyranitar watching', async () => {
        const { ctx, cast, marks } = context();
        await playCharizardGoes(ctx, { dragon: 'reshiram' });
        const charizard = cast.find(member => member.species === 'Charizard')!;
        expect(charizard.walks).toEqual(['up']);
        // The flight is under way during the line: off the snow, over the fire.
        const gone = marks.get(`${LINE}.gone.1`)!;
        expect(gone['Charizard']).toMatchObject({ at: S.rise, facing: 'up' });
        expect(S.rise.y).toBeLessThan(S.charizard.y);
        expect(gone['Tyranitar'].facing).toBe('up-right');
        // Gone before the two who stay are read, off the top and faded.
        expect(S.exit.y).toBeLessThan(0);
        const stay = marks.get(`${LINE}.stay.1`)!;
        expect(stay['Charizard']).toMatchObject({ at: S.exit, alpha: 0 });
        expect(stay['Tyranitar'].facing).toBe('right');
        expect(stay['Alakazam']).toMatchObject({ at: S.alakazam });
    });

    it('under reduced motion has no flare and no flight: Charizard is gone from his mark, and the lift is at once', async () => {
        const { ctx, scene, cast, marks, log } = context({ still: true });
        await playCharizardGoes(ctx, { dragon: 'reshiram' });
        for (const call of scene.tweens.add.mock.calls) expect(call[0].duration, 'a tween under reduced motion').toBe(0);
        // Only the black: no dawn sheet.
        expect(scene.add.rectangle.mock.calls.map(call => call[4])).toEqual([0x000000]);
        const charizard = cast.find(member => member.species === 'Charizard')!;
        expect(charizard.walks).toEqual([]);
        // He never leaves his mark (no moveTo): he is gone from it on "gone".
        expect(marks.get(`${LINE}.open.1`)).toMatchObject({ Charizard: { at: S.charizard, alpha: 1 } });
        expect(marks.get(`${LINE}.gone.1`)?.['Charizard']).toMatchObject({ at: S.charizard, alpha: 0, facing: 'up' });
        expect(marks.get(`${LINE}.stay.1`)?.['Charizard']).toMatchObject({ at: S.charizard, alpha: 0 });
        expect(log.slice(-3)).toEqual([`${LINE}.stay.1`, 'lift', 'restoreCamera']);
    });

    it('on plain black stages nobody and says every line', async () => {
        const { ctx, stage, log } = context({ painting: false });
        await playCharizardGoes(ctx, { dragon: 'reshiram' });
        expect(stage.spawn).not.toHaveBeenCalled();
        for (const key of ['open.1', '1', '5', 'reshiram', '6', '9', 'gone.1', '10', 'stay.1']) expect(log).toContain(`${LINE}.${key}`);
        expect(log.at(-1)).toBe('restoreCamera');
    });

    it('strikes the cast and hands the camera back', async () => {
        const { ctx, removed, log } = context();
        await playCharizardGoes(ctx, { dragon: 'zekrom' });
        expect(removed.sort()).toEqual(['Alakazam', 'Charizard', 'Tyranitar']);
        expect(log.at(-1)).toBe('restoreCamera');
    });

    it('declares every species it stages: Charizard with his wings, the two who stay standing', () => {
        const by = new Map(CHARIZARD_GOES_ANIMATIONS.map(need => [need.species, need.animations]));
        expect([...by.keys()].sort()).toEqual(['Alakazam', 'Charizard', 'Tyranitar']);
        expect(by.get('Charizard')).toEqual(['Idle', 'Walk']);
        expect(by.get('Alakazam')).toEqual(['Idle']);
        expect(by.get('Tyranitar')).toEqual(['Idle']);
    });
});
