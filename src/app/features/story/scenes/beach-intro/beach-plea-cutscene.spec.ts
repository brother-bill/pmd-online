import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryLine, StoryTextResult } from '../../ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../lib/story-script';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { tutorialCast } from '../../config/tutorial.config';
import { TUTORIAL_LINES } from '../../config/tutorial-lines';
import { BEACH_STAGE, beachArt } from './beach-stage';
import { centredWorldView, offViewPoint } from '../../../../shared/lib/cutscene-stage/off-view';
import { GAME_HEIGHT, MAX_GAME_ASPECT } from '../../../../core/components/phaser-game/game-aspect';
import {
    PLEA_CHOICE_ID,
    beachPleaAnimations,
    beachPleaConversation,
    beachPleaRefusal,
    leaveBeach,
    planBeachExit,
    playBeachPlea,
    stageBeachPair,
    type BeachPair,
    type BeachPleaContext,
    type ExitRole,
    type ExitRun,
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

/** The widest game there is (22:9), where the black past the art is widest. */
const WIDE_VIEW = centredWorldView(GAME_HEIGHT * MAX_GAME_ASPECT, GAME_HEIGHT, BEACH_STAGE.zoom, {
    x: BEACH_STAGE.width / 2,
    y: BEACH_STAGE.height / 2,
});
/** Every double's drawn width: under the off-view floor, so the floor decides. */
const SPRITE_PX = 40;
/** The painted part of the stage, which the black on that view lies past. */
const ART = beachArt(BEACH_STAGE);
/** The way into town on that view, as `leaveBeach` reads it (`CutsceneStage.offView`). */
const EXIT = offViewPoint(WIDE_VIEW, BEACH_STAGE.exit, [SPRITE_PX], { art: ART });
/** Wholly behind the art's west edge, where the stage's curtain hides it, the whole sprite and then some. */
const OUT_WEST = ART.x - BALANCE.cutsceneOffView.spriteWidthFloorPx;

function actor(species: string, at: { x: number; y: number }) {
    const sprite = { x: at.x, y: at.y, displayWidth: SPRITE_PX };
    const made = {
        species,
        spawnedAt: { ...at },
        sprite,
        shadow: {},
        get position() {
            return { x: sprite.x, y: sprite.y };
        },
        face: vi.fn(),
        faceToward: vi.fn(),
        placeAt: vi.fn((to: { x: number; y: number }) => {
            sprite.x = to.x;
            sprite.y = to.y;
        }),
        walkTo: vi.fn(async (to: { x: number; y: number }, _speed?: number) => {
            sprite.x = to.x;
            sprite.y = to.y;
        }),
        walkPath: vi.fn(async (points: { x: number; y: number }[], speed?: number) => {
            for (const point of points) await made.walkTo(point, speed);
        }),
    };
    return made;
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
        offView: (mark, cast = []) => offViewPoint(WIDE_VIEW, mark, cast.map(a => a?.sprite.displayWidth ?? 0), { art: ART }),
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
        // From behind the art's west edge, not the camera's: the 22:9 view
        // shows black past the art's west end, and a run in from the view's
        // edge crossed all of it (owner R1). The stage curtains that black.
        expect(parent.spawnedAt).toEqual(EXIT);
        expect(parent.spawnedAt.x).toBeLessThanOrEqual(OUT_WEST);
        expect(parent.spawnedAt.x).toBeGreaterThan(WIDE_VIEW.x);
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
        const late = actor(parentSpecies, EXIT);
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
    it('on go, runs all three off the west edge on the planned lanes, one after another, then fades out — nothing else is said', async () => {
        const { ctx, events } = harness();
        const { pair, hero, partner } = standing();
        const parent = actor(parentSpecies, BEACH_STAGE.parentStop);
        await leaveBeach(ctx, { pair, parent: parent as unknown as StageActor }, 'go');

        const plan = planBeachExit(
            { hero: BEACH_STAGE.hero, partner: BEACH_STAGE.partnerStop, parent: BEACH_STAGE.parentStop },
            EXIT,
            'go',
        );
        const run = BALANCE.dungeonWalkSpeedPxPerSec * BALANCE.dungeonRunSpeedMultiplier;
        const actors: Record<ExitRole, Actor> = { hero, partner, parent };
        for (const planned of plan) {
            const who = actors[planned.role];
            expect(who.walkPath).toHaveBeenCalledExactlyOnceWith(planned.path, run);
            // Wholly behind the art's edge, and no further: no black to cross.
            expect(who.position.x).toBeLessThanOrEqual(OUT_WEST);
            expect(who.position.x).toBeGreaterThan(WIDE_VIEW.x);
        }
        // Smeargle at once, then the hero, then the Partner.
        expect(vi.mocked(ctx.director.wait).mock.calls).toEqual([
            [BALANCE.beachIntro.exitRunStaggerMs],
            [BALANCE.beachIntro.exitRunStaggerMs],
        ]);
        expect(events).toEqual(['fadeOut']);
    });

    it('on go with no Smeargle on the sand, the pair still run off on their lanes', async () => {
        const { ctx } = harness();
        const { pair, hero, partner } = standing();
        await leaveBeach(ctx, { pair, parent: null }, 'go');
        expect(hero.walkPath).toHaveBeenCalledOnce();
        expect(partner.walkPath).toHaveBeenCalledOnce();
        expect(hero.position.x).toBeLessThanOrEqual(OUT_WEST);
        expect(partner.position.x).toBeLessThanOrEqual(OUT_WEST);
    });

    it('unanswered, the Partner says town is this way and the pair walk off toward it', async () => {
        const { ctx, events } = harness();
        const { pair, hero, partner } = standing();
        const parent = actor(parentSpecies, BEACH_STAGE.parentStop);
        await leaveBeach(ctx, { pair, parent: parent as unknown as StageActor }, 'unanswered');

        expect(events).toEqual(['say:story.act1.intro.leave.1', 'fadeOut']);
        const plan = planBeachExit(
            { hero: BEACH_STAGE.hero, partner: BEACH_STAGE.partnerStop },
            EXIT,
            'unanswered',
        );
        const stroll = BALANCE.beachIntro.exitWalkSpeedPxPerSec;
        expect(hero.walkPath).toHaveBeenCalledExactlyOnceWith(plan[0].path, stroll);
        expect(partner.walkPath).toHaveBeenCalledExactlyOnceWith(plan[1].path, stroll);
        // The hero sets off first, and the Partner follows.
        expect(vi.mocked(ctx.director.wait).mock.calls[0]).toEqual([BALANCE.beachIntro.exitWalkStaggerMs]);
        expect(ctx.fadeActor).toHaveBeenCalledTimes(2);
        // Smeargle waits on the beach.
        expect(parent.walkTo).not.toHaveBeenCalled();
        expect(parent.walkPath).not.toHaveBeenCalled();
    });

    it('with nothing staged, still fades out on either answer', async () => {
        for (const choice of ['go', 'unanswered'] as const) {
            const { ctx } = harness();
            await leaveBeach(ctx, { pair: null, parent: null }, choice);
            expect(ctx.fadeOut).toHaveBeenCalledOnce();
        }
    });
});

/**
 * The staged exit, sampled frame by frame (owner playtest 2026-10-17: the
 * pair crossed paths and faded out almost on top of each other). The plan
 * is what `leaveBeach` walks, leg for leg (the tests above), and every walk
 * is a linear tween at the run's speed, so these positions are the ones on
 * screen.
 */
describe('planBeachExit — every actor off the beach in its own lane', () => {
    const TILE = DungeonConfig.TILE.TILE_SIZE;
    const FRAME_MS = 1000 / 60;
    const at = { hero: BEACH_STAGE.hero, partner: BEACH_STAGE.partnerStop, parent: BEACH_STAGE.parentStop };
    const exits = {
        'go, with Smeargle': planBeachExit(at, EXIT, 'go'),
        'go, without Smeargle': planBeachExit({ ...at, parent: null }, EXIT, 'go'),
        unanswered: planBeachExit({ hero: at.hero, partner: at.partner }, EXIT, 'unanswered'),
    };

    const line = (run: ExitRun): StagePoint[] => [run.from, ...run.path];
    const length = (points: StagePoint[]): number =>
        points.slice(1).reduce((sum, to, i) => sum + Math.hypot(to.x - points[i].x, to.y - points[i].y), 0);
    const endMs = (run: ExitRun): number => run.startMs + (length(line(run)) / run.speed) * 1000;

    /** Where a linear walk along the run stands `t` ms after the first set off. */
    function positionAt(run: ExitRun, t: number): StagePoint {
        let left = (Math.max(0, t - run.startMs) * run.speed) / 1000;
        let from = run.from;
        for (const to of run.path) {
            const leg = Math.hypot(to.x - from.x, to.y - from.y);
            if (left < leg) {
                const k = left / leg;
                return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
            }
            left -= leg;
            from = to;
        }
        return from;
    }

    /** Whether two polylines meet anywhere, touching included. */
    function crosses(a: StagePoint[], b: StagePoint[]): boolean {
        const turn = (p: StagePoint, q: StagePoint, r: StagePoint): number =>
            Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
        const within = (p: StagePoint, q: StagePoint, r: StagePoint): boolean =>
            Math.min(p.x, q.x) <= r.x && r.x <= Math.max(p.x, q.x)
            && Math.min(p.y, q.y) <= r.y && r.y <= Math.max(p.y, q.y);
        const meet = (p1: StagePoint, p2: StagePoint, q1: StagePoint, q2: StagePoint): boolean => {
            const d1 = turn(q1, q2, p1);
            const d2 = turn(q1, q2, p2);
            const d3 = turn(p1, p2, q1);
            const d4 = turn(p1, p2, q2);
            if (d1 !== d2 && d3 !== d4 && d1 * d2 <= 0 && d3 * d4 <= 0 && (d1 !== 0 || d2 !== 0)) return true;
            return (d1 === 0 && within(q1, q2, p1)) || (d2 === 0 && within(q1, q2, p2))
                || (d3 === 0 && within(p1, p2, q1)) || (d4 === 0 && within(p1, p2, q2));
        };
        for (let i = 1; i < a.length; i++) {
            for (let j = 1; j < b.length; j++) {
                if (meet(a[i - 1], a[i], b[j - 1], b[j])) return true;
            }
        }
        return false;
    }

    it('the crossing check catches the paths the playtest saw', () => {
        // The old "go": the Partner ran from above the hero's line to below it.
        expect(crosses(
            [BEACH_STAGE.hero, { x: EXIT.x, y: EXIT.y - 6 }],
            [BEACH_STAGE.partnerStop, { x: EXIT.x + 12, y: EXIT.y + 8 }],
        )).toBe(true);
        expect(crosses([{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 5 }, { x: 10, y: 5 }])).toBe(false);
    });

    for (const [name, plan] of Object.entries(exits)) {
        describe(name, () => {
            it('keeps every two actors at least a tile apart on every frame, until the last is off the stage', () => {
                const last = Math.max(...plan.map(endMs));
                for (let t = 0; t <= last + FRAME_MS; t += FRAME_MS) {
                    const spots = plan.map(run => positionAt(run, t));
                    for (let i = 0; i < spots.length; i++) {
                        for (let j = i + 1; j < spots.length; j++) {
                            const apart = Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y);
                            expect(apart, `${plan[i].role}/${plan[j].role} at ${Math.round(t)}ms`)
                                .toBeGreaterThanOrEqual(TILE);
                            // Nobody overtakes: whoever set off first stays in front (west).
                            expect(spots[i].x, `${plan[j].role} passes ${plan[i].role} at ${Math.round(t)}ms`)
                                .toBeLessThanOrEqual(spots[j].x);
                        }
                    }
                }
            });

            it('never lets two paths cross or touch', () => {
                for (let i = 0; i < plan.length; i++) {
                    for (let j = i + 1; j < plan.length; j++) {
                        expect(crosses(line(plan[i]), line(plan[j])), `${plan[i].role}/${plan[j].role}`).toBe(false);
                    }
                }
            });

            it('sets off one at a time, leader first and the Partner last, and ends every run off the stage', () => {
                const roles = plan.map(run => run.role);
                expect(roles.at(-1)).toBe('partner');
                expect(roles.indexOf('hero')).toBeLessThan(roles.indexOf('partner'));
                if (roles.includes('parent')) expect(roles[0]).toBe('parent');
                for (let i = 1; i < plan.length; i++) {
                    expect(plan[i].startMs).toBeGreaterThan(plan[i - 1].startMs);
                }
                for (const run of plan) expect(run.path.at(-1)!.x).toBeLessThanOrEqual(OUT_WEST);
            });

            it('runs the hero straight along their own row, the Partner a tile to its own side, Smeargle a tile to the other', () => {
                const row = BEACH_STAGE.hero.y;
                const side = Math.sign(BEACH_STAGE.partnerStop.y - row);
                for (const run of plan) {
                    const lane = run.path.at(-1)!.y;
                    if (run.role === 'hero') {
                        expect(line(run).every(point => point.y === row)).toBe(true);
                        continue;
                    }
                    // Whole path strictly on its own side of the hero's line.
                    const own = run.role === 'partner' ? side : -side;
                    expect(lane).toBe(row + own * TILE);
                    expect(line(run).every(point => Math.sign(point.y - row) === own)).toBe(true);
                }
            });
        });
    }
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
