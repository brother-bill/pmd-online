import { describe, expect, it, vi } from 'vitest';
import { backdropTextureKey } from '../../../story/scenes/story-backdrops';
import { SUMMIT_BACKDROP, SUMMIT_STAGING } from '../../../story/scenes/summit-staging';
import { SUMMIT_BLIZZARD } from './summit-blizzard';
import { GRAYPATCH_WASH_COLOR } from '../../../story/lib/graypatch-wash';
import type { BackdropPoint } from '../../../story/scenes/story-staging';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { ACT3_NORTH_CAST, ACT3_NORTH_LINES, MAP_ANIMATIONS, MAP_DRAIN, playMap } from './act3-north-cutscenes';
import type { Act2SquareContext } from './act2-square-cutscenes';
import type { StoryMapStage, StoryMapView } from '../../lib/story-map/story-map';
import { STORY_MAP_VIEWS } from '../../lib/story-map/story-map-views';

/**
 * A3-7e "The map" (owner R18: "more emotional … make it more apparent what
 * is happening"; 2026-11-29: "more dramatic … well animated/sequenced"):
 * Alakazam and Tyranitar on the summit's painting in a gray blizzard, the
 * gray climbing Alakazam in three turns as the team sees it, then taking the
 * rest of him once he is Silenced, Alakazam gone as the line says so, and
 * Tyranitar walking home. Its marks are held to the
 * painting's pixels by `story-backdrop-anchors.spec.ts`; this is that the
 * scene puts its cast on them and plays the loss in order.
 *
 * The fake camera is the painting's own 320×180, so a pinned object's
 * screen position IS its painting point. Tweens land at once (their
 * durations are recorded), and the log records the sweep's end, the lift
 * and the camera handback between the lines.
 */

interface FakeObject {
    name: string;
    x: number;
    y: number;
    alpha: number;
    active: boolean;
    visible: boolean;
    width: number;
    height: number;
    crop: [number, number, number, number] | null;
    tint: number | null;
    [setter: string]: unknown;
}

const FRAME = { name: 'idle-0', width: 40, height: 56, realWidth: 40, realHeight: 56 };

function fakeObject(name: string, size = { width: 32, height: 32 }): FakeObject {
    const object: FakeObject = { name, x: 0, y: 0, alpha: 1, active: true, visible: true, crop: null, tint: null, ...size };
    const chain = (fn: (...args: number[]) => void) => (...args: number[]) => {
        fn(...args);
        return object;
    };
    Object.assign(object, {
        setScrollFactor: chain(() => undefined),
        setDepth: chain(() => undefined),
        setAngle: chain(() => undefined),
        setVisible: chain(visible => void (object.visible = !!visible)),
        setOrigin: chain(() => undefined),
        setFlip: chain(() => undefined),
        setFrame: chain(() => undefined),
        setTint: chain(tint => void (object.tint = tint)),
        setCrop: chain((x, y, w, h) => void (object.crop = [x, y, w, h])),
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
    paused: boolean;
}

/** Where each of them stood and faced, and the gray copy's state, as one line was said. */
interface Snapshot {
    at: BackdropPoint;
    alpha: number;
    facing: string | undefined;
}
interface GraySnapshot {
    at: BackdropPoint;
    alpha: number;
    visible: boolean;
    /** The rows of the frame shown gray, from the bottom. */
    rows: number;
}

function context(opts: { still?: boolean; painting?: boolean; map?: StoryMapStage; holdWalk?: boolean } = {}) {
    const { still = false, painting: paintingLoaded = true } = opts;
    /** Tyranitar's walk off the painting, held unresolved (`holdWalk`) until `finishWalk` lands it. */
    const heldWalks: (() => void)[] = [];
    const finishWalk = () => {
        for (const land of heldWalks.splice(0)) land();
    };
    // Whether the CDN answers for the summit's painting (cached) or 404s.
    const servedKey = backdropTextureKey(SUMMIT_BACKDROP);
    const cast: Cast[] = [];
    const removed: string[] = [];
    const log: string[] = [];
    const camera = { width: 320, height: 180, shake: vi.fn() };
    const grays: FakeObject[] = [];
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
    const durations: { what: string; ms: number }[] = [];
    const scene = {
        cameras: { main: camera },
        assetUrl: (path: string) => `https://cdn.test/${path}`,
        load,
        textures: { exists: (key: string) => key === servedKey && paintingLoaded !== false },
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
            sprite: vi.fn((_x: number, _y: number, key: string, frame: string) => {
                const gray = fakeObject(`gray:${key}`);
                Object.assign(gray, { frame: { ...FRAME, name: frame }, texture: { key } });
                grays.push(gray);
                return gray;
            }),
        },
        tweens: {
            // A tween that lands at once, as a finished one would.
            add: vi.fn((tween: { targets: object; duration: number; onUpdate?: () => void; onComplete?: () => void; [prop: string]: unknown }) => {
                const { targets, duration, onUpdate, onComplete, ease: _ease, ...props } = tween;
                durations.push({ what: Object.keys(props).join(','), ms: duration });
                const land = () => {
                    Object.assign(targets, props);
                    onUpdate?.();
                    onComplete?.();
                };
                if (opts.holdWalk && (targets as { name?: string }).name === 'Tyranitar' && duration === MAP_DRAIN.walkMs) {
                    log.push('walk:start');
                    heldWalks.push(() => {
                        log.push('walk:end');
                        land();
                    });
                    return;
                }
                land();
            }),
            killTweensOf: vi.fn(),
        },
        time: { delayedCall: vi.fn() },
    };
    const stage = {
        ensureLoaded: vi.fn(async () => void log.push('ensureLoaded')),
        spawn: vi.fn(async (species: string, _at: BackdropPoint, spawnOpts: Cast['opts']) => {
            const sprite = fakeObject(species);
            const member: Cast = { species, opts: spawnOpts, sprite, walks: [], facing: spawnOpts.facing, paused: false };
            Object.assign(sprite, {
                frame: FRAME,
                texture: { key: `pmd-${species}` },
                originX: 0.5,
                originY: 0.5,
                flipX: false,
                flipY: false,
                anims: { pause: () => void (member.paused = true) },
            });
            log.push(`spawn:${species}`);
            cast.push(member);
            return {
                sprite,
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
    const grayAt = new Map<string, GraySnapshot>();
    const snapshotGray = (): GraySnapshot | null => {
        const gray = grays[0];
        if (!gray) return null;
        return {
            at: { x: Math.round(gray.x), y: Math.round(gray.y) },
            alpha: gray.alpha,
            visible: gray.visible,
            rows: gray.crop ? gray.crop[3] : FRAME.height,
        };
    };
    const ctx = {
        scene,
        stage,
        director: {
            wait: vi.fn(async (ms: number) => void log.push(`wait:${ms}`)),
            emote: vi.fn(async () => undefined),
        },
        script: new StoryScript({ instant: (key: string) => key }, { hero, partner }),
        speciesName: (species: string) => species,
        say: vi.fn(async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
            for (const line of lines) {
                const key = typeof line === 'string' ? line : line.text;
                // As the box does: a line's cue runs as it comes up.
                if (typeof line !== 'string') line.onShow?.();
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
                const gray = snapshotGray();
                if (gray) grayAt.set(key, gray);
            }
            return {};
        }),
        waypoint: () => ({ x: 500, y: 500 }),
        npcAt: () => null,
        playerSprite: { x: 500, y: 500 },
        reducedMotion: () => still,
        setPlayerVisible: vi.fn(),
        playScoreCue: vi.fn(),
        restoreTheme: vi.fn(() => void log.push('restoreTheme')),
        restoreCamera: vi.fn(() => void log.push('restoreCamera')),
        ...(opts.map ? { map: opts.map } : {}),
    };
    return { ctx: ctx as unknown as Act2SquareContext, scene, stage, cast, removed, log, marks, grays, grayAt, durations, finishWalk };
}

const S = SUMMIT_STAGING;
const D = MAP_DRAIN;
const LINE = 'story.act3.map';
const member = (cast: Cast[], species: string) => cast.find(m => m.species === species)!;

describe('playMap — A3-7e, the Silencing seen on the summit', () => {
    it('paints the summit, loads its own cast, and pins Alakazam and Tyranitar on their marks, in the air (off the square)', async () => {
        const { ctx, scene, stage, cast, marks, log } = context();
        await playMap(ctx);
        expect(scene.add.image).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), backdropTextureKey(SUMMIT_BACKDROP));
        // Declared inside the scene, before anyone spawns (the hub passes nothing).
        expect(stage.ensureLoaded).toHaveBeenCalledWith(MAP_ANIMATIONS);
        expect(log.indexOf('ensureLoaded')).toBeLessThan(log.findIndex(entry => entry.startsWith('spawn:')));
        expect(cast.map(m => m.species).sort()).toEqual(['Alakazam', 'Tyranitar']);
        for (const m of cast) expect(m.opts.footing, m.species).toBe('air');
        expect(marks.get(`${LINE}.open.1`)).toMatchObject({
            Alakazam: { at: S.alakazam, facing: 'down', alpha: 1 },
            Tyranitar: { at: S.tyranitar, facing: 'left', alpha: 1 },
        });
        // Tyranitar at his right shoulder, turned to him.
        expect(S.tyranitar.x).toBeGreaterThan(S.alakazam.x);
    });

    it('has the gray already creeping up him from the feet while the summit is read', async () => {
        const { ctx, grays, grayAt } = context();
        await playMap(ctx);
        expect(grays).toHaveLength(1);
        // A copy of his own sprite, pinned on his mark; the graypatch's gray where there are no object filters.
        expect(grays[0].name).toBe('gray:pmd-Alakazam');
        expect(grays[0].tint).toBe(GRAYPATCH_WASH_COLOR);
        const open = grayAt.get(`${LINE}.open.1`)!;
        expect(open.at).toEqual(S.alakazam);
        expect(open.rows).toBe(Math.round(FRAME.height * D.steps[0]));
        // Cropped from the bottom of the frame: the feet go first.
        expect(grays[0].crop).not.toBeNull();
    });

    it('climbs him in three turns that build: his feet as the team sees him, his arms as the Partner says so, his chest before the spoons', async () => {
        const { ctx, grayAt, durations, log } = context();
        await playMap(ctx);
        const rows = (key: string) => grayAt.get(`${LINE}.${key}`)?.rows;
        const at = (level: number) => Math.round(FRAME.height * level);
        expect(D.steps[0]).toBeLessThan(D.steps[1]);
        expect(D.steps[1]).toBeLessThan(D.steps[2]);
        expect(D.steps[2]).toBeLessThan(1);
        for (const key of ['open.1', 'open.2', 'open.3', '1', '3b']) expect(rows(key), key).toBe(at(D.steps[0]));
        for (const key of ['3c', '4', '4b', '5a', '5d']) expect(rows(key), key).toBe(at(D.steps[1]));
        for (const key of ['6', '7', '7c', '8']) expect(rows(key), key).toBe(at(D.steps[2]));
        // Each later turn sweeps with no box up, and a silence is held after it.
        expect(durations.filter(d => d.what === 'level' && d.ms === D.stepMs)).toHaveLength(2);
        const silences = (from: string, to: string) => log.slice(log.indexOf(`${LINE}.${from}`) + 1, log.indexOf(`${LINE}.${to}`));
        expect(silences('3b', '3c')).toEqual([`wait:${D.stepHoldMs}`]);
        expect(silences('5d', '6')).toEqual([`wait:${D.stepHoldMs}`]);
    });

    it('lets the team react as it happens: the hero knows the gray, the Partner cannot believe it, then steps toward him, and the hero is pulled two ways', async () => {
        const { ctx, log } = context();
        await playMap(ctx);
        const L = ACT3_NORTH_LINES.map;
        expect(L.alarm).toEqual([{ who: 'partner', key: `${LINE}.open.3`, emotion: 'Surprised' }]);
        const order = ['open.1', 'open.2', 'open.3', '1', '3c', '4', '4b', '5', '5a', '5b', '8'].map(key => log.indexOf(`${LINE}.${key}`));
        for (const index of order) expect(index).toBeGreaterThanOrEqual(0);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        // The two turns inside the team are narrated (the hero's thoughts, the Partner's step).
        expect(L.hold.filter(line => line.key === `${LINE}.4b` || line.key === `${LINE}.5a`).map(line => line.who)).toEqual(['narrator', 'narrator']);
    });

    it('stands the summit in a gray blizzard from before the first line: the overcast under the cast, a gust at each turn and as he goes', async () => {
        const { ctx, scene, log } = context();
        await playMap(ctx);
        const colors = scene.add.rectangle.mock.calls.map(call => call[4]);
        expect(colors.slice(0, 2)).toEqual([0x000000, SUMMIT_BLIZZARD.veilColor]);
        // Two turns and the vanishing, each a white gust over the frame.
        expect(colors.filter(color => color === SUMMIT_BLIZZARD.gust.color)).toHaveLength(3);
        expect(log.indexOf(`${LINE}.open.1`)).toBeGreaterThan(0);
    });

    it('opens on the score from the first line and brings the farewell in with the map', async () => {
        const { ctx, log } = context();
        const cue = vi.mocked(ctx.playScoreCue);
        cue.mockImplementation(() => void log.push('cue'));
        await playMap(ctx);
        expect(cue).toHaveBeenCalledOnce();
        expect(log.indexOf('cue')).toBe(log.indexOf(`${LINE}.8`) - 1);
    });

    it('turns Alakazam to Tyranitar for the spoons and to the hero for the map', async () => {
        const { ctx, marks } = context();
        await playMap(ctx);
        expect(marks.get(`${LINE}.5`)?.['Alakazam'].facing).toBe('down');
        expect(marks.get(`${LINE}.6`)?.['Alakazam'].facing).toBe('right');
        expect(marks.get(`${LINE}.7`)?.['Alakazam'].facing).toBe('right');
        expect(marks.get(`${LINE}.8`)?.['Alakazam'].facing).toBe('down');
    });

    it('once Silenced, he stops and the gray takes the rest of him slowly, with no box up, then holds', async () => {
        const { ctx, cast, log, grayAt, durations } = context();
        const said: StoryLine[] = [];
        const say = vi.mocked(ctx.say);
        const play = say.getMockImplementation()!;
        say.mockImplementation(async lines => {
            said.push(...lines.filter((line): line is StoryLine => typeof line !== 'string'));
            return play(lines);
        });
        await playMap(ctx);
        // His unfinished line, once: cut off in the same box to the ▯▯▯ nameplate.
        expect(log.filter(entry => entry === `${LINE}.8`)).toHaveLength(1);
        const last = said.find(line => line.text === `${LINE}.8`)!;
        expect(last.speaker?.name).toBe('Alakazam');
        expect(last.cutOff).toMatchObject({ name: ACT3_NORTH_CAST.silenced.name, dexNo: ACT3_NORTH_CAST.silenced.dexNo });
        expect(member(cast, 'Alakazam').paused).toBe(true);
        expect(durations).toContainEqual({ what: 'level', ms: D.sweepMs });
        // Nothing is said between the cut line and the narration: the sweep and the hold.
        const silenced = log.lastIndexOf(`${LINE}.8`);
        const grey = log.indexOf(`${LINE}.grey.1`);
        expect(log.slice(silenced + 1, grey)).toEqual([`wait:${D.holdMs}`]);
        // All of him is gray by the time the line says so.
        expect(grayAt.get(`${LINE}.grey.1`)?.rows).toBe(FRAME.height);
    });

    it('is gone as the narration says so: the color under the gray goes at once, the gray fades drifting up', async () => {
        const { ctx, marks, grayAt, durations } = context();
        await playMap(ctx);
        expect(marks.get(`${LINE}.grey.1`)?.['Alakazam'].alpha).toBe(0);
        expect(durations).toContainEqual({ what: 'x,y,alpha', ms: D.vanishMs });
        const boss = grayAt.get(`${LINE}.9`)!;
        expect(boss).toMatchObject({ alpha: 0, at: { x: S.alakazam.x, y: S.alakazam.y - D.driftPx } });
        // Tyranitar is left facing the place he sat.
        expect(marks.get(`${LINE}.9`)?.['Tyranitar'].facing).toBe('left');
        expect(marks.get(`${LINE}.10`)?.['Tyranitar'].facing).toBe('left');
    });

    it('walks Tyranitar home off the right of the frame on the last line, then lifts the painting and hands the camera back', async () => {
        const { ctx, cast, marks, log } = context();
        await playMap(ctx);
        const tyranitar = member(cast, 'Tyranitar');
        expect(tyranitar.walks).toEqual(['right']);
        expect(marks.get(`${LINE}.walk.1`)?.['Tyranitar']).toMatchObject({ at: S.walkOff, alpha: 0, facing: 'right' });
        expect(S.walkOff.x).toBeGreaterThan(320);
        expect(log.slice(-4)).toEqual([`${LINE}.walk.1`, 'lift', 'restoreTheme', 'restoreCamera']);
    });

    /** An `actCard` stand-in that logs when it is called and stays open until `close`. */
    function actCardStandIn(log: string[]) {
        let close: () => void = () => undefined;
        const actCard = vi.fn(() => {
            log.push('actCard');
            return new Promise<void>(resolve => {
                close = () => {
                    log.push('actCard:closed');
                    resolve();
                };
            });
        });
        return { actCard, close: () => close() };
    }
    /** Lets every promise the scene has queued settle. */
    const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

    it('opens the act card as Tyranitar starts walking home, before the walk is done, and keeps the painting up under it', async () => {
        const { ctx, cast, log, finishWalk } = context({ holdWalk: true });
        const card = actCardStandIn(log);
        const done = playMap(ctx, { actCard: card.actCard });
        await vi.waitFor(() => expect(card.actCard).toHaveBeenCalledOnce());
        // The walk to the edge of the frame is still under way, and nothing has lifted.
        expect(log.slice(-3)).toEqual(['walk:start', `${LINE}.walk.1`, 'actCard']);
        expect(member(cast, 'Tyranitar').walks).toEqual(['right']);
        expect(log).not.toContain('lift');
        // The walk ends under the open card: the painting stays until the card closes.
        finishWalk();
        await settle();
        expect(log.at(-1)).toBe('walk:end');
        expect(log).not.toContain('lift');
        card.close();
        await done;
        expect(log.slice(-5)).toEqual(['walk:end', 'actCard:closed', 'lift', 'restoreTheme', 'restoreCamera']);
    });

    it('lifts the painting only after the card closes, even when the walk ends first', async () => {
        const { ctx, log } = context();
        const card = actCardStandIn(log);
        const done = playMap(ctx, { actCard: card.actCard });
        await vi.waitFor(() => expect(card.actCard).toHaveBeenCalledOnce());
        await settle();
        expect(log).not.toContain('lift');
        card.close();
        await done;
        expect(log.filter(entry => entry !== 'actCard:closed').slice(-5)).toEqual([`${LINE}.walk.1`, 'actCard', 'lift', 'restoreTheme', 'restoreCamera']);
    });

    it('under reduced motion opens the card over a still frame of the summit, Tyranitar gone from his mark, in the same order', async () => {
        const { ctx, cast, log } = context({ still: true });
        const card = actCardStandIn(log);
        const done = playMap(ctx, { actCard: card.actCard });
        await vi.waitFor(() => expect(card.actCard).toHaveBeenCalledOnce());
        await settle();
        expect(member(cast, 'Tyranitar').sprite.alpha).toBe(0);
        expect(log).not.toContain('lift');
        card.close();
        await done;
        expect(log.filter(entry => entry !== 'actCard:closed').slice(-5)).toEqual([`${LINE}.walk.1`, 'actCard', 'lift', 'restoreTheme', 'restoreCamera']);
    });

    it('on plain black opens the card at the same point, before the black lifts', async () => {
        const { ctx, log } = context({ painting: false });
        const card = actCardStandIn(log);
        const done = playMap(ctx, { actCard: card.actCard });
        await vi.waitFor(() => expect(card.actCard).toHaveBeenCalledOnce());
        expect(log.at(-1)).toBe('actCard');
        expect(log.at(-2)).toBe(`${LINE}.walk.1`);
        card.close();
        await done;
        expect(log.slice(-4)).toEqual(['actCard', 'actCard:closed', 'restoreTheme', 'restoreCamera']);
    });

    it('lets the faces carry it: the Partner pleads in tears, and Tyranitar is in tears after', () => {
        const L = ACT3_NORTH_LINES.map;
        const emotion = (key: string) => [...L.hold, ...L.boss].find(line => line.key === `${LINE}.${key}`)?.emotion;
        expect(emotion('4')).toBe('Teary-Eyed');
        expect(emotion('7')).toBe('Sad');
        expect(emotion('9')).toBe('Teary-Eyed');
        expect(emotion('10')).toBe('Crying');
    });

    it('under reduced motion nothing sweeps, flares or walks: the color drains as a slow fade, and they are gone where they stood', async () => {
        const { ctx, scene, cast, marks, grayAt, durations, log } = context({ still: true });
        await playMap(ctx);
        // The black, the still overcast and the whiteout (the sky band and two banks): no gust, no flare.
        const W = SUMMIT_BLIZZARD;
        expect(scene.add.rectangle.mock.calls.map(call => call[4])).toEqual([
            0x000000,
            W.veilColor,
            ...Array<number>(W.sky.bands).fill(W.sky.color),
            ...Array<number>(2 * W.drifts.bands).fill(W.drifts.color),
        ]);
        // The whole body at once, shown by its alpha, never a crop that moves.
        expect(durations.some(d => d.what === 'level')).toBe(false);
        expect(grayAt.get(`${LINE}.open.1`)).toMatchObject({ rows: FRAME.height, alpha: D.steps[0] });
        expect(grayAt.get(`${LINE}.3c`)).toMatchObject({ rows: FRAME.height, alpha: D.steps[1] });
        expect(grayAt.get(`${LINE}.6`)).toMatchObject({ rows: FRAME.height, alpha: D.steps[2] });
        expect(durations).toContainEqual({ what: 'alpha', ms: D.creepMs });
        expect(durations).toContainEqual({ what: 'alpha', ms: D.stepMs });
        expect(durations).toContainEqual({ what: 'alpha', ms: D.fadeMs });
        expect(grayAt.get(`${LINE}.grey.1`)).toMatchObject({ rows: FRAME.height });
        // He fades where he sat: no drift.
        expect(grayAt.get(`${LINE}.9`)).toMatchObject({ alpha: 0, at: S.alakazam });
        // Tyranitar is gone from his mark on the last line, never walking.
        const tyranitar = member(cast, 'Tyranitar');
        expect(tyranitar.walks).toEqual([]);
        expect(marks.get(`${LINE}.walk.1`)?.['Tyranitar']).toMatchObject({ at: S.tyranitar, alpha: 0, facing: 'right' });
        expect(log.slice(-4)).toEqual([`${LINE}.walk.1`, 'lift', 'restoreTheme', 'restoreCamera']);
    });

    it('on plain black stages nobody, loads nothing and says every line', async () => {
        const { ctx, stage, scene, log } = context({ painting: false });
        await playMap(ctx);
        expect(stage.ensureLoaded).not.toHaveBeenCalled();
        expect(stage.spawn).not.toHaveBeenCalled();
        expect(scene.add.sprite).not.toHaveBeenCalled();
        for (const key of ['open.1', 'open.2', 'open.3', '1', '4', '4b', '5a', '7', '8', 'grey.1', '9', '10', 'after.1', 'walk.1']) expect(log).toContain(`${LINE}.${key}`);
        expect(log.at(-1)).toBe('restoreCamera');
    });

    it('strikes the cast and the gray, and hands the camera back', async () => {
        const { ctx, removed, grays, log } = context();
        await playMap(ctx);
        expect(removed.sort()).toEqual(['Alakazam', 'Tyranitar']);
        expect(grays[0].active).toBe(false);
        expect(log.at(-1)).toBe('restoreCamera');
    });

    it('declares every species it stages: Tyranitar with his walk, Alakazam standing', () => {
        const by = new Map(MAP_ANIMATIONS.map(need => [need.species, need.animations]));
        expect([...by.keys()].sort()).toEqual(['Alakazam', 'Tyranitar']);
        expect(by.get('Alakazam')).toEqual(['Idle']);
        expect(by.get('Tyranitar')).toEqual(['Idle', 'Walk']);
    });

    it('shows the map as it unrolls in the wind, the road drawn, then the quiet, and takes it down when the Partner sees his arms', async () => {
        const shown: (string | null)[] = [];
        let up: StoryMapView | null = null;
        const map: StoryMapStage = { show: view => void (up = view), hide: () => void (up = null) };
        const { ctx } = context({ map });
        const say = ctx.say as unknown as ReturnType<typeof vi.fn>;
        const atLine = new Map<string, string | null>();
        say.mockImplementation(async (lines: (string | StoryLine)[]) => {
            for (const line of lines) {
                if (typeof line === 'string') continue;
                line.onShow?.();
                const current: StoryMapView | null = up;
                atLine.set(line.text, current ? (current as StoryMapView).id : null);
                shown.push(current ? (current as StoryMapView).id : null);
            }
            return {};
        });
        await playMap(ctx);
        expect(atLine.get(`${LINE}.1`)).toBeNull();
        expect(atLine.get(`${LINE}.2`)).toBe(STORY_MAP_VIEWS.act3RoadDrawn.id);
        expect(atLine.get(`${LINE}.2b`)).toBe(STORY_MAP_VIEWS.act3RoadDrawn.id);
        expect(atLine.get(`${LINE}.3`)).toBe(STORY_MAP_VIEWS.act3WhereItSpreads.id);
        expect(atLine.get(`${LINE}.3b`)).toBe(STORY_MAP_VIEWS.act3WhereItSpreads.id);
        // Short: down again on the Partner's line, three lines later, and for the rest of the scene.
        expect(atLine.get(`${LINE}.3c`)).toBeNull();
        expect(atLine.get(`${LINE}.8`)).toBeNull();
        expect(shown.filter(id => id !== null)).toHaveLength(4);
    });

    it('plays every line the same without a map (a context that has none)', async () => {
        const { ctx, log } = context();
        await playMap(ctx);
        expect(log).toContain(`${LINE}.2`);
        expect(log).toContain(`${LINE}.3c`);
    });
});

