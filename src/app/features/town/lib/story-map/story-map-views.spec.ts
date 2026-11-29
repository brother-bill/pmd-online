import { describe, expect, it } from 'vitest';
import EN from '../../../../../../public/i18n/en.json';
import { ACT2_SQUARE_LINES } from '../../scenes/hub-world/act2-square-cutscenes';
import { ACT2_LANDING_LINES } from '../../scenes/district/act2-landing-cutscenes';
import { ACT3_SQUARE_LINES } from '../../scenes/hub-world/act3-square-cutscenes';
import { ACT3_NORTH_LINES } from '../../scenes/hub-world/act3-north-cutscenes';
import { ACT4_SQUARE_LINES } from '../../scenes/hub-world/act4-square-cutscenes';
import type { SceneLine } from '../../../story/scenes/story-staging';
import { STORY_MAP_STEPS, STORY_MAP_VIEWS, type StoryMapSceneName } from './story-map-views';
import { storyMapCueKeysMissing, storyMapPainting, storyMapPoint, type StoryMapCue, type StoryMapPlace, type StoryMapView } from './story-map';

/**
 * Every map a cutscene shows (owner playtest 2026-11-29), held to the scene
 * it is cued in: each step's keys are lines its scene really says, in the
 * order it says them, every view's places are on the map, every close-up
 * has a painting, and each use is short.
 */

/** Each scene's lines, in the order it says them (the tables it passes through its map step). */
const SCENE_LINES: Readonly<Record<StoryMapSceneName, readonly SceneLine[]>> = {
    teamAlakazam: [...ACT2_SQUARE_LINES.teamAlakazam.arrive, ...ACT2_SQUARE_LINES.teamAlakazam.map, ...ACT2_SQUARE_LINES.teamAlakazam.orders, ...ACT2_SQUARE_LINES.teamAlakazam.after],
    saltlight: Object.values(ACT2_LANDING_LINES.saltlight).flat(),
    refrain: [...ACT3_SQUARE_LINES.refrain.arrive, ...ACT3_SQUARE_LINES.refrain.east, ...ACT3_SQUARE_LINES.refrain.map, ...ACT3_SQUARE_LINES.refrain.after],
    observatory: [...ACT3_NORTH_LINES.observatory.open, ...ACT3_NORTH_LINES.observatory.talk, ...ACT3_NORTH_LINES.observatory.doors],
    summit: [...ACT3_NORTH_LINES.map.open, ...ACT3_NORTH_LINES.map.hold],
    twoSeats: [
        ...ACT4_SQUARE_LINES.twoSeats.open,
        ...ACT4_SQUARE_LINES.twoSeats.starly,
        ...ACT4_SQUARE_LINES.twoSeats.map,
        ...ACT4_SQUARE_LINES.twoSeats.margin,
        ...ACT4_SQUARE_LINES.twoSeats.plain,
        ...ACT4_SQUARE_LINES.twoSeats.road,
    ],
    harrowfield: [...ACT4_SQUARE_LINES.harrowfield.open, ...ACT4_SQUARE_LINES.harrowfield.carrot, ...ACT4_SQUARE_LINES.harrowfield.village],
    lastlight: [...ACT4_SQUARE_LINES.lastlight.open, ...ACT4_SQUARE_LINES.lastlight.lamp, ...ACT4_SQUARE_LINES.lastlight.board],
    threeSeats: [...ACT4_SQUARE_LINES.threeSeats.open, ...ACT4_SQUARE_LINES.threeSeats.talk, ...ACT4_SQUARE_LINES.threeSeats.close],
};

/** The longest a map stays up, in lines (owner: "keeping each use short"). */
const MAX_LINES_UP = 5;

function enText(key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), EN);
}

const steps = Object.entries(STORY_MAP_STEPS) as [StoryMapSceneName, Readonly<Record<string, StoryMapCue>>][];

describe('STORY_MAP_STEPS', () => {
    it.each(steps)('%s: cues only lines its scene says', (scene, step) => {
        expect(storyMapCueKeysMissing(SCENE_LINES[scene], step)).toEqual([]);
    });

    it.each(steps)('%s: brings the map up before taking it down, and keeps each use short', (scene, step) => {
        const lines = SCENE_LINES[scene];
        const cued = lines.map((line, i) => ({ i, cue: Object.hasOwn(step, line.key) ? step[line.key] : undefined })).filter(entry => entry.cue !== undefined);
        expect(cued[0].cue, `${scene} opens with a hide`).not.toBe('hide');
        let upFrom: number | null = null;
        for (const { i, cue } of cued) {
            if (cue === 'hide') {
                expect(upFrom, `${scene}: a hide with no map up`).not.toBeNull();
                expect(i - upFrom!, `${scene}: up for ${i - upFrom!} lines`).toBeLessThanOrEqual(MAX_LINES_UP);
                upFrom = null;
            } else if (upFrom === null) {
                upFrom = i;
            }
        }
        // A map left up rides to the scene's end: it must be near the end, not halfway through.
        if (upFrom !== null) expect(lines.length - upFrom, `${scene}: left up for the last ${lines.length - upFrom} lines`).toBeLessThanOrEqual(MAX_LINES_UP);
    });

    it('shows a map in every scene the ticket names: its first mention, each region opening, and Alakazam keeping it', () => {
        expect(Object.keys(STORY_MAP_STEPS).sort()).toEqual(
            ['harrowfield', 'lastlight', 'observatory', 'refrain', 'saltlight', 'summit', 'teamAlakazam', 'threeSeats', 'twoSeats'].sort(),
        );
        // The first mention of the map in the story: A2-0b's "I keep a map".
        expect(STORY_MAP_STEPS.teamAlakazam['story.act2.alakazam.5']).toBe(STORY_MAP_VIEWS.act2Quiet);
        expect(String(enText('story.act2.alakazam.5'))).toContain('map');
    });

    it('every line it cues on has English', () => {
        for (const [, step] of steps) for (const key of Object.keys(step)) expect(typeof enText(key), key).toBe('string');
    });
});

describe('STORY_MAP_VIEWS', () => {
    const views = Object.entries(STORY_MAP_VIEWS) as [string, StoryMapView][];

    it('has one id per view', () => {
        const ids = views.map(([, view]) => view.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it.each(views)('%s: every place is on the map, and a close-up has its region map', (_name, view) => {
        const places: StoryMapPlace[] = [
            ...(view.highlight ?? []),
            ...(view.pins ?? []).map(pin => pin.at),
            ...(view.gray ?? []),
            ...(view.grayRecedes ?? []),
            ...(view.route ?? []),
        ];
        for (const place of places) expect(storyMapPoint(place), place).not.toBeNull();
        if (view.closeUp) expect(storyMapPainting(view.closeUp), view.closeUp).not.toBeNull();
        if (view.route) expect(view.route.length).toBeGreaterThanOrEqual(2);
    });

    it('never shows a close-up of the place a scene already stands on (its painting is the backdrop)', () => {
        expect(STORY_MAP_VIEWS.act2Saltlight).not.toHaveProperty('closeUp');
        expect(STORY_MAP_VIEWS.act3MapWall).not.toHaveProperty('closeUp');
        expect(STORY_MAP_VIEWS.act4Lastlight).not.toHaveProperty('closeUp');
        expect(STORY_MAP_VIEWS.act4King).not.toHaveProperty('closeUp');
    });

    it('the map road is one road: the same in the summit, the margin, the Gate, Harrowfield, Lastlight and the guild', () => {
        const road = STORY_MAP_VIEWS.act3RoadDrawn.route;
        for (const view of [
            STORY_MAP_VIEWS.act3WhereItSpreads,
            STORY_MAP_VIEWS.act4MapRoad,
            STORY_MAP_VIEWS.act4GateRoad,
            STORY_MAP_VIEWS.act4FirstDoor,
            STORY_MAP_VIEWS.act4King,
            STORY_MAP_VIEWS.act4Lastlight,
            STORY_MAP_VIEWS.act4OutOfDate,
        ]) {
            expect(view.route, view.id).toEqual(road);
        }
        expect(road?.at(-1)).toBe('the-worlds-edge');
    });
});
