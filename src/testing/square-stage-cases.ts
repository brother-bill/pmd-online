import LIVE from './fixtures/square-v5.json';
import SHIPPED_OBSTACLES from './fixtures/hub-obstacles.json';
import { reachGrid } from './station-reach';
import type { ObstacleFixture, ReachGrid } from './station-reach';
import { faults, fmt, stageRun } from './stage-walk-audit';
import type { StagedCast, StageRunParts } from './stage-walk-audit';
import { stageGround } from '../app/shared/lib/cutscene-stage/stage-ground';
import { StoryScript } from '../app/features/story/lib/story-script';
import { arrivalPoint } from '../app/core/scenes/district-kit/district-descriptor';
import { readDistrictMap } from '../app/core/scenes/district-kit/district-map';
import type { ColliderSpec, MapPoint } from '../app/core/scenes/district-kit/district-map';
import { SQUARE_LAYOUT, squareV5Layout, storyGatePoint } from '../app/features/town/scenes/hub-world/square-layout';
import type { SquareLayout } from '../app/features/town/scenes/hub-world/square-layout';
import { v4TiledMap } from '../app/features/town/scenes/hub-world/square-v4-layout';
import { parseSquareV5Contract } from '../app/features/town/scenes/hub-world/square-v5-contract';
import { OLD_WELL_ART, oldWellFootprint } from '../app/features/town/scenes/hub-world/square-old-well';
import { BELL_CHOICE_ID } from '../app/features/town/scenes/hub-world/vignette-bell-cutscene';

/**
 * The square's ground, for holding a story scene's cast to it (owner report
 * 2026-11-06: "Charizard and Alakazam's team ignore the town's hitboxes").
 *
 * Two squares: the live v5 contract (`square-v5.json`, with the counter
 * fronts `v5Colliders` adds and the Old Well's rim the scene stands up), and
 * the shipped square it falls back to (`hub-obstacles.json`). Each carries
 * its waypoints, keepers and stone where the layout puts them, and every
 * place an entry can put the player.
 *
 * `hub-cutscene-ground.spec.ts` plays every square scene it lists through
 * here. A scene with its own spec holds its cast to the same ground with
 * `squareSceneFaults`, and names that spec in a `// stage-audit: <spec>`
 * marker in the scene's file, which that guard's "every staged cast is
 * audited" accepts in place of a row in its lists.
 */

const { contract } = parseSquareV5Contract(LIVE);
const V5 = squareV5Layout(contract!, path => path);

/** The Old Well's art is 42×52 (`square-old-well.ts`); its rim is a solid the square stands up. */
const OLD_WELL = { kind: 'rect' as const, ...oldWellFootprint(OLD_WELL_ART.h) };

export interface SquareCase {
    name: string;
    layout: SquareLayout;
    width: number;
    height: number;
    colliders: ColliderSpec[];
    anchors: ReadonlyMap<string, MapPoint>;
    arrivals: MapPoint[];
}

function v5Case(): SquareCase {
    const map = readDistrictMap(v4TiledMap(V5.v4!.contract, ''));
    const descriptor = V5.descriptor;
    const arrivals = [
        descriptor.spawnDefault,
        ...Object.keys(descriptor.spawns ?? {}).map(from => arrivalPoint(descriptor, map, from).spawn),
    ];
    return {
        name: 'square v5 (live)',
        layout: V5,
        width: map.widthPx,
        height: map.heightPx,
        colliders: [...map.colliders, OLD_WELL],
        anchors: map.anchors,
        arrivals,
    };
}

function shippedCase(): SquareCase {
    const fixture = SHIPPED_OBSTACLES as ObstacleFixture;
    const descriptor = SQUARE_LAYOUT.descriptor;
    return {
        name: 'shipped square (fallback)',
        layout: SQUARE_LAYOUT,
        width: fixture.mapWidth,
        height: fixture.mapHeight,
        colliders: [...fixture.colliders, OLD_WELL],
        anchors: new Map(),
        arrivals: [descriptor.spawnDefault, ...Object.values(descriptor.spawnFallbacks ?? {})],
    };
}

/** The live square first, then the fallback. */
export const SQUARE_CASES: readonly SquareCase[] = [v5Case(), shippedCase()];

const GRIDS = new WeakMap<SquareCase, ReachGrid>();

/** The flood a square's walkers are judged by, from the square's default spawn (flooded once per square). */
export function squareGrid(square: SquareCase): ReachGrid {
    let grid = GRIDS.get(square);
    if (!grid) {
        const fixture: ObstacleFixture = { mapWidth: square.width, mapHeight: square.height, colliders: square.colliders };
        grid = reachGrid(fixture, square.layout.descriptor.spawnDefault);
        GRIDS.set(square, grid);
    }
    return grid;
}

/** A station's point on this square, keeper or not (`DistrictScene.stationAt`). */
export function squareStationAt(square: SquareCase, key: string): MapPoint | null {
    const row = square.layout.stations.find(candidate => candidate.key === key);
    const at = row ? (square.anchors.get(row.anchor) ?? row) : null;
    return at ? { x: at.x, y: at.y } : null;
}

/**
 * "The gate" a scene's `waypoint('gate')` reads on this square, by
 * `storyWaypoint`'s own rule (`storyGatePoint`). The gate station has no
 * keeper, so it is a station point, never `npcAt`'s.
 */
export function squareGate(square: SquareCase): MapPoint {
    return storyGatePoint(square.layout, squareStationAt(square, 'gate')) ?? { x: 300, y: 150 };
}

/**
 * The context every square scene takes, on this square, with the player
 * standing at `player`: a superset of the square's scene contexts (Act 2-4,
 * the Charter, the Jirachi week, the bell), every hook a no-op. Spread
 * `overrides` over it for a scene that needs an answer (`say`) or a spy.
 */
export function squareContext(square: SquareCase, player: MapPoint, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    const station = (key: string): MapPoint | null => {
        const row = square.layout.stations.find(candidate => candidate.key === key);
        if (!row?.npcId) return null;
        const at = square.anchors.get(row.anchor) ?? row;
        return { x: at.x, y: at.y };
    };
    const stationAt = (key: string): MapPoint | null => squareStationAt(square, key);
    const gate = squareGate(square);
    // Where the scene reads them: Jirachi's own spot on the stone, the south road's landing, the hill.
    const stone = square.layout.jirachiStone;
    const southRoad = square.layout.roads.find(road => road.name === 'south')?.returnSpawn ?? square.layout.descriptor.spawnDefault;
    const hill = square.anchors.get('hill') ?? square.layout.hillPoint;
    const hero = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
    const partner = { species: 'Eevee', dexNo: 133, name: 'Partner' };
    return {
        script: new StoryScript({ instant: (key: string) => key }, { hero, partner }),
        speciesName: (species: string) => species,
        // The bell's one walk is the "sit closer" answer; every other choice is a "later".
        say: async () => ({ [BELL_CHOICE_ID]: 'sit-closer' }),
        waypoint: (name: 'gate' | 'spawn', dx = 0, dy = 0) => {
            const at = name === 'spawn' ? square.layout.descriptor.spawnDefault : gate;
            return { x: at.x + dx, y: at.y + dy };
        },
        npcAt: station,
        stationAt,
        stone: () => ({ x: stone.x, y: stone.y }),
        hill: () => ({ x: hill.x, y: hill.y }),
        southRoad: () => ({ x: southRoad.x, y: southRoad.y }),
        roadAt: (name: string) => {
            const landing = square.layout.roads.find(road => road.name === name)?.returnSpawn;
            return landing ? { x: landing.x, y: landing.y } : null;
        },
        hillWaypoint: () => ({ x: hill.x, y: hill.y }),
        playerSprite: { x: player.x, y: player.y },
        reducedMotion: () => true,
        daysAway: null,
        setStationNpcVisible: () => undefined,
        setPlayerVisible: () => undefined,
        restagePost: async () => undefined,
        playSfx: () => undefined,
        playMusic: () => undefined,
        playSting: () => undefined,
        endSting: () => undefined,
        playScoreCue: () => undefined,
        playEveningTheme: () => undefined,
        crossfadeToHubTheme: () => undefined,
        restoreTheme: () => undefined,
        restoreCamera: () => undefined,
        // Team Alakazam's ending (doc 87 §3.3): the guild's stairs, lit; the camera framed on them.
        stairsAt: () => stationAt('stairs'),
        lightStairs: () => undefined,
        frameOn: async () => undefined,
        ...overrides,
    };
}

/** A scene as the square plays it: handed the context, with the run's stage, director and scene in it. */
export type SquareScenePlay = (ctx: Record<string, unknown>) => Promise<unknown>;

/** One run of a scene on this square with the player at `player`: who it staged, and what `faults` says of them. */
export async function playOnSquare(
    square: SquareCase,
    player: MapPoint,
    play: SquareScenePlay,
    overrides: Record<string, unknown> = {},
): Promise<{ cast: StagedCast[]; faults: string[] }> {
    const ground = stageGround({ width: square.width, height: square.height, colliders: square.colliders, home: player });
    const cast = await stageRun(ground, (parts: StageRunParts) => play({ ...squareContext(square, player, overrides), ...parts }));
    return { cast, faults: faults(squareGrid(square), cast) };
}

/**
 * Play a scene on this square from every arrival point and return every
 * fault, each prefixed with where the player stood. `[]` is a pass. A
 * scene's own spec asserts `toEqual([])` for each of `SQUARE_CASES`, and
 * that its run staged somebody (`playOnSquare`'s `cast`) so an early return
 * cannot pass for clean ground.
 */
export async function squareSceneFaults(square: SquareCase, play: SquareScenePlay, overrides: Record<string, unknown> = {}): Promise<string[]> {
    const problems: string[] = [];
    for (const arrival of square.arrivals) {
        const run = await playOnSquare(square, arrival, play, overrides);
        problems.push(...run.faults.map(line => `player at ${fmt(arrival)}: ${line}`));
    }
    return problems;
}
