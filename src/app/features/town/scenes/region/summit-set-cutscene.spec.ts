import { readFileSync } from 'node:fs';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { readDistrictMap, type TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { mapReach } from '../../../../../testing/station-reach';
import { REGION_STORY_PARTNER, regionStoryStaging, type RegionStoryStaging } from '../../../../../testing/region-story-staging.fake';
import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { backdropTextureKey, storyPropTextureKey } from '../../../story/scenes/story-backdrops';
import { ACT3_SQUARE_CAST, ACT3_SQUARE_LINES, REFUSAL_CHOICE } from '../hub-world/act3-square-cutscenes';
import { markFrom } from './region-story-staging';
import { TEMPORAL_SUMMIT_SET } from './story-sets';
import {
    doorOpening,
    doorwayView,
    playHourBeforeOnSet,
    SUMMIT_SET_MARKS,
    SUMMIT_SET_STAGING,
    type WorldRect,
} from './summit-set-cutscene';

/**
 * A3-2a on the Temporal Tower summit set (R85, doc 70 §14 item 4; the file's
 * `stage-audit` marker, and the staging kit's, name this spec): every mark
 * on the set's floor, the town's painting seen only through the door's
 * opening and fading up as its light comes, the square's lines and
 * Partner-voiced refusal, the score's three cues, and the set struck
 * whatever happened. The hand-off, the saved refusal and the square's
 * fallback are `region-story-handoff.spec.ts`'s.
 */

const json = JSON.parse(readFileSync(`public/${TEMPORAL_SUMMIT_SET.descriptor.mapJson}`, 'utf8')) as TiledMapJson;
const MAP = readDistrictMap(json);
const point = (name: string): StagePoint => {
    const at = MAP.anchors.get(name);
    if (!at) throw new Error(`set-temporal-summit has no '${name}' point`);
    return { x: at.x, y: at.y };
};
const L = ACT3_SQUARE_LINES.offer;
const keysOf = (lines: readonly { key: string }[]) => lines.map(line => line.key);

/** A recorded image the scene added (the door, the town). */
interface FakeImage {
    key: string;
    x: number;
    y: number;
    origin: { x: number; y: number };
    scale: number;
    crop: WorldRect | null;
    alpha: number;
    destroyed: boolean;
}

interface SummitRun extends RegionStoryStaging {
    images: FakeImage[];
    /** Alphas each image was tweened to, in order. */
    tweenedTo(image: FakeImage | undefined): number[];
    score: { cue: ReturnType<typeof vi.fn>; opening: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> };
    asked: StoryLine[];
    answer: Promise<string>;
}

/** The staging kit's recording stage, with images that crop and fade, actors that fade, and the refusal answered. */
function summit(opts: { still?: boolean; missing?: string[]; answer?: string; wellReply?: 'unwish' | 'met' | 'sit' | null; failOn?: string } = {}): SummitRun {
    const run = regionStoryStaging({ anchor: name => MAP.anchors.get(name) ?? null, still: opts.still, missing: opts.missing, failOn: opts.failOn });
    const images: FakeImage[] = [];
    const tweens: { target: unknown; alpha: number }[] = [];
    const scene = run.ctx.scene as unknown as {
        add: { image: unknown };
        tweens: { add: Mock<(config: unknown) => unknown> };
    };
    scene.add.image = (x: number, y: number, key: string) => {
        run.events.push(`image:${key}`);
        const image: FakeImage = { key, x, y, origin: { x: 0.5, y: 0.5 }, scale: 1, crop: null, alpha: 1, destroyed: false };
        const made = {
            setOrigin: (ox: number, oy: number) => ((image.origin = { x: ox, y: oy }), made),
            setScale: (scale: number) => ((image.scale = scale), made),
            setCrop: (cx: number, cy: number, width: number, height: number) => ((image.crop = { x: cx, y: cy, width, height }), made),
            setDepth: () => made,
            setAlpha: (alpha: number) => {
                image.alpha = alpha;
                run.events.push(`alpha:${key}:${alpha}`);
                return made;
            },
            destroy: () => void (image.destroyed = true),
            image,
        };
        images.push(image);
        return made;
    };
    const add = scene.tweens.add;
    const recorded = add.getMockImplementation()!;
    add.mockImplementation(raw => {
        const config = raw as { targets?: { image?: FakeImage }; alpha?: number };
        if (config.targets?.image && typeof config.alpha === 'number') {
            tweens.push({ target: config.targets.image, alpha: config.alpha });
            run.events.push(`tween:${config.targets.image.key}:${config.alpha}`);
        }
        return recorded(config);
    });
    // The fake's actors fade as `StageActor.fadeTo` does: they land where they were headed.
    const spawn = run.stage.spawn.getMockImplementation()!;
    run.stage.spawn.mockImplementation(async (...args: Parameters<typeof spawn>) => {
        const actor = await spawn(...args);
        if (actor) {
            Object.assign(actor, {
                fadeTo: vi.fn(async (alpha: number) => {
                    actor.alpha = alpha;
                    run.events.push(`fade:${actor.species}:${alpha}`);
                }),
            });
            const setAlpha = actor.setAlpha;
            actor.setAlpha = vi.fn((alpha: number) => {
                run.events.push(`fade:${actor.species}:${alpha}`);
                return setAlpha(alpha);
            });
        }
        return actor;
    });
    const score = { cue: vi.fn(() => void run.events.push('score:cue')), opening: vi.fn(() => void run.events.push('score:opening')), stop: vi.fn(() => void run.events.push('score:stop')) };
    Object.assign(run.raw, { playScoreCue: score.cue, playScoreOpening: score.opening, stopMusic: score.stop });
    const asked: StoryLine[] = [];
    const say = run.raw.say.getMockImplementation()!;
    run.raw.say.mockImplementation(async (lines: (string | StoryLine)[]) => {
        const result = await say(lines);
        const choice = lines.find((line): line is StoryLine => typeof line !== 'string' && !!line.choice);
        if (!choice) return result;
        asked.push(choice);
        run.events.push('ask:refusal');
        return opts.answer ? { [REFUSAL_CHOICE.id]: opts.answer } : result;
    });
    const answer = playHourBeforeOnSet(run.ctx, { wellReply: opts.wellReply ?? null });
    const tweenedTo = (image: FakeImage | undefined) => tweens.filter(tween => tween.target === image).map(tween => tween.alpha);
    return { ...run, images, tweenedTo, score, asked, answer };
}

const TOWN = backdropTextureKey('partner-town-dusk');
const DOOR = storyPropTextureKey('doorDusk');
const contains = (outer: WorldRect, inner: WorldRect) =>
    inner.x >= outer.x - 1e-9 &&
    inner.y >= outer.y - 1e-9 &&
    inner.x + inner.width <= outer.x + outer.width + 1e-9 &&
    inner.y + inner.height <= outer.y + outer.height + 1e-9;
/** Where a town image's crop lands on the map. */
const cropOnMap = (image: FakeImage): WorldRect => ({
    x: image.x + image.crop!.x * image.scale,
    y: image.y + image.crop!.y * image.scale,
    width: image.crop!.width * image.scale,
    height: image.crop!.height * image.scale,
});

describe('A3-2a on the Temporal Tower summit set: the marks', () => {
    it('stands everybody on the set\'s floor, reached from the top of the stair', () => {
        const reach = mapReach({ mapWidth: MAP.widthPx, mapHeight: MAP.heightPx, colliders: MAP.colliders }, point('spawn'));
        const M = SUMMIT_SET_MARKS;
        const marks: Record<string, StagePoint> = {
            'arrive hero': markFrom(point('spawn'), M.arrive.hero),
            'arrive partner': markFrom(point('spawn'), M.arrive.partner),
            'threshold hero': markFrom(point('door'), M.threshold.hero),
            'threshold partner': markFrom(point('door'), M.threshold.partner),
            'refuse partner': markFrom(point('door'), M.refuse.partner),
            hero: point('hero'),
            partner: point('partner'),
            dialga: point('dialga'),
            palkia: point('palkia'),
        };
        for (const [name, at] of Object.entries(marks)) expect(reach.standable(at), name).toBe(true);
    });
});

describe('A3-2a on the Temporal Tower summit set: the town is only ever inside the door', () => {
    it('lands the crop exactly on the door\'s opening, the focus in its middle', () => {
        const opening = doorOpening(point('door'));
        const { focus, scale } = SUMMIT_SET_STAGING.town;
        const view = doorwayView(opening, { width: 320, height: 180 }, focus, scale);
        const onMap = { x: view.x + view.crop.x * scale, y: view.y + view.crop.y * scale, width: view.crop.width * scale, height: view.crop.height * scale };
        expect(onMap.x).toBeCloseTo(opening.x);
        expect(onMap.y).toBeCloseTo(opening.y);
        expect(onMap.width).toBeCloseTo(opening.width);
        expect(onMap.height).toBeCloseTo(opening.height);
        expect(view.x + focus.x * scale).toBeCloseTo(opening.x + opening.width / 2);
        expect(view.y + focus.y * scale).toBeCloseTo(opening.y + opening.height / 2);
    });

    it('shows less of the town, never more than the opening, when the focus is near the painting\'s edge', () => {
        const opening: WorldRect = { x: 100, y: 100, width: 14, height: 27 };
        for (const focus of [{ x: 0, y: 0 }, { x: 320, y: 180 }, { x: 2, y: 170 }]) {
            const view = doorwayView(opening, { width: 320, height: 180 }, focus, 0.5);
            expect(view.crop.x).toBeGreaterThanOrEqual(0);
            expect(view.crop.y).toBeGreaterThanOrEqual(0);
            expect(view.crop.x + view.crop.width).toBeLessThanOrEqual(320);
            expect(view.crop.y + view.crop.height).toBeLessThanOrEqual(180);
            const onMap = { x: view.x + view.crop.x * 0.5, y: view.y + view.crop.y * 0.5, width: view.crop.width * 0.5, height: view.crop.height * 0.5 };
            expect(contains(opening, onMap), JSON.stringify(focus)).toBe(true);
        }
    });

    it('stands the door with its foot on the map\'s door point, and the town cropped to its opening on the map', async () => {
        const run = summit({ answer: 'trade' });
        await run.answer;
        const door = run.images.find(image => image.key === DOOR)!;
        const town = run.images.find(image => image.key === TOWN)!;
        expect(door).toMatchObject({ ...point('door'), origin: { x: 0.5, y: 1 } });
        expect(town.origin).toEqual({ x: 0, y: 0 });
        expect(town.crop).not.toBeNull();
        expect(contains(doorOpening(point('door')), cropOnMap(town))).toBe(true);
        // The opening is inside the door's art.
        const art = { x: point('door').x - 17, y: point('door').y - 51, width: 34, height: 51 };
        expect(contains(art, doorOpening(point('door')))).toBe(true);
    });

    it('keeps the town dark until the door opens, fades it up with the door\'s light, and out again when the door is shut', async () => {
        const run = summit({ answer: 'trade' });
        await run.answer;
        const town = run.images.find(image => image.key === TOWN);
        expect(run.at(`alpha:${TOWN}:0`)).toBeGreaterThanOrEqual(0);
        expect(run.tweenedTo(town)).toEqual([1, 0]);
        const [opened] = L.door;
        const up = run.at(`tween:${TOWN}:1`);
        // With the light: the lamp comes up at the same beat, as the door's line shows.
        expect(up).toBeLessThan(run.at(`say:${opened.key}`));
        expect(run.events.slice(up).some(event => event === `lamp:${SUMMIT_SET_STAGING.light.peak}`)).toBe(true);
        expect(up).toBeGreaterThan(run.at(`say:${L.offer.at(-1)!.key}`));
        // Out as the door is pushed shut, after the refusal.
        expect(run.at(`tween:${TOWN}:0`)).toBeGreaterThan(run.at('ask:refusal'));
        expect(run.at(`tween:${TOWN}:0`)).toBeLessThan(run.at(`say:${L.shut[0].key}`));
    });

    it('under reduced motion sets the same alphas, at the same beats, with no tween', async () => {
        const run = summit({ still: true, answer: 'trade' });
        await run.answer;
        const town = run.images.find(image => image.key === TOWN);
        expect(run.tweenedTo(town)).toEqual([]);
        expect(run.at(`alpha:${TOWN}:1`)).toBeLessThan(run.at(`say:${L.door[0].key}`));
        expect(run.events.lastIndexOf(`alpha:${TOWN}:0`)).toBeGreaterThan(run.at('ask:refusal'));
        expect(run.events).not.toContain('pan');
        expect(run.events.filter(event => event.startsWith('walk:'))).toEqual([]);
    });

    it('stands the door with no town in it when the town\'s painting will not load, and no door and no town without the door\'s art; every line still plays', async () => {
        const noTown = summit({ missing: ['partner-town-dusk'], answer: 'trade' });
        const noDoor = summit({ missing: ['Door_Dusk'], answer: 'trade' });
        const full = summit({ answer: 'trade' });
        await Promise.all([noTown.answer, noDoor.answer, full.answer]);
        expect(noTown.images.map(image => image.key)).toEqual([DOOR]);
        expect(noDoor.images).toEqual([]);
        for (const run of [noTown, noDoor]) expect(run.said).toEqual(full.said);
    });
});

describe('A3-2a on the Temporal Tower summit set: the scene', () => {
    it('reads the square\'s lines, in order, around the Partner\'s refusal', async () => {
        const run = summit({ answer: 'well', wellReply: 'met' });
        await expect(run.answer).resolves.toBe('well');
        const expected = [
            ...keysOf(L.open),
            ...keysOf(L.quarrel),
            ...keysOf(L.lane),
            ...keysOf(L.offer),
            L.door[0].key,
            ...keysOf(L.visit),
            L.door[1].key,
            ...keysOf(L.threshold),
            REFUSAL_CHOICE.prompt,
            ...keysOf(L.shut),
            ...keysOf(L.hold),
            ...keysOf(L.close),
        ];
        expect(run.said).toEqual(expected);
        expect(run.asked).toHaveLength(1);
        expect(run.asked[0].speaker).toEqual(expect.objectContaining({ species: REGION_STORY_PARTNER.species }));
    });

    it('leaves the well\'s option out on a save that never answered it, and closes as `door`', async () => {
        const run = summit({ wellReply: null });
        await expect(run.answer).resolves.toBe('door');
        expect(run.asked[0].choice?.options.map(option => option.key)).toEqual(['trade', 'door']);
    });

    it('fades Palkia in on the opening line, after Dialga and the pair are standing', async () => {
        const run = summit({ answer: 'trade' });
        await run.answer;
        const palkia = ACT3_SQUARE_CAST.palkia.species;
        expect(run.at(`fade:${palkia}:0`)).toBeGreaterThan(run.at(`spawn:${ACT3_SQUARE_CAST.dialga.species}`));
        const shown = run.at(`fade:${palkia}:1`);
        expect(shown).toBeGreaterThan(run.at(`fade:${palkia}:0`));
        expect(shown).toBeLessThan(run.at(`say:${L.open[0].key}`));
        expect(run.find(palkia)!.position).toEqual(point('palkia'));
    });

    it('steps the pair through the door into the held hour and back out on the last line of the visit', async () => {
        const run = summit({ answer: 'trade' });
        await run.answer;
        const { hero } = run.ctx.script.cast;
        const gone = run.at(`fade:${hero.species}:0`);
        expect(gone).toBeGreaterThan(run.at(`say:${L.visit[0].key}`));
        expect(gone).toBeLessThan(run.at(`say:${L.visit[1].key}`));
        const back = run.events.indexOf(`fade:${hero.species}:1`, gone);
        expect(back).toBeLessThan(run.at(`say:${L.visit.at(-1)!.key}`));
        expect(back).toBeGreaterThan(run.at(`say:${L.visit.at(-2)!.key}`));
    });

    it('plays the score\'s cue as the door opens, stops it after the refusal, and the opening under the hold', async () => {
        const run = summit({ answer: 'trade' });
        await run.answer;
        expect(run.at('score:cue')).toBeLessThan(run.at(`say:${L.door[0].key}`));
        expect(run.at('score:cue')).toBeGreaterThan(run.at(`say:${L.offer.at(-1)!.key}`));
        expect(run.at('score:stop')).toBeGreaterThan(run.at('ask:refusal'));
        expect(run.at('score:stop')).toBeLessThan(run.at(`say:${L.shut[0].key}`));
        expect(run.at('score:opening')).toBeGreaterThan(run.at(`say:${L.shut[0].key}`));
        expect(run.at('score:opening')).toBeLessThan(run.at(`say:${L.hold[0].key}`));
        expect(run.score.stop).toHaveBeenCalledWith(250);
    });

    it('sends the Partner down the stair, fading, and ends on the fade the set holds for the way home', async () => {
        const run = summit({ answer: 'trade' });
        await run.answer;
        const partner = run.find(REGION_STORY_PARTNER.species)!;
        expect(partner.position).toEqual(markFrom(point('spawn'), SUMMIT_SET_MARKS.stairs));
        expect(partner.alpha).toBe(0);
        expect(run.events.at(-1)).toBe('restore-camera');
        expect(run.at('fade-out')).toBeGreaterThan(run.at(`say:${L.close[0].key}`));
    });

    it('strikes the set either way: the cast, the door and the town, the light and the grade; the walker where the hero stood', async () => {
        const told = summit({ answer: 'trade' });
        await told.answer;
        const failed = summit({ failOn: L.lane[0].key });
        await expect(failed.answer).rejects.toThrow(L.lane[0].key);
        for (const run of [told, failed]) {
            expect(run.removed).toHaveLength(run.actors.length);
            expect(run.grade.every(part => part.destroyed)).toBe(true);
            expect(run.lamp.every(part => part.destroyed)).toBe(true);
            expect(run.raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
            expect(run.raw.restoreCamera).toHaveBeenCalled();
        }
        for (const run of [told, failed]) {
            expect(run.images.map(image => image.key)).toEqual([DOOR, TOWN]);
            expect(run.images.every(image => image.destroyed)).toBe(true);
        }
        const hero = told.find(told.ctx.script.cast.hero.species)!;
        expect(told.raw.standPlayer).toHaveBeenCalledWith(hero.position, 'down');
    });
});
