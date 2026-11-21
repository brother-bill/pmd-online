import { describe, expect, it, vi } from 'vitest';
import { stageDirection, type CutsceneStage, type StageActor, type StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { playOnSquare, SQUARE_CASES, squareSceneFaults, type SquareCase } from '../../../../../testing/square-stage-cases';
import {
    ACT2_SQUARE_LINES,
    RASCAL_CHASE_CHOICE,
    SQUARE_REASK_MARKS,
    playRascalChaseOffer,
    squareReaskAnimations,
    type Act2SquareContext,
} from './act2-square-cutscenes';
import { ACT3_SQUARE_LINES, CHIME_CLIMB_CHOICE, playChimeClimbOffer } from './act3-square-cutscenes';

/**
 * The square's two choice re-asks, `act2.rascal-chase` (the chase offer)
 * and `act3.chime` (the climb offer), staged by `playSquareReask`: the
 * Partner spawned beside the walker and turned to the hero; on "go" both
 * face the way out (the gate, the north road) with a '!', the Partner a step
 * along it unless motion is reduced; on "later" a '…'; in a party the
 * company line, asked nothing. Played on a real stage over the square's
 * ground (`square-stage-cases.ts`), which is also this file's
 * `// stage-audit` registration in both scene files.
 */

type Offer = 'chase' | 'climb';

const OFFERS: Record<
    Offer,
    {
        play: (ctx: Act2SquareContext, opts?: { company?: boolean }) => Promise<string>;
        choiceId: string;
        lines: { go: readonly { key: string }[]; later: readonly { key: string }[]; company: readonly { key: string }[] };
        /** Where a "go" leaves by, on this square. */
        out: (square: SquareCase) => StagePoint;
    }
> = {
    chase: {
        play: playRascalChaseOffer,
        choiceId: RASCAL_CHASE_CHOICE.id,
        lines: ACT2_SQUARE_LINES.offer,
        out: square => {
            const gate = square.layout.stageGate ?? { x: 300, y: 150 };
            return { x: gate.x, y: gate.y };
        },
    },
    climb: {
        play: playChimeClimbOffer,
        choiceId: CHIME_CLIMB_CHOICE.id,
        lines: ACT3_SQUARE_LINES.climb,
        out: square => {
            const north = square.layout.roads.find(road => road.name === 'north')!.returnSpawn;
            return { x: north.x, y: north.y };
        },
    },
};

interface Said {
    key: string;
    choice: boolean;
    /** The Partner's facing as the line showed (absent: no Partner on stage). */
    partner?: string;
}

/** The answering `say`: every choice box gets `answer` (`{}` is a box closed with none). */
function answering(answer: string | null) {
    return async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
        const choice = lines.find((line): line is StoryLine => typeof line !== 'string' && !!line.choice);
        return choice && answer ? { [choice.choice!.id]: answer } : {};
    };
}

/** One run on `square`, with the player at its default spawn. */
async function run(
    offer: Offer,
    opts: { answer?: string | null; company?: boolean; still?: boolean; square?: SquareCase; failSay?: boolean } = {},
) {
    const square = opts.square ?? SQUARE_CASES[0];
    const said: Said[] = [];
    const emotes: { species: string | undefined; glyph: string }[] = [];
    const actors: StageActor[] = [];
    const removed: string[] = [];
    const ensured: unknown[] = [];
    const facePlayer = vi.fn();
    const answer = opts.answer === undefined ? 'go' : opts.answer;
    let result: string | undefined;
    let error: unknown;
    const staged = await playOnSquare(square, square.layout.descriptor.spawnDefault, async ctx => {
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
        const ensureLoaded = stage.ensureLoaded.bind(stage);
        stage.ensureLoaded = async decl => {
            ensured.push(decl);
            return ensureLoaded(decl);
        };
        const director = {
            wait: vi.fn(async () => undefined),
            emote: vi.fn(async (target: object, glyph: string) => {
                emotes.push({ species: actors.find(actor => actor.sprite === target)?.cast.species, glyph });
            }),
        };
        const reply = answering(answer);
        const say = async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
            for (const line of lines) {
                const key = typeof line === 'string' ? line : (line.choice?.id ?? line.text);
                said.push({ key, choice: typeof line !== 'string' && !!line.choice, partner: actors[0]?.direction });
            }
            if (opts.failSay) throw new Error('box torn down');
            return reply(lines);
        };
        try {
            result = await OFFERS[offer].play(
                { ...ctx, director, say, facePlayer, reducedMotion: () => opts.still ?? false } as unknown as Act2SquareContext,
                { company: opts.company },
            );
        } catch (thrown) {
            error = thrown;
        }
    });
    return { ...staged, result, error, said, emotes, actors, removed, ensured, facePlayer, square };
}

const keys = (said: Said[]) => said.map(line => line.key);

describe('the square re-asks — act2.rascal-chase and act3.chime, staged with the Partner', () => {
    for (const square of SQUARE_CASES) {
        for (const offer of ['chase', 'climb'] as const) {
            it(`${offer}: holds the Partner to ${square.name}'s ground, from every arrival`, async () => {
                const play = OFFERS[offer].play;
                // A "go" with motion on: the spawn and the step toward the way out.
                const walking = { reducedMotion: () => false, say: answering('go') };
                expect(await squareSceneFaults(square, ctx => play(ctx as unknown as Act2SquareContext), walking)).toEqual([]);
                expect(await squareSceneFaults(square, ctx => play(ctx as unknown as Act2SquareContext, { company: true }), walking)).toEqual([]);
                const { cast } = await playOnSquare(square, square.layout.descriptor.spawnDefault, ctx => play(ctx as unknown as Act2SquareContext), walking);
                expect(cast.map(member => member.species)).toEqual(['Eevee']);
                expect(cast[0].walks).toHaveLength(1);
            });
        }
    }

    for (const offer of ['chase', 'climb'] as const) {
        describe(offer, () => {
            it('spawns the Partner beside the walker, the two turned to each other for the ask', async () => {
                const { cast, said, facePlayer, square } = await run(offer, { answer: 'later' });
                const walker = square.layout.descriptor.spawnDefault;
                const spot = cast[0].spawn;
                expect(Math.hypot(spot.x - (walker.x + SQUARE_REASK_MARKS.partner.x), spot.y - (walker.y + SQUARE_REASK_MARKS.partner.y))).toBeLessThan(16);
                const ask = said.find(line => line.choice)!;
                expect(ask.key).toBe(OFFERS[offer].choiceId);
                expect(ask.partner).toBe(stageDirection(walker.x - spot.x, walker.y - spot.y));
                expect(facePlayer.mock.calls[0]).toEqual([stageDirection(spot.x - walker.x, spot.y - walker.y)]);
            });

            it('on "go": both face the way out, the Partner a step along it, with a "!" over the Partner', async () => {
                const { result, said, emotes, actors, facePlayer, cast, square } = await run(offer, { answer: 'go' });
                const out = OFFERS[offer].out(square);
                const walker = square.layout.descriptor.spawnDefault;
                expect(result).toBe('go');
                expect(facePlayer.mock.calls.at(-1)).toEqual([stageDirection(out.x - walker.x, out.y - walker.y)]);
                expect(cast[0].walks).toHaveLength(1);
                const step = cast[0].walks[0];
                const end = step.legs.at(-1)!;
                expect(Math.hypot(end.x - step.from.x, end.y - step.from.y)).toBeLessThanOrEqual(SQUARE_REASK_MARKS.goStepPx + 1);
                // Closer to the way out than it started.
                expect(Math.hypot(out.x - end.x, out.y - end.y)).toBeLessThan(Math.hypot(out.x - step.from.x, out.y - step.from.y));
                const partner = actors[0];
                expect(partner.direction).toBe(stageDirection(out.x - end.x, out.y - end.y));
                expect(emotes).toEqual([{ species: 'Eevee', glyph: '!' }]);
                const goLine = said.find(line => line.key === OFFERS[offer].lines.go[0].key)!;
                expect(goLine.partner).toBe(partner.direction);
                expect(keys(said)).toEqual([OFFERS[offer].choiceId, OFFERS[offer].lines.go[0].key]);
            });

            it('under reduced motion, nobody walks: the Partner turns where it stands', async () => {
                const { result, cast, actors, emotes, square } = await run(offer, { answer: 'go', still: true });
                const out = OFFERS[offer].out(square);
                expect(result).toBe('go');
                expect(cast[0].walks).toEqual([]);
                expect(actors[0].direction).toBe(stageDirection(out.x - cast[0].spawn.x, out.y - cast[0].spawn.y));
                expect(emotes).toEqual([{ species: 'Eevee', glyph: '!' }]);
            });

            it('on "later" (or a box closed with no answer): a "…" over the Partner, and nobody moves', async () => {
                for (const answer of ['later', null]) {
                    const { result, said, emotes, cast, facePlayer } = await run(offer, { answer });
                    expect(result).toBe('later');
                    expect(emotes).toEqual([{ species: 'Eevee', glyph: '…' }]);
                    expect(cast[0].walks).toEqual([]);
                    expect(facePlayer).toHaveBeenCalledTimes(1);
                    expect(keys(said)).toEqual([OFFERS[offer].choiceId, OFFERS[offer].lines.later[0].key]);
                }
            });

            it('in a party: the Partner says the company line, turned to the hero, and nothing is asked', async () => {
                const { result, said, emotes, cast, square } = await run(offer, { company: true });
                const walker = square.layout.descriptor.spawnDefault;
                expect(result).toBe('later');
                expect(said.some(line => line.choice)).toBe(false);
                expect(keys(said)).toEqual(OFFERS[offer].lines.company.map(line => line.key));
                expect(said[0].partner).toBe(stageDirection(walker.x - cast[0].spawn.x, walker.y - cast[0].spawn.y));
                expect(emotes).toEqual([]);
                expect(cast[0].walks).toEqual([]);
            });

            it('loads the Partner\'s walk first, and strikes the Partner however the scene ends', async () => {
                for (const opts of [{ answer: 'go' }, { answer: 'later' }, { company: true }]) {
                    const { removed, ensured } = await run(offer, opts);
                    expect(removed).toEqual(['Eevee']);
                    expect(ensured[0]).toEqual([{ species: 'Eevee', animations: CUTSCENE_WALK_ANIMATIONS }]);
                }
                const torn = await run(offer, { failSay: true });
                expect(torn.error).toBeInstanceOf(Error);
                expect(torn.removed).toEqual(['Eevee']);
            });
        });
    }

    it('declares the Partner it stages, walking', async () => {
        const { said } = await run('chase', { answer: 'later' });
        expect(said.length).toBeGreaterThan(0);
        const script = { cast: { partner: { species: 'Eevee' } } } as unknown as Parameters<typeof squareReaskAnimations>[0];
        expect(squareReaskAnimations(script)).toEqual([{ species: 'Eevee', animations: CUTSCENE_WALK_ANIMATIONS }]);
    });
});
