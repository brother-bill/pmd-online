import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import LIVE from '../../../../../testing/fixtures/square-v5.json';
import SHIPPED_OBSTACLES from '../../../../../testing/fixtures/hub-obstacles.json';
import { reachGrid } from '../../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../../testing/station-reach';
import { faults, firstBlock, fmt, near, onGround, stageRun } from '../../../../../testing/stage-walk-audit';
import type { CutsceneStage, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { stageGround } from '../../../../shared/lib/cutscene-stage/stage-ground';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import { StoryScript } from '../../../story/lib/story-script';
import { arrivalPoint } from '../../../../core/scenes/district-kit/district-descriptor';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import type { ColliderSpec, MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { SQUARE_LAYOUT, squareV5Layout } from './square-layout';
import type { SquareLayout } from './square-layout';
import { v4TiledMap } from './square-v4-layout';
import { parseSquareV5Contract } from './square-v5-contract';
import { oldWellFootprint } from './square-old-well';
import { playTeamAlakazamIntro } from './team-alakazam-cutscene';
import type { TeamAlakazamContext } from './team-alakazam-cutscene';
import { playRascalHeist, playTeamAlakazamAgain } from './act2-square-cutscenes';
import type { Act2SquareContext } from './act2-square-cutscenes';
import { playEmptyPost, playRefrain, playSquareSkips } from './act3-square-cutscenes';
import { playKecleonDinner } from './act2-kecleon-dinner';
import { playRewardScene } from '../../../story/lib/reward-scene';
import type { RewardSceneContext } from '../../../story/lib/reward-scene';
import type { Act3SquareContext } from './act3-square-cutscenes';
import { playCharterScene } from './charter-cutscene';
import type { CharterContext } from './charter-cutscene';
import { playJirachiDay } from './jirachi-week-cutscene';
import type { JirachiWeekContext } from './jirachi-week-cutscene';
import { BELL_CHOICE_ID, playVignetteBell } from './vignette-bell-cutscene';
import type { VignetteBellContext } from './vignette-bell-cutscene';

/**
 * Every square scene's cast keeps to the square's ground (owner report
 * 2026-11-06: "Charizard and Alakazam's team ignore the town's hitboxes; they
 * walk through buildings, walls and props").
 *
 * Each scene is PLAYED here, for real, on a real `CutsceneStage` over the
 * square's real collision — the live v5 contract (`square-v5.json`, with the
 * counter fronts `v5Colliders` adds and the Old Well's rim the scene stands
 * up), and the shipped square it falls back to (`hub-obstacles.json`) — with
 * its waypoints, keepers and stone where the layout puts them, and the player
 * standing at each place an entry can put them. Every spawn and every leg of
 * every walk is recorded off the actors and judged by `station-reach.ts`'s
 * flood, by the rules in `stage-walk-audit.ts` (the plots' scenes are held to
 * the same ones in `plot-cutscene-ground.spec.ts`).
 *
 * Under the old straight-line `walkTo`, the first case alone fails: Team
 * Alakazam's walk from the gate to the player crosses the gate's own walls.
 */

const { contract } = parseSquareV5Contract(LIVE);
const V5 = squareV5Layout(contract!, path => path);

/** The Old Well's art is 42×52 (`square-old-well.ts`); its rim is a solid the square stands up. */
const OLD_WELL = { kind: 'rect' as const, ...oldWellFootprint(52) };

interface SquareCase {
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

const CASES = [v5Case(), shippedCase()];

/** The context every square scene takes, on this square, with the player standing at `player`. */
function squareContext(square: SquareCase, player: MapPoint): Record<string, unknown> {
    const station = (key: string): MapPoint | null => {
        const row = square.layout.stations.find(candidate => candidate.key === key);
        if (!row?.npcId) return null;
        const at = square.anchors.get(row.anchor) ?? row;
        return { x: at.x, y: at.y };
    };
    const gate = square.layout.stageGate ?? station('gate') ?? { x: 300, y: 150 };
    // Where the scene reads them: Jirachi's own spot on the stone, and the south road's landing.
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
        stone: () => ({ x: stone.x, y: stone.y }),
        southRoad: () => ({ x: southRoad.x, y: southRoad.y }),
        hillWaypoint: () => ({ x: hill.x, y: hill.y }),
        playerSprite: { x: player.x, y: player.y },
        reducedMotion: () => true,
        daysAway: null,
        setStationNpcVisible: () => undefined,
        setPlayerVisible: () => undefined,
        restagePost: async () => undefined,
        playSfx: () => undefined,
        playSting: () => undefined,
        endSting: () => undefined,
        playNightTheme: () => undefined,
        playEveningTheme: () => undefined,
        crossfadeToHubTheme: () => undefined,
        restoreTheme: () => undefined,
        restoreCamera: () => undefined,
    };
}

/**
 * Every scene the square plays with a stage, by name, and whether it stages
 * anyone. Those that do not (the Kecleon dinner and A3-0a react over the
 * brothers' own station NPCs, which stand where the map puts them) are here
 * so that the day one of them gains a walking cast, that cast is held to
 * the same ground.
 */
const SCENES: Record<string, { stages: boolean; play: (ctx: Record<string, unknown>) => Promise<unknown> }> = {
    'A2-5e the Kecleon brothers\' dinner': { stages: false, play: ctx => playKecleonDinner(ctx as unknown as Act2SquareContext) },
    'A3-0a the square skips (the brothers side by side)': {
        stages: false,
        play: ctx => playSquareSkips(ctx as unknown as Act2SquareContext, { dinner: true }),
    },
    'a reward scene (three thankers, wherever the player stands)': {
        stages: true,
        play: ctx => playRewardScene(rewardContext(ctx), {
            thankers: ['Whismur', 'Bidoof', 'Tyranitar'].map(species => ({ species, lines: [{ key: 'story.common.castswap.1' }] })),
            rewards: [],
        }),
    },

    'A1-2 Team Alakazam intro': { stages: true, play: ctx => playTeamAlakazamIntro(ctx as unknown as TeamAlakazamContext) },
    'A2-0b Team Alakazam, again': { stages: true, play: ctx => playTeamAlakazamAgain(ctx as unknown as Act2SquareContext) },
    'A2-2c the Rascal heist': { stages: true, play: ctx => playRascalHeist(ctx as unknown as Act2SquareContext) },
    'A3-0b the Refrain (Team Alakazam)': { stages: true, play: ctx => playRefrain(ctx as unknown as Act2SquareContext) },
    'A3-3a the empty post': { stages: true, play: ctx => playEmptyPost(ctx as unknown as Act3SquareContext, { rascalReport: 'report' }) },
    'square.charter': { stages: true, play: ctx => playCharterScene(ctx as unknown as CharterContext) },
    'Jirachi day 1': { stages: true, play: ctx => playJirachiDay(1, ctx as unknown as JirachiWeekContext) },
    'Jirachi day 2 (Kecleon)': { stages: true, play: ctx => playJirachiDay(2, ctx as unknown as JirachiWeekContext) },
    'Jirachi day 3 (Chime)': { stages: true, play: ctx => playJirachiDay(3, ctx as unknown as JirachiWeekContext) },
    'Jirachi day 5 (Whiscash)': { stages: true, play: ctx => playJirachiDay(5, ctx as unknown as JirachiWeekContext) },
    'Jirachi day 6': { stages: true, play: ctx => playJirachiDay(6, ctx as unknown as JirachiWeekContext) },
    'A1-6 the bell vignette': { stages: true, play: ctx => playVignetteBell(ctx as unknown as VignetteBellContext) },
};

/** A reward scene's context, staged on this run's stage around the player. */
function rewardContext(ctx: Record<string, unknown>): RewardSceneContext {
    return {
        script: ctx['script'] as StoryScript,
        say: async () => ({}),
        hold: work => work(),
        speaker: species => ({ species, dexNo: 1, name: species }),
        itemName: id => id,
        reducedMotion: false,
        chime: () => undefined,
        staging: {
            stage: ctx['stage'] as CutsceneStage,
            director: ctx['director'] as CutsceneDirector,
            playerSprite: ctx['playerSprite'] as StagePoint,
        },
    };
}

for (const square of CASES) {
    describe(`square scenes keep to the ground: ${square.name}`, () => {
        const fixture: ObstacleFixture = { mapWidth: square.width, mapHeight: square.height, colliders: square.colliders };
        const grid = reachGrid(fixture, square.layout.descriptor.spawnDefault);

        it('stands every arrival point on the ground the flood reaches', () => {
            // The player is the stage's `home`, so each one must be walkable ground.
            for (const arrival of square.arrivals) expect(onGround(grid, arrival), fmt(arrival)).toBe(true);
        });

        for (const [title, { stages, play }] of Object.entries(SCENES)) {
            it(`${title}: every walker stands and walks on clear ground, from every arrival`, async () => {
                const problems: string[] = [];
                let walked = 0;
                for (const arrival of square.arrivals) {
                    const ground = stageGround({ width: square.width, height: square.height, colliders: square.colliders, home: arrival });
                    const cast = await stageRun(ground, parts => play({ ...squareContext(square, arrival), ...parts }));
                    if (stages) expect(cast.length, `${title} staged nobody`).toBeGreaterThan(0);
                    else expect(cast.map(actor => actor.species), `${title} reacts over the map's own NPCs`).toEqual([]);
                    walked += cast.reduce((n, actor) => n + actor.walks.length, 0);
                    problems.push(...faults(grid, cast).map(line => `player at ${fmt(arrival)}: ${line}`));
                }
                expect(problems).toEqual([]);
                if (stages) expect(walked, `${title} walked nobody`).toBeGreaterThan(0);
            });
        }
    });
}

describe('the bug this guards: Team Alakazam on the old straight line', () => {
    it('crosses a collider walking from the gate to the player on square v5, and does not on its ground', () => {
        const square = CASES[0];
        const grid = reachGrid({ mapWidth: square.width, mapHeight: square.height, colliders: square.colliders }, square.layout.descriptor.spawnDefault);
        const gate = { x: square.layout.stageGate!.x, y: square.layout.stageGate!.y + 24 };
        const player = square.layout.descriptor.spawnDefault;
        // A2-0b's leader: straight to the midpoint, then (what the walk-and-talk
        // reads as) on to the player.
        expect(firstBlock(grid, gate, player)).not.toBeNull();

        const ground = stageGround({ width: square.width, height: square.height, colliders: square.colliders, home: player });
        const legs = ground.route(gate, player);
        let at = gate;
        for (const leg of legs) {
            expect(firstBlock(grid, at, leg), `${fmt(at)} → ${fmt(leg)}`).toBeNull();
            at = leg;
        }
        expect(near(at, player)).toBe(true);
    });
});

/**
 * Every file that stages a cast is accounted for, so a new scene with a
 * walking cast cannot miss the audit above: it is either played here, in
 * `plot-cutscene-ground.spec.ts`, `district-cutscene-ground.spec.ts` or
 * `landing-cutscene-ground.spec.ts`, or it is on a stage with no map ground
 * (a dungeon floor, the beach's set), or nobody in it walks and every spawn
 * says it is off the ground on purpose (`StageFooting` 'post' or 'air').
 */
describe('every staged cast is audited', () => {
    // Specs are bundled for the browser but execute in Node, so reach process via globalThis.
    const root = join((globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '', 'src/app');

    const PLAYED = [
        'features/town/scenes/hub-world/team-alakazam-cutscene.ts',
        'features/town/scenes/hub-world/act2-square-cutscenes.ts',
        'features/town/scenes/hub-world/act3-square-cutscenes.ts',
        'features/town/scenes/hub-world/charter-cutscene.ts',
        'features/town/scenes/hub-world/jirachi-week-cutscene.ts',
        'features/town/scenes/hub-world/vignette-bell-cutscene.ts',
        'features/story/lib/reward-scene.ts',
        // On every plot map.
        'features/home/scenes/tutorial-thanks-cutscene.ts',
        'features/story/lib/home-arrival-cutscene.ts',
        // On the Guild Grounds (`district-cutscene-ground.spec.ts`).
        'features/town/scenes/district/act2-cafe-cutscene.ts',
        // On the Landing (`landing-cutscene-ground.spec.ts`): nobody walks,
        // but the crowd are walkers set down on the bank, so their spots are
        // judged by the flood rather than excused as posts.
        'features/town/scenes/district/act2-festival-cutscene.ts',
    ];
    /** A stage built without ground: a dungeon's or the beach's. */
    const NO_GROUND = [
        'features/dungeon/scenes/dungeon.scene.ts',
        'features/dungeon/scenes/tutorial-memory-room.ts',
        'features/story/scenes/beach-intro/beach-intro-cutscene.ts',
        'features/story/scenes/beach-intro/beach-plea-cutscene.ts',
    ];
    /** On a map, but nobody walks: keepers at their posts, a cast over painted art. */
    const NOBODY_WALKS = [
        'features/town/scenes/hub-world/yard-opening-cutscene.ts',
        'features/town/scenes/hub-world/pond-cutscene.ts',
        'features/town/scenes/hub-world/guild-induction-cutscene.ts',
        'features/town/scenes/hub-world/act2-shore-cutscenes.ts',
    ];

    const sources = (dir: string, out: string[] = []): string[] => {
        for (const name of readdirSync(dir)) {
            const path = join(dir, name);
            if (statSync(path).isDirectory()) sources(path, out);
            else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) out.push(path);
        }
        return out;
    };
    const staging = sources(root)
        .filter(path => /stage\.spawn\(/i.test(readFileSync(path, 'utf8')))
        .map(path => relative(root, path).split('\\').join('/'))
        .sort();

    it('names every file that spawns a stage actor', () => {
        expect(staging).toEqual([...PLAYED, ...NO_GROUND, ...NOBODY_WALKS].sort());
    });

    for (const file of NOBODY_WALKS) {
        it(`${file}: nobody walks, and every spawn is a post or in the air`, () => {
            const source = readFileSync(join(root, file), 'utf8');
            expect(source).not.toMatch(/\.walk(To|Path)\(/);
            const spawns = [...source.matchAll(/stage\.spawn\(/g)].map(match => match.index);
            expect(spawns.length).toBeGreaterThan(0);
            for (const at of spawns) {
                // The call's own text, up to its closing paren.
                let depth = 0;
                let end = at + 'stage.spawn'.length;
                do {
                    if (source[end] === '(') depth++;
                    else if (source[end] === ')') depth--;
                    end++;
                } while (depth > 0 && end < source.length);
                expect(source.slice(at, end)).toMatch(/footing: '(post|air)'/);
            }
        });
    }
});
