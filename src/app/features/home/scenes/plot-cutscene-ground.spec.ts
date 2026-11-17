import { describe, expect, it } from 'vitest';
import { terrainMapJson, terrainObstacles } from '../../../../testing/home-zone-maps';
import { campSolidBoxes, reachGrid } from '../../../../testing/station-reach';
import { faults, fmt, onGround, stageRun } from '../../../../testing/stage-walk-audit';
import type { StageRunParts } from '../../../../testing/stage-walk-audit';
import { TERRAINS } from '../../../shared/config/terrain-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { stageGround } from '../../../shared/lib/cutscene-stage/stage-ground';
import type { StagePoint } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { playHomeArrival } from '../../story/lib/home-arrival-cutscene';
import { StoryScript } from '../../story/lib/story-script';
import { arrivalPoint } from '../../../core/scenes/district-kit/district-descriptor';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';
import { playTutorialThanks } from './tutorial-thanks-cutscene';

/**
 * Every plot's story cast keeps to the plot's ground, as the square's does
 * (`hub-cutscene-ground.spec.ts`, owner report 2026-11-06). A plot is a
 * `DistrictScene`, so its stage walks on the same `StageGround`: the map's
 * colliders, the house where the plot stands it up as solid
 * (`campSolidBoxes`), the edges, and the ground the player arrived on.
 *
 * Two scenes stage a cast on a plot, both around the arriving hero: the
 * tutorial rescue's thank-you (the parent waits west of the hero, the child
 * runs over, the family walks off to the road home) and the home welcome
 * (the Partner walks to the east road). Every camp and home zone is a row,
 * and every place an entry can stand the player is a run; the cast is
 * judged by `station-reach.ts`'s flood (`stage-walk-audit.ts`).
 */

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Partner' };

const script = () => new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER });

interface PlotCase {
    id: string;
    width: number;
    height: number;
    colliders: ReturnType<typeof terrainObstacles>['colliders'];
    door: MapPoint;
    road: { x: number; y: number; w: number; h: number };
    arrivals: MapPoint[];
}

function plotCase(terrain: (typeof TERRAINS)[number]): PlotCase {
    const fixture = terrainObstacles(terrain.id);
    const map = readDistrictMap(terrainMapJson(terrain.id));
    const door = fixture.stations?.find(station => station.name === 'house');
    const road = map.exits.get('hub');
    if (!door || !road) throw new Error(`${terrain.id}: no house or no road home`);
    const descriptor = terrain.descriptor;
    const froms = [undefined, ...Object.keys(descriptor.spawns ?? {})];
    const arrivals = froms.map(from => arrivalPoint(descriptor, map, from).spawn);
    return {
        id: terrain.id,
        width: map.widthPx,
        height: map.heightPx,
        colliders: [...fixture.colliders, ...campSolidBoxes(terrain.id, door).map(rect => ({ kind: 'rect' as const, ...rect }))],
        door,
        road,
        arrivals: arrivals.filter((point, i) => arrivals.findIndex(other => other.x === point.x && other.y === point.y) === i),
    };
}

/** Where the plot puts the Partner for both scenes (`PlotScene.partnerMark`). */
const partnerMark = (player: StagePoint): StagePoint => ({ x: player.x, y: player.y + CELL_PX });

const SCENES: Record<string, (plot: PlotCase, player: StagePoint, parts: StageRunParts) => Promise<unknown>> = {
    'the tutorial thanks': (plot, player, { stage, director }) => playTutorialThanks({
        script: script(),
        staging: {
            stage,
            director,
            playerSprite: player,
            partnerMark: partnerMark(player),
            road: { x: plot.road.x + plot.road.w / 2, y: plot.road.y + plot.road.h / 2 },
        },
        say: async () => ({}),
        hold: work => work(),
        speaker: species => ({ species, dexNo: 1, name: species }),
        itemName: id => id,
        reducedMotion: false,
        chime: () => undefined,
        pay: async () => [],
    }, () => true),
    'the home welcome': (plot, player, { stage, director }) => playHomeArrival({
        stage,
        director,
        script: script(),
        partnerStart: partnerMark(player),
        eastRoad: { x: plot.road.x - CELL_PX, y: plot.road.y + plot.road.h / 2 },
        say: async () => ({}),
    }),
};

describe.each(TERRAINS.map(plotCase))('plot scenes keep to the ground: $id', plot => {
    const grid = reachGrid(
        { mapWidth: plot.width, mapHeight: plot.height, colliders: plot.colliders },
        plot.arrivals[0],
    );

    it('stands every arrival point on the ground the flood reaches', () => {
        for (const arrival of plot.arrivals) expect(onGround(grid, arrival), fmt(arrival)).toBe(true);
    });

    for (const [title, play] of Object.entries(SCENES)) {
        it(`${title}: every walker stands and walks on clear ground, from every arrival`, async () => {
            const problems: string[] = [];
            let walked = 0;
            for (const arrival of plot.arrivals) {
                const ground = stageGround({ width: plot.width, height: plot.height, colliders: plot.colliders, home: arrival });
                const cast = await stageRun(ground, parts => play(plot, arrival, parts));
                expect(cast.length, `${title} staged nobody`).toBeGreaterThan(0);
                walked += cast.reduce((n, actor) => n + actor.walks.length, 0);
                problems.push(...faults(grid, cast).map(line => `player at ${fmt(arrival)}: ${line}`));
            }
            expect(problems).toEqual([]);
            expect(walked, `${title} walked nobody`).toBeGreaterThan(0);
        });
    }
});
