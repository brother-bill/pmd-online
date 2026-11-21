import { describe, expect, it, vi } from 'vitest';
import { stageDirection, type CutsceneStage, type StageActor, type StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { tutorialCast } from '../../../story/config/tutorial.config';
import { TUTORIAL_LINES } from '../../../story/config/tutorial-lines';
import { onGround } from '../../../../../testing/stage-walk-audit';
import { playOnSquare, SQUARE_CASES, squareGrid, squareSceneFaults, type SquareCase } from '../../../../../testing/square-stage-cases';
import {
    TUTORIAL_PARTY_PLEA_DEX_NOS,
    TUTORIAL_PARTY_PLEA_MARKS,
    playTutorialPartyPlea,
    tutorialPartyPleaAnimations,
    type TutorialPartyPleaContext,
} from './tutorial-party-plea-cutscene';

/**
 * The plea with a party in town (audit row 21), staged by
 * `playTutorialPartyPlea`: the tutorial's parent walks in from the gate road
 * to the walker, the two turn to each other, a "…" over the parent, its one
 * line, and it walks back out and is struck. Under reduced motion it is set
 * down beside the walker and nobody walks. Played on a real stage over the
 * square's ground (`square-stage-cases.ts`), which is also this file's
 * `// stage-audit` registration in `tutorial-party-plea-cutscene.ts`.
 */

const PARENT = tutorialCast().parent;

/** One run on `square` with the walker at `player` (its default spawn unless given); every call, in order. */
async function run(opts: { still?: boolean; square?: SquareCase; player?: StagePoint; failSay?: boolean; noSprite?: boolean } = {}) {
    const square = opts.square ?? SQUARE_CASES[0];
    const player = opts.player ?? square.layout.descriptor.spawnDefault;
    const events: string[] = [];
    const lines: StoryLine[] = [];
    const actors: StageActor[] = [];
    const placed: StagePoint[] = [];
    const removed: string[] = [];
    let saidFacing: string | undefined;
    let error: unknown;
    const staged = await playOnSquare(square, player, async ctx => {
        const stage = ctx['stage'] as CutsceneStage;
        const spawn = stage.spawn.bind(stage);
        stage.spawn = async (...args) => {
            if (opts.noSprite) return null;
            const actor = await spawn(...args);
            if (actor) {
                actors.push(actor);
                events.push(`spawn ${args[0]}`);
                const walkTo = actor.walkTo.bind(actor);
                actor.walkTo = async target => {
                    events.push('walk');
                    return walkTo(target);
                };
            }
            return actor;
        };
        const place = stage.place.bind(stage);
        stage.place = (actor, at) => {
            place(actor, at);
            placed.push(actor.position);
            events.push('place');
        };
        const remove = stage.remove.bind(stage);
        stage.remove = actor => {
            removed.push(actor.cast.species);
            events.push(`remove ${actor.cast.species}`);
            remove(actor);
        };
        const director = {
            emote: vi.fn(async (target: object, glyph: string) => {
                events.push(`emote ${actors.find(actor => actor.sprite === target)?.cast.species ?? 'someone'} ${glyph}`);
            }),
        };
        const say = async (said: (string | StoryLine)[]): Promise<StoryTextResult> => {
            for (const line of said) {
                lines.push(line as StoryLine);
                events.push(`say ${(line as StoryLine).text}`);
            }
            saidFacing = actors[0]?.direction;
            if (opts.failSay) throw new Error('box torn down');
            return {};
        };
        try {
            await playTutorialPartyPlea({
                ...(ctx as unknown as TutorialPartyPleaContext),
                director,
                say,
                facePlayer: direction => void events.push(`face ${direction}`),
                reducedMotion: () => opts.still ?? false,
            });
        } catch (thrown) {
            error = thrown;
        }
    });
    return { ...staged, events, lines, actors, placed, removed, saidFacing, error, player, square };
}

const LINE = TUTORIAL_LINES.partyDeferral.parent;

describe('the plea with a party in town — the parent walks in, says it is solo, and walks out', () => {
    for (const square of SQUARE_CASES) {
        it(`holds the parent to ${square.name}'s ground, from every arrival`, async () => {
            const walking = { reducedMotion: () => false };
            const play = (ctx: Record<string, unknown>) =>
                playTutorialPartyPlea({ ...(ctx as unknown as TutorialPartyPleaContext), facePlayer: () => undefined });
            expect(await squareSceneFaults(square, play, walking)).toEqual([]);
            // A run that staged nobody would pass for clean ground: the parent is cast, and walks in and out.
            const { cast } = await playOnSquare(square, square.layout.descriptor.spawnDefault, play, walking);
            expect(cast.map(member => member.species)).toEqual([PARENT.species]);
            expect(cast[0].walks).toHaveLength(2);
        });

        it(`under reduced motion, sets the parent down on ${square.name}'s ground beside the walker, from every arrival`, async () => {
            for (const player of square.arrivals) {
                const { placed, cast } = await run({ square, player, still: true });
                expect(cast[0].walks).toEqual([]);
                expect(placed).toHaveLength(1);
                expect(onGround(squareGrid(square), placed[0]), `placed at (${placed[0].x},${placed[0].y})`).toBe(true);
            }
        });
    }

    it('comes in from the gate, stops short of the walker, and the two turn to each other for its line', async () => {
        const { events, cast, actors, saidFacing, player, square } = await run();
        const gate = square.layout.stageGate!;
        const { enter, standOffPx } = TUTORIAL_PARTY_PLEA_MARKS;
        // Spawned on the nearest ground to the gate mark.
        expect(Math.hypot(cast[0].spawn.x - (gate.x + enter.dx), cast[0].spawn.y - (gate.y + enter.dy))).toBeLessThan(24);
        const walkIn = cast[0].walks[0];
        const stop = walkIn.legs.at(-1)!;
        // Ends beside the walker, no nearer than its stand-off (give or take the ground's nearest spot).
        expect(Math.hypot(stop.x - player.x, stop.y - player.y)).toBeLessThan(standOffPx + 16);
        expect(Math.hypot(stop.x - player.x, stop.y - player.y)).toBeGreaterThan(standOffPx - 16);
        expect(saidFacing).toBe(stageDirection(player.x - stop.x, player.y - stop.y));
        expect(events).toContain(`face ${stageDirection(stop.x - player.x, stop.y - player.y)}`);
        expect(actors).toHaveLength(1);
    });

    it('plays in order: walk in, turn, "…", the line, walk out, struck', async () => {
        const { events, error } = await run();
        expect(error).toBeUndefined();
        expect(events.map(event => event.replace(/^face .*/, 'face'))).toEqual([
            `spawn ${PARENT.species}`,
            'walk',
            'face',
            `emote ${PARENT.species} …`,
            `say ${LINE}`,
            'walk',
            `remove ${PARENT.species}`,
        ]);
    });

    it('walks back out the way it came', async () => {
        const { cast } = await run();
        const [walkIn, walkOut] = cast[0].walks;
        const end = walkOut.legs.at(-1)!;
        expect(Math.hypot(end.x - walkIn.from.x, end.y - walkIn.from.y)).toBeLessThan(1);
    });

    it('says the line as the parent', async () => {
        const { lines } = await run();
        expect(lines).toHaveLength(1);
        expect(lines[0].text).toBe(LINE);
        expect(lines[0].speaker).toEqual(expect.objectContaining({ dexNo: PARENT.dexNo, name: PARENT.species }));
        expect(TUTORIAL_PARTY_PLEA_DEX_NOS).toEqual([PARENT.dexNo]);
    });

    it('under reduced motion nobody walks: set down, turned, "…", the line, struck', async () => {
        const { events } = await run({ still: true });
        expect(events.map(event => event.replace(/^face .*/, 'face'))).toEqual([
            `spawn ${PARENT.species}`,
            'place',
            'face',
            `emote ${PARENT.species} …`,
            `say ${LINE}`,
            `remove ${PARENT.species}`,
        ]);
    });

    it('with no sprite, the line plays alone', async () => {
        const { events } = await run({ noSprite: true });
        expect(events).toEqual([`say ${LINE}`]);
    });

    it('strikes the parent however the scene ends', async () => {
        const torn = await run({ failSay: true });
        expect(torn.error).toBeInstanceOf(Error);
        expect(torn.removed).toEqual([PARENT.species]);
        // Struck where it stood: no walk out after a torn-down box.
        expect(torn.events.filter(event => event === 'walk')).toHaveLength(1);
    });

    it('declares the parent it stages, walking', () => {
        expect(tutorialPartyPleaAnimations()).toEqual([{ species: PARENT.species, animations: CUTSCENE_WALK_ANIMATIONS }]);
    });
});
