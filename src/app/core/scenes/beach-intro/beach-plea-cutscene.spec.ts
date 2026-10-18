import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StageActor } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { StoryLine, StoryTextResult } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../../shared/lib/story/story-script';
import { BALANCE } from '../../../shared/config/balance.config';
import { tutorialCast } from '../../../shared/config/tutorial.config';
import { TUTORIAL_LINES } from '../../../shared/config/tutorial-lines';
import { BEACH_STAGE } from './beach-stage';
import {
    PLEA_CHOICE_ID,
    beachPleaAnimations,
    beachPleaConversation,
    beachPleaRefusal,
    leaveBeach,
    playBeachPlea,
    stageBeachPair,
    type BeachPair,
    type BeachPleaContext,
} from './beach-plea-cutscene';

/**
 * The lost child's plea, on the beach (doc 15 A1-1's seam), against a stage
 * double: what is said, the choice it ends on (a "no" is asked again), the
 * two ways off the beach, and what survives when the theater does not. The
 * scene's routing (go → the tutorial's first floor, unanswered → the
 * square) is `beach-intro.scene.spec`.
 */
const cast = {
    hero: { species: 'Charmander', dexNo: 4, name: 'Charmander', rosterId: 'h' },
    partner: { species: 'Pikachu', dexNo: 25, name: 'Pikachu', rosterId: 'p' },
};
const script = new StoryScript({ instant: (key: string) => key }, cast);
const parentSpecies = tutorialCast().parent.species;

function actor(species: string, at: { x: number; y: number }) {
    const sprite = { x: at.x, y: at.y };
    return {
        species,
        spawnedAt: { ...at },
        sprite,
        shadow: {},
        get position() {
            return { x: sprite.x, y: sprite.y };
        },
        face: vi.fn(),
        faceToward: vi.fn(),
        walkTo: vi.fn(async (to: { x: number; y: number }, _speed?: number) => {
            sprite.x = to.x;
            sprite.y = to.y;
        }),
    };
}
type Actor = ReturnType<typeof actor>;

/**
 * `choice: null` is a box that closed with no answer. An array answers each
 * time the choice is asked, in order, then "go".
 */
function harness(opts: { choice?: string | null | (string | null)[]; spawn?: BeachPleaContext['stage']['spawn'] } = {}) {
    const answers = Array.isArray(opts.choice) ? [...opts.choice] : [opts.choice === undefined ? 'go' : opts.choice];
    const said: StoryLine[][] = [];
    const events: string[] = [];
    const actors: Actor[] = [];
    const ctx: BeachPleaContext = {
        stage: {
            spawn: opts.spawn ?? (async (species, at) => {
                const made = actor(species, at);
                actors.push(made);
                return made as unknown as StageActor;
            }),
            remove: vi.fn(),
        },
        director: { wait: vi.fn(async () => undefined) },
        script,
        points: BEACH_STAGE,
        speciesName: species => species,
        say: vi.fn(async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
            said.push(lines as StoryLine[]);
            events.push(`say:${(lines as StoryLine[]).map(line => line.text).join('|')}`);
            const choice = (lines as StoryLine[]).find(line => line.choice);
            if (!choice) return {};
            const answer = answers.length > 0 ? answers.shift() : 'go';
            return answer === null || answer === undefined ? {} : { [PLEA_CHOICE_ID]: answer };
        }),
        hold: <T,>(work: () => Promise<T>) => work(),
        playDuskTheme: vi.fn(() => void events.push('music:dusk')),
        fadeUp: vi.fn(async () => void events.push('fadeUp')),
        uncover: vi.fn(() => void events.push('uncover')),
        fadeOut: vi.fn(async () => void events.push('fadeOut')),
        fadeActor: vi.fn(),
    };
    return { ctx, said, events, actors };
}

function standing(): { pair: BeachPair; hero: Actor; partner: Actor } {
    const hero = actor('Charmander', BEACH_STAGE.hero);
    const partner = actor('Pikachu', BEACH_STAGE.partnerStop);
    return { pair: { hero, partner } as unknown as BeachPair, hero, partner };
}

const pleaKeys = [
    TUTORIAL_LINES.plea.parentArrival, TUTORIAL_LINES.plea.parentSearch,
    TUTORIAL_LINES.plea.parentWorry, TUTORIAL_LINES.plea.parentRequest,
    TUTORIAL_LINES.plea.partnerReady, TUTORIAL_LINES.plea.partnerReassure,
];

afterEach(() => {
    vi.useRealTimers();
});

describe('playBeachPlea', () => {
    it('runs Smeargle down from town to the pair, says the same plea the square did, and ends on the choice', async () => {
        const { ctx, said, actors } = harness();
        const { pair, hero, partner } = standing();
        const result = await playBeachPlea(ctx, pair);

        const [parent] = actors;
        expect(parent.species).toBe(parentSpecies);
        expect(parent.spawnedAt).toEqual(BEACH_STAGE.exit);
        expect(parent.walkTo).toHaveBeenCalledWith(
            BEACH_STAGE.parentStop,
            BALANCE.dungeonWalkSpeedPxPerSec * BALANCE.dungeonRunSpeedMultiplier,
        );
        expect(hero.faceToward).toHaveBeenLastCalledWith(parent.position);
        expect(partner.faceToward).toHaveBeenLastCalledWith(parent.position);

        expect(said.map(batch => batch.map(line => line.text))).toEqual([
            pleaKeys,
            [TUTORIAL_LINES.plea.choice],
        ]);
        // The parent speaks under their own name; the Partner answers.
        expect(said[0].slice(0, 4).every(line => line.speaker?.name === parentSpecies)).toBe(true);
        expect(said[0].slice(4).every(line => line.speaker?.name === 'Pikachu')).toBe(true);
        expect(said[1][0].choice).toEqual({
            id: PLEA_CHOICE_ID,
            options: [
                { key: 'go', label: TUTORIAL_LINES.plea.choiceOptions.go },
                { key: 'no', label: TUTORIAL_LINES.plea.choiceOptions.no },
            ],
        });
        expect(result).toEqual({ choice: 'go', parent });
    });

    it('offers no way out: every "no" gets the Partner\'s guilt, in order, then asks again', async () => {
        const { ctx, said } = harness({ choice: ['no', 'no', 'no', 'no', 'go'] });
        const result = await playBeachPlea(ctx, standing().pair);

        const { partnerFirst, partnerSecond, partnerLast, parent: askAgain } = TUTORIAL_LINES.plea.refusal;
        const guilt = [partnerFirst, partnerSecond, partnerLast];
        const ask = [TUTORIAL_LINES.plea.choice];
        expect(said.map(batch => batch.map(line => line.text))).toEqual([
            pleaKeys,
            ask, [guilt[0], askAgain],
            ask, [guilt[1], askAgain],
            ask, [guilt[2], askAgain],
            // Past the last line the Partner repeats it.
            ask, [guilt[2], askAgain],
            ask,
        ]);
        // Every ask is the same choice, both options still on it.
        const asks = said.filter(batch => batch[0].choice);
        expect(asks).toHaveLength(5);
        for (const batch of asks) expect(batch[0].choice?.options.map(option => option.key)).toEqual(['go', 'no']);
        // The Partner guilts; the parent asks again, under their own name.
        const refusal = said[2];
        expect(refusal[0].speaker?.name).toBe('Pikachu');
        expect(refusal[1].speaker?.name).toBe(parentSpecies);
        expect(result.choice).toBe('go');
    });

    it('escalates the Partner\'s face with the guilt', () => {
        const faces = [0, 1, 2, 3, 9].map(n => beachPleaRefusal(script, s => s, n)[0].speaker?.emotion);
        expect(faces).toEqual(['Worried', 'Sad', 'Determined', 'Determined', 'Determined']);
    });

    it('a box that closes with no pick is unanswered, not a way out the player chose', async () => {
        const { ctx } = harness({ choice: null });
        expect((await playBeachPlea(ctx, standing().pair)).choice).toBe('unanswered');
        const afterNo = harness({ choice: ['no', null] });
        expect((await playBeachPlea(afterNo.ctx, standing().pair)).choice).toBe('unanswered');
    });

    it('asks the keyed plea as dialog with no pair to stage it on', async () => {
        const { ctx, said, actors } = harness();
        await expect(playBeachPlea(ctx, null)).resolves.toEqual({ choice: 'go', parent: null });
        expect(actors).toEqual([]);
        expect(said.flat().map(line => line.text)).toEqual([...pleaKeys, TUTORIAL_LINES.plea.choice]);
    });

    it('a rejected Smeargle still plays the keyed plea', async () => {
        const { ctx, said } = harness({ spawn: () => Promise.reject(new Error('unavailable')) });
        await expect(playBeachPlea(ctx, standing().pair)).resolves.toMatchObject({ choice: 'go', parent: null });
        expect(said).toHaveLength(2);
    });

    it('a stalled Smeargle falls back to dialogue and is removed once it finally loads', async () => {
        vi.useFakeTimers();
        let release!: (made: unknown) => void;
        const { ctx, said } = harness({ spawn: () => new Promise(resolve => { release = resolve; }) as never });
        const work = playBeachPlea(ctx, standing().pair);
        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs + 1);
        await expect(work).resolves.toMatchObject({ choice: 'go', parent: null });
        expect(said).toHaveLength(2);
        const late = actor(parentSpecies, BEACH_STAGE.exit);
        release(late);
        await Promise.resolve();
        expect(ctx.stage.remove).toHaveBeenCalledExactlyOnceWith(late);
    });

    it('declares a walk for Smeargle', () => {
        expect(beachPleaAnimations()).toEqual([{ species: parentSpecies, animations: ['Idle', 'Walk'] }]);
        expect(beachPleaConversation(script, s => s).map(line => line.text)).toEqual(pleaKeys);
    });
});

describe('leaveBeach', () => {
    it('on go, runs all three off the west edge together, then fades out — nothing else is said', async () => {
        const { ctx, events } = harness();
        const { pair, hero, partner } = standing();
        const parent = actor(parentSpecies, BEACH_STAGE.parentStop);
        await leaveBeach(ctx, { pair, parent: parent as unknown as StageActor }, 'go');

        const run = BALANCE.dungeonWalkSpeedPxPerSec * BALANCE.dungeonRunSpeedMultiplier;
        for (const who of [hero, partner, parent]) {
            expect(who.walkTo).toHaveBeenCalledOnce();
            const [to, speed] = who.walkTo.mock.calls[0];
            // Off the stage, not merely toward its edge.
            expect(to.x).toBeLessThan(0);
            expect(speed).toBe(run);
        }
        // Every run lands before the black: they leave the screen together.
        expect(hero.position.x).toBeLessThan(0);
        expect(events).toEqual(['fadeOut']);
    });

    it('unanswered, the Partner says town is this way and the pair walk off toward it', async () => {
        const { ctx, events } = harness();
        const { pair, hero, partner } = standing();
        const parent = actor(parentSpecies, BEACH_STAGE.parentStop);
        await leaveBeach(ctx, { pair, parent: parent as unknown as StageActor }, 'unanswered');

        expect(events).toEqual(['say:story.act1.intro.leave.1', 'fadeOut']);
        expect(partner.walkTo).toHaveBeenCalledWith(BEACH_STAGE.exit, 72);
        expect(hero.walkTo).toHaveBeenCalledOnce();
        // Smeargle waits on the beach.
        expect(parent.walkTo).not.toHaveBeenCalled();
    });

    it('with nothing staged, still fades out on either answer', async () => {
        for (const choice of ['go', 'unanswered'] as const) {
            const { ctx } = harness();
            await leaveBeach(ctx, { pair: null, parent: null }, choice);
            expect(ctx.fadeOut).toHaveBeenCalledOnce();
        }
    });
});

describe('stageBeachPair — a visit that owes only the plea', () => {
    it('lifts the cover on the pair already standing, with no cold open', async () => {
        const { ctx, events, actors, said } = harness();
        const pair = await stageBeachPair(ctx);

        expect(actors.map(made => [made.species, made.spawnedAt])).toEqual([
            ['Charmander', BEACH_STAGE.hero],
            ['Pikachu', BEACH_STAGE.partnerStop],
        ]);
        expect(pair).toEqual({ hero: actors[0], partner: actors[1] });
        expect(events).toEqual(['music:dusk', 'fadeUp']);
        expect(said).toEqual([]);
    });

    it('uncovers the beach for the dialog-only plea when a sprite will not load', async () => {
        const { ctx, events } = harness({ spawn: async () => null });
        expect(await stageBeachPair(ctx)).toBeNull();
        expect(events).toEqual(['music:dusk', 'uncover']);
    });

    it('falls back on the theater deadline when the render loop wedges', async () => {
        vi.useFakeTimers();
        const { ctx } = harness({ spawn: () => new Promise(() => undefined) });
        const done = stageBeachPair(ctx);
        await vi.advanceTimersByTimeAsync(BALANCE.beachIntro.theaterDeadlineMs + 1);
        expect(await done).toBeNull();
        expect(ctx.uncover).toHaveBeenCalledOnce();
    });
});
