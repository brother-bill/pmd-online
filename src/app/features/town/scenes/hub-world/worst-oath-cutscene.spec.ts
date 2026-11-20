import { describe, expect, it, vi } from 'vitest';
import { stageDirection, type CutsceneStage, type StageActor } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { playOnSquare, SQUARE_CASES, squareSceneFaults, type SquareCase } from '../../../../../testing/square-stage-cases';
import {
    ACT3_NORTH_CAST,
    GUILD_DESK_STATION,
    playWorstOath,
    WORST_OATH_ANIMATIONS,
    WORST_OATH_DEX_NOS,
    WORST_OATH_GLYPHS,
    WORST_OATH_STAGING,
} from './act3-north-cutscenes';
import { CHIME_POST_STATION } from './act2-square-cutscenes';
import type { Act3SquareContext } from './act3-square-cutscenes';

/**
 * A3-4c "The worst oath" at the guild desk: Team Rascal spawned in a row in
 * front of the counter facing Ampharos (Magnemite only when the save
 * reported them), the post's Zangoose station NPC hidden for the scene and
 * shown again after, one glyph a block, and the cast struck at the end.
 * Played on a real stage over the square's ground (`square-stage-cases.ts`),
 * which is also this file's `// stage-audit` registration in
 * `act3-north-cutscenes.ts`.
 */

const LINE = 'story.act3.oath';
type Report = 'report' | 'let' | null;

interface Said {
    key: string;
    facing: Record<string, string>;
}

/** One run on `square` with the player at its default spawn: what was said, the glyphs, the station NPC toggles and who was struck. */
async function run(rascalReport: Report, square: SquareCase = SQUARE_CASES[0], overrides: Record<string, unknown> = {}) {
    const said: Said[] = [];
    const emotes: { over: string | undefined; glyph: string }[] = [];
    const actors: StageActor[] = [];
    const removed: string[] = [];
    const stationNpc: [string, boolean][] = [];
    const restoreCamera = vi.fn();
    let error: unknown = null;
    const desk = square.anchors.get(GUILD_DESK_STATION) ?? square.layout.stations.find(row => row.key === GUILD_DESK_STATION)!;
    const result = await playOnSquare(square, square.layout.descriptor.spawnDefault, async ctx => {
        const stage = ctx['stage'] as CutsceneStage;
        const spawn = stage.spawn.bind(stage);
        stage.spawn = async (...args) => {
            const actor = await spawn(...args);
            if (actor) actors.push(actor);
            return actor;
        };
        const remove = stage.remove.bind(stage);
        stage.remove = actor => {
            removed.push(actor.cast.species);
            remove(actor);
        };
        const director = {
            panTo: vi.fn(async () => undefined),
            wait: vi.fn(async () => undefined),
            emote: vi.fn(async (target: { x: number; y: number }, glyph: string) => {
                const actor = actors.find(candidate => candidate.sprite === target);
                const atDesk = target.x === desk.x && target.y === desk.y;
                emotes.push({ over: actor?.cast.species ?? (atDesk ? 'Ampharos' : undefined), glyph });
            }),
        };
        const say = async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
            for (const line of lines) {
                const key = typeof line === 'string' ? line : line.text;
                said.push({ key, facing: Object.fromEntries(actors.map(actor => [actor.cast.species, actor.direction])) });
            }
            return {};
        };
        await playWorstOath(
            {
                ...ctx,
                director,
                say,
                restoreCamera,
                setStationNpcVisible: (key: string, visible: boolean) => void stationNpc.push([key, visible]),
                ...overrides,
            } as unknown as Act3SquareContext,
            { nibName: 'Nib', rascalReport },
        ).catch((thrown: unknown) => void (error = thrown));
    });
    return { ...result, said, emotes, actors, removed, stationNpc, restoreCamera, desk, error };
}

const RASCALS = ['Sableye', 'Shuppet', 'Zangoose'];

describe('playWorstOath — A3-4c at the guild desk', () => {
    for (const square of SQUARE_CASES) {
        it(`holds Team Rascal to ${square.name}'s ground, from every arrival`, async () => {
            const play = (ctx: Record<string, unknown>) => playWorstOath(ctx as unknown as Act3SquareContext, { nibName: 'Nib', rascalReport: 'report' });
            expect(await squareSceneFaults(square, play)).toEqual([]);
            const { cast } = await playOnSquare(square, square.layout.descriptor.spawnDefault, play);
            expect(cast.map(member => member.species).sort()).toEqual(['Magnemite', ...RASCALS].sort());
        });
    }

    it('spawns the four in a row in front of the desk, Nib in the air, every one facing Ampharos', async () => {
        const { cast, said, desk, actors } = await run('report');
        const marks = {
            Zangoose: WORST_OATH_STAGING.zangoose,
            Sableye: WORST_OATH_STAGING.sableye,
            Shuppet: WORST_OATH_STAGING.nib,
            Magnemite: WORST_OATH_STAGING.magnemite,
        } as const;
        for (const [species, mark] of Object.entries(marks)) {
            const member = cast.find(staged => staged.species === species)!;
            expect(member, species).toBeDefined();
            expect(Math.hypot(member.spawn.x - (desk.x + mark.dx), member.spawn.y - (desk.y + mark.dy)), species).toBeLessThan(16);
            // In front of the counter: below the desk's NPC on screen.
            expect(member.spawn.y, species).toBeGreaterThan(desk.y);
            expect(member.footing, species).toBe(species === 'Shuppet' ? 'air' : 'ground');
        }
        // Left to right along the row.
        const xs = ['Zangoose', 'Sableye', 'Shuppet', 'Magnemite'].map(species => cast.find(staged => staged.species === species)!.spawn.x);
        expect([...xs].sort((a, b) => a - b)).toEqual(xs);
        // Facing the desk's NPC: the ends of the row turned in toward it.
        const opening = said.find(line => line.key === `${LINE}.open.1`)!.facing;
        for (const actor of actors) {
            const toward = stageDirection(desk.x - actor.position.x, desk.y - actor.position.y);
            expect(toward, actor.cast.species).toMatch(/^up/);
            expect(opening[actor.cast.species], actor.cast.species).toBe(toward);
        }
        expect(opening['Zangoose']).toBe('up-right');
        expect(opening['Magnemite']).toBe('up-left');
    });

    it('brings Magnemite only when the save reported Team Rascal', async () => {
        for (const report of ['let', null] as const) {
            const { cast, said } = await run(report);
            expect(cast.map(member => member.species).sort(), String(report)).toEqual(RASCALS);
            expect(said.map(line => line.key)).not.toContain(`${LINE}.report.1`);
        }
    });

    it('hides the post’s Zangoose station NPC for the scene and shows it again after', async () => {
        const { stationNpc } = await run('let');
        expect(stationNpc).toEqual([
            [CHIME_POST_STATION, false],
            [CHIME_POST_STATION, true],
        ]);
    });

    it('shows one glyph a block, the "!" over Ampharos opening the oath', async () => {
        const report = await run('report');
        expect(report.emotes).toEqual([
            { over: 'Sableye', glyph: WORST_OATH_GLYPHS.open.glyph },
            { over: 'Ampharos', glyph: '!' },
            { over: 'Magnemite', glyph: WORST_OATH_GLYPHS.report.glyph },
        ]);
        const let_ = await run('let');
        expect(let_.emotes).toEqual([
            { over: 'Sableye', glyph: WORST_OATH_GLYPHS.open.glyph },
            { over: 'Ampharos', glyph: '!' },
        ]);
        expect(let_.said.map(line => line.key)).toEqual([`${LINE}.open.1`, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `${LINE}.${n}`)]);
    });

    it('strikes the cast, shows the post again and gives the camera back, even when a line throws', async () => {
        const done = await run('report');
        expect(done.error).toBeNull();
        expect(done.removed.sort()).toEqual(['Magnemite', ...RASCALS].sort());
        expect(done.restoreCamera).toHaveBeenCalledTimes(1);

        const failing = await run('report', SQUARE_CASES[0], {
            say: async () => {
                throw new Error('dialog closed');
            },
        });
        expect(failing.error).toBeInstanceOf(Error);
        expect(failing.removed.sort()).toEqual(['Magnemite', ...RASCALS].sort());
        expect(failing.stationNpc.at(-1)).toEqual([CHIME_POST_STATION, true]);
        expect(failing.restoreCamera).toHaveBeenCalledTimes(1);
    });

    it('plays the lines over the square when the map has no desk', async () => {
        const { cast, said, stationNpc } = await run('report', SQUARE_CASES[0], { npcAt: () => null });
        expect(cast).toEqual([]);
        expect(said.map(line => line.key)).toContain(`${LINE}.report.1`);
        expect(stationNpc.at(-1)).toEqual([CHIME_POST_STATION, true]);
    });

    it('declares Team Rascal standing (nobody walks) and the portraits it speaks with', () => {
        expect(WORST_OATH_ANIMATIONS).toEqual(
            ['Sableye', 'Zangoose', 'Shuppet', 'Magnemite'].map(species => ({ species, animations: ['Idle'] })),
        );
        expect([...WORST_OATH_DEX_NOS].sort((a, b) => a - b)).toEqual(
            [ACT3_NORTH_CAST.ampharos, ACT3_NORTH_CAST.sableye, ACT3_NORTH_CAST.zangoose, ACT3_NORTH_CAST.nib, ACT3_NORTH_CAST.magnemite]
                .map(member => member.dexNo)
                .sort((a, b) => a - b),
        );
    });
});
