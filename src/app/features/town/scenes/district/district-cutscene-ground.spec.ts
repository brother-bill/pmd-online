import { describe, expect, it } from 'vitest';
import NORTH_MAP from '../../../../../../public/maps/north.json';
import { reachGrid } from '../../../../../testing/station-reach';
import { faults, fmt, near, onGround, stageRun } from '../../../../../testing/stage-walk-audit';
import type { StageRunParts } from '../../../../../testing/stage-walk-audit';
import { stageGround } from '../../../../shared/lib/cutscene-stage/stage-ground';
import { StoryScript } from '../../../story/lib/story-script';
import { CAFE_MARKS, CAFE_STATION, cafeMark, playCafeVisitor } from './act2-cafe-cutscene';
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
 * Latias by Spinda's counter, stands the hero and the Partner in front of
 * it, and has her rise 72px over the café. All three are walkers: they
 * stand on the grounds, sort by their feet, and her rise is a `walkTo`, so
 * they are held to every rule a walker is. Each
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

    it('A2-2a the café visitor: Latias and the party stand by the counter and she rises on clear ground, from every arrival', async () => {
        const post = stationAt(CAFE_STATION);
        const problems: string[] = [];
        for (const arrival of ARRIVALS) {
            const ground = stageGround({ width: MAP.widthPx, height: MAP.heightPx, colliders: grounds.colliders, home: arrival });
            const cast = await stageRun(ground, parts => playCafeVisitor(cafeContext(parts)));
            expect(cast.map(actor => actor.species).sort(), `player at ${fmt(arrival)}`).toEqual(['Eevee', 'Latias', 'Pikachu']);
            for (const who of Object.keys(CAFE_MARKS) as (keyof typeof CAFE_MARKS)[]) {
                const mark = cafeMark(post, who);
                const actor = cast.find(member => member.species === { latias: 'Latias', hero: HERO.species, partner: PARTNER.species }[who])!;
                // A walker on the grounds, stood where the scene asked: every
                // mark is already ground, so the stage did not move it off a wall.
                expect(actor.footing).toBe('ground');
                expect(onGround(grid, mark), `${who} mark ${fmt(mark)}`).toBe(true);
                expect(near(actor.spawn, mark), `${who} spawned at ${fmt(actor.spawn)}, asked ${fmt(mark)}`).toBe(true);
            }
            const latias = cast.find(member => member.species === 'Latias')!;
            expect(latias.walks.length, 'Latias never rose').toBe(1);
            // Her rise heads north, away from the party, not round it.
            const [rise] = latias.walks;
            const end = rise.legs.at(-1) ?? rise.from;
            expect(end.y, `rise ends at ${fmt(end)}`).toBeLessThan(rise.from.y);
            problems.push(...faults(grid, cast).map(line => `player at ${fmt(arrival)}: ${line}`));
        }
        expect(problems).toEqual([]);
    });
});
