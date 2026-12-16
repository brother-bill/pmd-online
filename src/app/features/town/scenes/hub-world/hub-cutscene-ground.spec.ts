import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../../../testing/app-sources';
import { describe, expect, it } from 'vitest';
import { firstBlock, fmt, near, onGround } from '../../../../../testing/stage-walk-audit';
import { playOnSquare, SQUARE_CASES, squareGate, squareGrid, squareSceneFaults, squareStationAt } from '../../../../../testing/square-stage-cases';
import type { SquareCase } from '../../../../../testing/square-stage-cases';
import type { CutsceneStage, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { stageGround } from '../../../../shared/lib/cutscene-stage/stage-ground';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type { StoryScript } from '../../../story/lib/story-script';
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
import { playFestivalPush } from './festival-push-cutscene';
import type { FestivalPushContext } from './festival-push-cutscene';
import { playVignetteBell } from './vignette-bell-cutscene';
import type { VignetteBellContext } from './vignette-bell-cutscene';
import { gateTriggerHolds } from './square-layout';
import { gateStepInZone } from './gate-step-in';

/**
 * Every square scene's cast keeps to the square's ground (owner report
 * 2026-11-06: "Charizard and Alakazam's team ignore the town's hitboxes; they
 * walk through buildings, walls and props").
 *
 * Each scene is PLAYED here, for real, on a real `CutsceneStage` over the
 * square's real collision — the live v5 contract and the shipped square it
 * falls back to, both in `src/testing/square-stage-cases.ts`, which a scene's
 * own spec uses the same way — with its waypoints, keepers and stone where
 * the layout puts them, and the player standing at each place an entry can
 * put them. Every spawn and every leg of every walk is recorded off the
 * actors and judged by `station-reach.ts`'s flood, by the rules in
 * `stage-walk-audit.ts` (the plots' scenes are held to the same ones in
 * `plot-cutscene-ground.spec.ts`).
 *
 * Under the old straight-line `walkTo`, the first case alone fails: Team
 * Alakazam's walk from the gate to the player crosses the gate's own walls.
 */

const CASES = SQUARE_CASES;

/**
 * Every scene the square plays with a stage, by name, and whether it stages
 * anyone. `still`: it stages a cast that never walks (A3-0a stands each
 * brother on the other's post, which is a skip, not a walk; the Kecleon
 * dinner sits the pair at the table in front of the stall and reacts over
 * the brothers' own station NPCs), so only where they stand is judged.
 */
const SCENES: Record<string, { stages: boolean; still?: true; play: (ctx: Record<string, unknown>) => Promise<unknown> }> = {
    'A2-5e the Kecleon brothers\' dinner': { stages: true, still: true, play: ctx => playKecleonDinner(ctx as unknown as Act2SquareContext) },
    'A3-0a the square skips (each brother at the other\'s counter)': {
        stages: true,
        still: true,
        play: ctx => playSquareSkips(ctx as unknown as Act3SquareContext, { dinner: true }),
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
    // Jirachi stirs on the stone where the sleeper lay, and never walks.
    'Jirachi day 4 due: the festival push': {
        stages: true,
        still: true,
        play: ctx => playFestivalPush(ctx as unknown as FestivalPushContext),
    },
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
        const grid = squareGrid(square);

        it('stands every arrival point on the ground the flood reaches', () => {
            // The player is the stage's `home`, so each one must be walkable ground.
            for (const arrival of square.arrivals) expect(onGround(grid, arrival), fmt(arrival)).toBe(true);
        });

        for (const [title, { stages, still, play }] of Object.entries(SCENES)) {
            it(`${title}: every walker stands and walks on clear ground, from every arrival`, async () => {
                const problems: string[] = [];
                let walked = 0;
                for (const arrival of square.arrivals) {
                    const { cast, faults } = await playOnSquare(square, arrival, play);
                    if (stages) expect(cast.length, `${title} staged nobody`).toBeGreaterThan(0);
                    else expect(cast.map(actor => actor.species), `${title} reacts over the map's own NPCs`).toEqual([]);
                    walked += cast.reduce((n, actor) => n + actor.walks.length, 0);
                    problems.push(...faults.map(line => `player at ${fmt(arrival)}: ${line}`));
                }
                expect(problems).toEqual([]);
                if (stages && !still) expect(walked, `${title} walked nobody`).toBeGreaterThan(0);
                if (still) expect(walked, `${title} walks nobody`).toBe(0);
            });
        }
    });
}

/**
 * "The gate" in a story is where Set Out opens (owner R8, point 163: "Team
 * Alakazam and other members walking to the gate ... walk up to the top
 * right of the hub world plaza map rather than to the right where the path
 * to the dungeon gate is"). On a square with a gate strip that is the strip
 * (`gateTrigger`, the walker's feet box touching it); on one without, the
 * gate station's step-in zone (`gate-step-in.ts`, the sprite's point).
 */
function opensGate(square: SquareCase, at: StagePoint): boolean {
    const trigger = square.layout.gateTrigger;
    if (trigger) return gateTriggerHolds(trigger, { left: at.x - 8, right: at.x + 8, top: at.y, bottom: at.y + 16 });
    const { enter } = gateStepInZone(squareStationAt(square, 'gate')!);
    return at.x >= enter.x && at.x <= enter.x + enter.w && at.y >= enter.y && at.y <= enter.y + enter.h;
}

for (const square of CASES) {
    describe(`the gate a story walks to is where Set Out opens: ${square.name}`, () => {
        it('stands the gate waypoint on the ground the flood reaches, inside the gate\'s opening', () => {
            const gate = squareGate(square);
            expect(onGround(squareGrid(square), gate), fmt(gate)).toBe(true);
            expect(opensGate(square, gate), fmt(gate)).toBe(true);
        });

        // A1-2's flash puts the team at the gate, and the walk after it ends on
        // the gate road: a little way into the square, level with the gate,
        // where each was asked to stand. Before, it walked 120 px south of the
        // gate, off the road into the open south-east corner.
        it('A1-2: Team Alakazam walk in from the gate and stop on the gate road, from every arrival', async () => {
            const gate = squareGate(square);
            for (const arrival of square.arrivals) {
                const { cast } = await playOnSquare(square, arrival, ctx => playTeamAlakazamIntro(ctx as unknown as TeamAlakazamContext));
                expect(cast.map(actor => actor.species).sort()).toEqual(['Alakazam', 'Charizard', 'Tyranitar']);
                for (const actor of cast) {
                    const walk = actor.walks.at(-1)!;
                    const end = walk.legs.at(-1) ?? walk.from;
                    const where = `player at ${fmt(arrival)}: ${actor.species} stopped at ${fmt(end)}`;
                    expect(near(end, walk.asked), `${where}, asked ${fmt(walk.asked)}`).toBe(true);
                    expect(onGround(squareGrid(square), end), where).toBe(true);
                    expect(Math.abs(end.y - gate.y), where).toBeLessThanOrEqual(16);
                    expect(gate.x - end.x, where).toBeGreaterThan(0);
                    expect(gate.x - end.x, where).toBeLessThanOrEqual(120);
                }
            }
        });

        const walkIns: Record<string, (ctx: Record<string, unknown>) => Promise<unknown>> = {
            'A2-0b': ctx => playTeamAlakazamAgain(ctx as unknown as Act2SquareContext),
            'A3-0b': ctx => playRefrain(ctx as unknown as Act2SquareContext),
        };
        for (const [point, play] of Object.entries(walkIns)) {
            it(`${point}: Alakazam comes in from the gate and leaves into it, from every arrival`, async () => {
                for (const arrival of square.arrivals) {
                    const { cast } = await playOnSquare(square, arrival, play);
                    const leader = cast.find(actor => actor.species === 'Alakazam')!;
                    const out = leader.walks.at(-1)!;
                    const end = out.legs.at(-1) ?? out.from;
                    expect(opensGate(square, leader.spawn), `player at ${fmt(arrival)}: spawned at ${fmt(leader.spawn)}`).toBe(true);
                    expect(opensGate(square, end), `player at ${fmt(arrival)}: left to ${fmt(end)}`).toBe(true);
                }
            });
        }
    });
}

describe('squareSceneFaults: the one call a scene\'s own spec makes', () => {
    for (const square of CASES) {
        it(`holds A2-0b to ${square.name}, as a registered scene's spec would`, async () => {
            expect(await squareSceneFaults(square, ctx => playTeamAlakazamAgain(ctx as unknown as Act2SquareContext))).toEqual([]);
        });
    }

    it('reports a keeper stepped on from off the map, with where the player stood', async () => {
        const square = CASES[0];
        // A post past the map's west edge: the step back onto the ground is
        // longer than a walk-up prompt reaches, so `faults` names it.
        const off = { x: -(BALANCE.walkUpPromptRadiusPx * 3), y: square.layout.descriptor.spawnDefault.y };
        const problems = await squareSceneFaults(square, async ctx => {
            const keeper = await (ctx['stage'] as CutsceneStage).spawn('Pikachu', off, { footing: 'post' });
            await keeper!.walkTo(ctx['playerSprite'] as StagePoint);
        });
        expect(problems).toHaveLength(square.arrivals.length);
        for (const line of problems) expect(line).toMatch(/^player at \(\d+,\d+\): Pikachu steps \d+px off its post/);
    });
});

describe('the bug this guards: Team Alakazam on the old straight line', () => {
    it('crosses a collider walking from the gate to the player on square v5, and does not on its ground', () => {
        const square = CASES[0];
        const grid = squareGrid(square);
        // The paving north of the gate's buildings, where A2-0b's leader came
        // in from until the gate waypoint moved onto the gate's own strip
        // (owner R8, point 163): 48 px west and 96 px north of the gate.
        const post = square.layout.stations.find(station => station.key === 'gate')!;
        const gate = { x: post.x - 48, y: post.y - 96 };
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
 *
 * Or it registers itself: a file that carries
 * `// stage-audit: features/town/scenes/hub-world/<name>.spec.ts` names the
 * spec (from `src/app`) that holds its cast to the ground, usually through
 * `squareSceneFaults` (`src/testing/square-stage-cases.ts`). That spec must
 * exist and must import the file. The lists below are today's files; a new
 * scene with its own spec takes the marker rather than a row.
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
        'features/town/scenes/hub-world/festival-push-cutscene.ts',
        // The pair at the Kecleon dinner's table (A2-5e), seated: `SCENES` above plays it.
        'features/town/scenes/hub-world/act2-kecleon-dinner.ts',
        // A1-6's evening hill (`playVignetteBell`), the set A4-6b and the Return's hill sit on too.
        'features/town/scenes/hub-world/hill-set.ts',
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
    ];

    const sources = (dir: string): readonly string[] => appSourceFiles(dir, { extensions: ['.ts'] });
    const staging = sources(root)
        .filter(path => /stage\.spawn\(/i.test(appSourceText(path)))
        .map(path => relative(root, path).split('\\').join('/'))
        .sort();

    const LISTED = [...PLAYED, ...NO_GROUND, ...NOBODY_WALKS];
    /** Each staging file's own `// stage-audit: <spec>` markers (paths from `src/app`). */
    const markers = new Map(staging.map(file => [file, stageAuditMarkers(appSourceText(join(root, file)))]));
    const registered = staging.filter(file => (markers.get(file) ?? []).length > 0);

    it('names every file that spawns a stage actor: in a list, or registered by its own spec', () => {
        const unaccounted = staging.filter(file => !LISTED.includes(file) && !registered.includes(file));
        expect(unaccounted, 'stage.spawn in a file no audit plays: add a `// stage-audit: <spec>` marker').toEqual([]);
        // A row for a file that no longer stages anyone is stale.
        expect(LISTED.filter(file => !staging.includes(file))).toEqual([]);
    });

    for (const file of registered) {
        for (const spec of markers.get(file) ?? []) {
            it(`${file}: its stage-audit spec ${spec} exists and imports it`, () => {
                expect(spec, 'a stage-audit marker names a .spec.ts').toMatch(/\.spec\.ts$/);
                const specPath = join(root, spec);
                expect(existsSync(specPath), `${spec} does not exist`).toBe(true);
                expect(specImports(readFileSync(specPath, 'utf8'), specPath, join(root, file)), `${spec} does not import ${file}`).toBe(true);
            });
        }
    }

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

/** The spec paths a source names in `// stage-audit: <path>` lines. */
function stageAuditMarkers(source: string): string[] {
    return [...source.matchAll(/^\s*\/\/\s*stage-audit:\s*(\S+)\s*$/gm)].map(match => match[1]);
}

/**
 * Does this spec import the module at `target` as a VALUE (a static
 * `import … from`, not `import type`, or a dynamic `import()`)? A type-only
 * import plays nothing. Relative specifiers only: a scene's spec sits in or
 * near its folder.
 */
function specImports(source: string, specPath: string, target: string): boolean {
    const want = target.replace(/\.ts$/, '');
    const statics = [...source.matchAll(/^import\s+(?!type\s)[^;]*?\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]/gm)];
    const dynamics = [...source.matchAll(/\bimport\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)];
    return [...statics, ...dynamics].some(match => resolve(dirname(specPath), match[1]).replace(/\.ts$/, '') === want);
}
