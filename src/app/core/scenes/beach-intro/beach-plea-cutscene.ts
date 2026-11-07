import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StageActor,
    StagePoint,
} from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../shared/lib/story/story-script';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { BALANCE } from '../../../shared/config/balance.config';
import { tutorialCast } from '../../../shared/config/tutorial.config';
import { TUTORIAL_LINES } from '../../../shared/config/tutorial-lines';
import { spriteVariantFor } from '../../../shared/lib/dungeon/dungeon-player/sprite-variant';
import { bounded } from '../base/camera-fade';
import type { BeachOffView, BeachStage } from './beach-stage';

/** The plea's choice id, as the story box reports it. */
export const PLEA_CHOICE_ID = 'tutorial-plea';

/**
 * How the plea ended. There is no way out of it but "Let's go" (the options
 * menu's skip is the only other): a "no" loops back to the choice. 'go' runs
 * into Tiny Woods; 'unanswered' is a story box that closed with no pick at
 * all, which the scene walks into town rather than ask again forever.
 */
export type PleaChoice = 'go' | 'unanswered';

/** The plea's options: the "no" is only ever answered by asking again. */
const PLEA_OPTIONS = ['go', 'no'];

/** The Partner's face for each guilt line, by step: hurt, then sad, then set. */
const REFUSAL_FACES = ['Worried', 'Sad', 'Determined'];

/** The hero and the Partner, standing on the sand. */
export interface BeachPair {
    hero: StageActor;
    partner: StageActor;
}

/** Everything the plea needs from `BeachIntroScene`. */
export interface BeachPleaContext {
    stage: Pick<CutsceneStage, 'spawn' | 'remove'>;
    /** Portraits and declared animations, for a visit with no cold open. */
    preloadCast?(): Promise<void>;
    director: Pick<CutsceneDirector, 'wait'>;
    script: StoryScript;
    points: Pick<BeachStage, 'hero' | 'partnerStop' | 'exit' | 'parentStop'>;
    /** Where an off-view mark is on the camera now (`BeachOffView`). */
    offView: BeachOffView;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    hold<T>(work: () => Promise<T>): Promise<T>;
    playDuskTheme(): void;
    fadeUp(): Promise<void>;
    uncover(): void;
    fadeOut(): Promise<void>;
    fadeActor(actor: StageActor, ms: number): void;
}

/** Smeargle runs in and the team runs off at the dungeon's run speed. */
const RUN_SPEED = BALANCE.dungeonWalkSpeedPxPerSec * BALANCE.dungeonRunSpeedMultiplier;

/** What the plea asks of its one new actor, beside `beachIntroAnimations`. */
export function beachPleaAnimations(): CutsceneAnimationDecl {
    return [{ species: tutorialCast().parent.species, animations: CUTSCENE_WALK_ANIMATIONS }];
}

/**
 * The parent's plea and the Partner's answer, in order. The choice is its
 * own line (`playBeachPlea`), so the dialog-only path says exactly these too.
 */
export function beachPleaConversation(s: StoryScript, speciesName: (species: string) => string): StoryLine[] {
    const { parent } = tutorialCast();
    const speak = s.as({ ...parent, name: speciesName(parent.species) });
    const lines = TUTORIAL_LINES.plea;
    return [
        speak(lines.parentArrival), speak(lines.parentSearch),
        speak(lines.parentWorry), speak(lines.parentRequest),
        s.partner(lines.partnerReady), s.partner(lines.partnerReassure),
    ];
}

/**
 * What the `refusals`-th "no" (0-based) gets: the Partner's guilt, which
 * escalates and then repeats its last line, and the parent asking again.
 * The choice itself comes back after it (`playBeachPlea`).
 */
export function beachPleaRefusal(
    s: StoryScript,
    speciesName: (species: string) => string,
    refusals: number,
): StoryLine[] {
    const { parent } = tutorialCast();
    const { partnerFirst, partnerSecond, partnerLast, parent: askAgain } = TUTORIAL_LINES.plea.refusal;
    const guilt = [partnerFirst, partnerSecond, partnerLast];
    const step = Math.min(Math.max(0, refusals), guilt.length - 1);
    return [
        s.partner(guilt[step], REFUSAL_FACES[step] ?? 'Normal'),
        s.as({ ...parent, name: speciesName(parent.species) })(askAgain, 'Worried'),
    ];
}

/** "Come on, town's this way": the way off the beach when the plea waits. */
function leaveLines(s: StoryScript): StoryLine[] {
    return [s.partner('story.act1.intro.leave.1')];
}

/**
 * The beach for a visit that owes only the plea: the cold open is spent (a
 * save that closed the game on the plea, a tutorial that came home without
 * the child), so the pair is already up and standing when the
 * cover lifts. Under the cold open's own theater deadline; null means the
 * plea plays as dialog over the uncovered beach.
 */
export async function stageBeachPair(ctx: BeachPleaContext): Promise<BeachPair | null> {
    const { script, points } = ctx;
    let cancelled = false;
    let themed = false;
    const theater = async (): Promise<BeachPair | null> => {
        await ctx.preloadCast?.();
        if (cancelled) return null;
        const hero = await ctx.stage.spawn(script.cast.hero.species, points.hero, {
            facing: 'right',
            depth: 40,
            variant: spriteVariantFor(script.cast.hero),
        });
        if (cancelled || !hero) return null;
        const partner = await ctx.stage.spawn(script.cast.partner.species, points.partnerStop, {
            facing: 'left',
            depth: 41,
            variant: spriteVariantFor(script.cast.partner),
        });
        if (cancelled || !partner) return null;
        themed = true;
        ctx.playDuskTheme();
        await ctx.fadeUp();
        return cancelled ? null : { hero, partner };
    };
    const staged = await Promise.race([
        theater(),
        new Promise<'wedged'>(resolve =>
            setTimeout(() => resolve('wedged'), BALANCE.beachIntro.theaterDeadlineMs),
        ),
    ]);
    if (staged === 'wedged') cancelled = true;
    const pair = staged === 'wedged' ? null : staged;
    if (!pair) {
        if (!themed) ctx.playDuskTheme();
        ctx.uncover();
    }
    return pair;
}

/**
 * Doc 15 A1-1's seam: the tutorial rescue opens on the beach. Smeargle runs
 * down from town, the pair turn to meet them, and the same plea the square
 * used to stage is asked here, ending on the choice. A "no" is not an
 * answer: the Partner guilts the player (`beachPleaRefusal`), the parent
 * asks again, and the choice comes back until it is "Let's go".
 *
 * Every staging beat is `bounded()`, and a Smeargle that will not load (or
 * no pair at all, the dialog-only path) leaves the keyed plea playable.
 */
export async function playBeachPlea(
    ctx: BeachPleaContext,
    pair: BeachPair | null,
): Promise<{ choice: PleaChoice; parent: StageActor | null }> {
    const { script, points } = ctx;
    let parent: StageActor | null = null;
    if (pair) {
        let late = false;
        const pending = ctx.stage.spawn(tutorialCast().parent.species, ctx.offView(points.exit), { facing: 'right', depth: 42 });
        // A spawn that beats the deadline only after it is too late to act.
        void pending.then(actor => { if (actor && late) ctx.stage.remove(actor); }, () => undefined);
        parent = (await bounded(pending).catch(() => undefined)) ?? null;
        if (!parent) late = true;
        if (parent) {
            // Out of sight for the sprite it turned out to be.
            parent.placeAt(ctx.offView(points.exit, [parent]));
            pair.hero.faceToward(parent.position);
            pair.partner.faceToward(parent.position);
            await bounded(parent.walkTo(points.parentStop, RUN_SPEED));
            parent.faceToward(pair.hero.position);
            pair.hero.faceToward(parent.position);
            pair.partner.faceToward(parent.position);
        }
    }
    const choice = await ctx.hold(async (): Promise<PleaChoice> => {
        await ctx.say(beachPleaConversation(script, ctx.speciesName));
        for (let refusals = 0; ; refusals++) {
            const picks = await ctx.say([script.choice(PLEA_CHOICE_ID, TUTORIAL_LINES.plea.choice, PLEA_OPTIONS)]);
            const pick = picks[PLEA_CHOICE_ID];
            if (pick === 'go') return 'go';
            if (pick !== 'no') return 'unanswered';
            await ctx.say(beachPleaRefusal(script, ctx.speciesName, refusals));
        }
    });
    return { choice, parent };
}

/** Who runs off the beach. */
export type ExitRole = 'parent' | 'hero' | 'partner';

/** One actor's way off the beach, as `leaveBeach` stages it. */
export interface ExitRun {
    role: ExitRole;
    /** When it sets off, after the first one does. */
    startMs: number;
    from: StagePoint;
    /** Straight legs from `from`, the last one off the stage. */
    path: StagePoint[];
    speed: number;
}

/**
 * Who leaves the beach in what order, along which line (owner playtest
 * 2026-10-17: the pair used to cross paths and fade out on top of each
 * other).
 *
 * Every actor has its own row, one `exitLanePx` apart: the hero runs
 * straight out along their own, the Partner keeps to the side it already
 * stands on, and Smeargle takes the other side. Anyone not already in
 * their row steps into it on the diagonal, away from the hero's line, and
 * runs out along it. They set off one after another, leader first and the
 * Partner last, so the gaps only open: on "go" Smeargle leads, then the
 * hero, then the Partner; when unanswered the hero, then the Partner.
 */
export function planBeachExit(
    from: { hero: StagePoint; partner: StagePoint; parent?: StagePoint | null },
    exit: StagePoint,
    choice: PleaChoice,
): ExitRun[] {
    const { exitLanePx, exitRunStaggerMs, exitWalkStaggerMs, exitWalkSpeedPxPerSec } = BALANCE.beachIntro;
    const row = from.hero.y;
    const side = from.partner.y <= row ? -1 : 1;
    const lanes: Record<ExitRole, number> = {
        parent: row - side * exitLanePx,
        hero: row,
        partner: row + side * exitLanePx,
    };
    const order: ExitRole[] = choice === 'go' ? ['parent', 'hero', 'partner'] : ['hero', 'partner'];
    const stagger = choice === 'go' ? exitRunStaggerMs : exitWalkStaggerMs;
    const speed = choice === 'go' ? RUN_SPEED : exitWalkSpeedPxPerSec;
    const runs: ExitRun[] = [];
    for (const role of order) {
        const start = from[role];
        if (!start) continue;
        const lane = lanes[role];
        const rise = Math.abs(lane - start.y);
        const path = rise > 0 ? [{ x: start.x - rise, y: lane }] : [];
        path.push({ x: exit.x, y: lane });
        runs.push({ role, startMs: runs.length * stagger, from: { ...start }, path, speed });
    }
    return runs;
}

/**
 * Set each actor off on its run, at its planned moment. Resolves once the
 * last one has set off, with every run still under way.
 */
async function setOff(
    ctx: BeachPleaContext,
    actors: Record<ExitRole, StageActor | null>,
    plan: ExitRun[],
): Promise<Promise<void>[]> {
    const runs: Promise<void>[] = [];
    let clock = 0;
    for (const run of plan) {
        if (run.startMs > clock) await bounded(ctx.director.wait(run.startMs - clock));
        clock = run.startMs;
        const actor = actors[run.role];
        if (actor) runs.push(actor.walkPath(run.path, run.speed));
    }
    return runs;
}

/**
 * The way off the beach, and the scene's last beat before black. Who runs
 * where, and when, is `planBeachExit`.
 *
 * - **go**: Smeargle leads and the team runs after them, all three off the
 *   west edge, and the beach fades out; the scene cuts from that black
 *   straight to the tutorial's first floor.
 * - **unanswered**: the cold open's old ending. The Partner says town is
 *   this way and the pair walk off toward it; Smeargle waits on the beach.
 */
export async function leaveBeach(
    ctx: BeachPleaContext,
    cast: { pair: BeachPair | null; parent: StageActor | null },
    choice: PleaChoice,
): Promise<void> {
    const { pair, parent } = cast;
    if (choice === 'go') {
        if (pair) {
            const actors = { parent, hero: pair.hero, partner: pair.partner };
            const plan = planBeachExit(
                { hero: pair.hero.position, partner: pair.partner.position, parent: parent?.position },
                ctx.offView(ctx.points.exit, [parent, pair.hero, pair.partner]),
                'go',
            );
            await bounded(setOff(ctx, actors, plan).then(runs => Promise.all(runs)));
        }
        await bounded(ctx.fadeOut());
        return;
    }
    await ctx.say(leaveLines(ctx.script));
    if (pair) {
        // The walks themselves are not awaited: the beach fades out on the
        // two of them mid-walk, the hero in front fading first, and the
        // scene's teardown cuts whatever is left of the walk.
        parent?.faceToward(pair.partner.position);
        const plan = planBeachExit(
            { hero: pair.hero.position, partner: pair.partner.position },
            ctx.offView(ctx.points.exit, [pair.hero, pair.partner]),
            'unanswered',
        );
        await setOff(ctx, { parent: null, hero: pair.hero, partner: pair.partner }, plan);
        ctx.fadeActor(pair.hero, 2400);
        ctx.fadeActor(pair.partner, 2800);
        await bounded(ctx.director.wait(1400));
    }
    await bounded(ctx.fadeOut());
}
