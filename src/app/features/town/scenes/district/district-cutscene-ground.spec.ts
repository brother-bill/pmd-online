import { describe, expect, it } from 'vitest';
import NORTH_MAP from '../../../../../../public/maps/north.json';
import { reachGrid } from '../../../../../testing/station-reach';
import { faults, fmt, near, onGround, stageRun } from '../../../../../testing/stage-walk-audit';
import type { StageRunParts } from '../../../../../testing/stage-walk-audit';
import { stageGround } from '../../../../shared/lib/cutscene-stage/stage-ground';
import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { StoryScript } from '../../../story/lib/story-script';
import { CAFE_SEAT_DX, CAFE_STATION, playCafeVisitor } from './act2-cafe-cutscene';
import type { CafeVisitorContext } from './act2-cafe-cutscene';
import { colosseumBuildingLayout } from './colosseum-building';
import { arrivalPoint } from '../../../../core/scenes/district-kit/district-descriptor';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import type { ColliderSpec, MapPoint, MapRect, TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { poiSolidRects } from './district-poi';
import { GUILD_GROUNDS_LAMP_LAYOUTS } from './guild-grounds-lamps';
import { GUILD_GROUNDS_POIS } from './guild-grounds-pois';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';

/**
 * Every Guild Grounds story cast keeps to the grounds' ground, as the
 * square's (`hub-cutscene-ground.spec.ts`) and the plots'
 * (`plot-cutscene-ground.spec.ts`) do (owner report 2026-11-06). The Guild
 * Grounds is a `DistrictScene`, so its stage walks on the same
 * `StageGround`: the map's colliders plus every solid the scene stands up
 * after it reads the map (the street lamps' feet, the points of interest's
 * footprints, and the Colosseum's walls once its gate is open).
 *
 * One scene stages a cast here: A2-2a (`act2-cafe-cutscene.ts`), which seats
 * Latias beside the café's lawn table and has her rise 72px over the trees
 * behind it. She is a walker: she sits on the lawn, sorts by her feet, and
 * her rise is a `walkTo`, so she is held to every rule a walker is. Each
 * place an arrival can stand the player is a run (the beat plays on
 * arrival), with and without the Colosseum up; the cast is judged by
 * `station-reach.ts`'s flood (`stage-walk-audit.ts`).
 */

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Partner' };

const MAP = readDistrictMap(NORTH_MAP as unknown as TiledMapJson);

const rects = (list: readonly MapRect[]): ColliderSpec[] => list.map(rect => ({ kind: 'rect' as const, ...rect }));

/** A station's point as the scene mounts it: its anchor on the map, else the row's own fallback. */
function stationAt(key: string): MapPoint {
    const row = NORTH_STATIONS.find(station => station.key === key);
    if (!row) throw new Error(`no '${key}' station on the Guild Grounds`);
    const at = MAP.anchors.get(row.anchor) ?? row;
    return { x: at.x, y: at.y };
}

/** `GuildGroundsScene.cafeTableAt`: the `stump_table` point nearest the café's door. */
function cafeTableAt(): MapPoint {
    const door = stationAt(CAFE_STATION);
    const tables = MAP.stations.filter(station => station.name === 'stump_table');
    if (tables.length === 0) throw new Error('north.json has no stump_table point');
    const nearest = tables.reduce((best, table) =>
        Math.hypot(table.x - door.x, table.y - door.y) < Math.hypot(best.x - door.x, best.y - door.y) ? table : best,
    );
    return { x: nearest.x, y: nearest.y };
}

interface GroundsCase {
    name: string;
    colliders: ColliderSpec[];
}

const BASE: ColliderSpec[] = [
    ...MAP.colliders,
    ...rects(GUILD_GROUNDS_LAMP_LAYOUTS.map(lamp => lamp.solid)),
    ...rects(poiSolidRects(GUILD_GROUNDS_POIS, MAP.anchors)),
];

const CASES: GroundsCase[] = [
    { name: 'Colosseum shut', colliders: BASE },
    { name: 'Colosseum open', colliders: [...BASE, ...rects(colosseumBuildingLayout(stationAt('colosseum')).solids)] },
];

const froms = [undefined, ...Object.keys(NORTH_DESCRIPTOR.spawns ?? {})];
const ARRIVALS = froms
    .map(from => arrivalPoint(NORTH_DESCRIPTOR, MAP, from).spawn)
    .filter((point, i, all) => all.findIndex(other => other.x === point.x && other.y === point.y) === i);

function cafeContext({ scene, stage, director }: StageRunParts): CafeVisitorContext {
    return {
        scene,
        stage,
        director,
        script: new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER }),
        speciesName: species => species,
        say: async () => ({}),
        cafeAt: () => stationAt(CAFE_STATION),
        cafeTableAt,
        restoreCamera: () => undefined,
    };
}

describe.each(CASES)('Guild Grounds scenes keep to the ground: $name', grounds => {
    const grid = reachGrid(
        { mapWidth: MAP.widthPx, mapHeight: MAP.heightPx, colliders: grounds.colliders },
        ARRIVALS[0],
    );

    it('stands every arrival point on the ground the flood reaches', () => {
        for (const arrival of ARRIVALS) expect(onGround(grid, arrival), fmt(arrival)).toBe(true);
    });

    it('A2-2a the café visitor: Latias sits on the café lawn and rises on clear ground, from every arrival', async () => {
        const table = cafeTableAt();
        // Where the scene asks to seat her: beside the table, facing it.
        const seat: StagePoint = { x: table.x + CAFE_SEAT_DX, y: table.y - 2 };
        const problems: string[] = [];
        for (const arrival of ARRIVALS) {
            const ground = stageGround({ width: MAP.widthPx, height: MAP.heightPx, colliders: grounds.colliders, home: arrival });
            const cast = await stageRun(ground, parts => playCafeVisitor(cafeContext(parts)));
            expect(cast.map(actor => actor.species), `player at ${fmt(arrival)}`).toEqual(['Latias']);
            const [latias] = cast;
            // A walker on the lawn, sat where the scene asked: the seat is
            // already ground, so the stage did not have to move her off a wall.
            expect(latias.footing).toBe('ground');
            expect(onGround(grid, seat), `seat ${fmt(seat)}`).toBe(true);
            expect(near(latias.spawn, seat), `spawned at ${fmt(latias.spawn)}, asked ${fmt(seat)}`).toBe(true);
            expect(latias.walks.length, 'Latias never rose').toBe(1);
            // Her rise heads north, away from the table, not round it.
            const [rise] = latias.walks;
            const end = rise.legs.at(-1) ?? rise.from;
            expect(end.y, `rise ends at ${fmt(end)}`).toBeLessThan(rise.from.y);
            problems.push(...faults(grid, cast).map(line => `player at ${fmt(arrival)}: ${line}`));
        }
        expect(problems).toEqual([]);
    });
});
