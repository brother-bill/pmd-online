import type { CutsceneDirector } from '../../../../shared/lib/dungeon/cutscene/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StageActor,
} from '../../../../shared/lib/dungeon/cutscene/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type {
    StoryLine,
    StoryTextResult,
} from '../../ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../lib/story-script';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import { BALANCE } from '../../../../shared/config/balance.config';
import { spriteVariantFor } from '../../../../shared/lib/dungeon/dungeon-player/sprite-variant';
import type { BeachOffView, BeachStage } from './beach-stage';
import type { BeachPair } from './beach-plea-cutscene';

/** Everything the cold open needs from `BeachIntroScene`. */
export interface BeachIntroContext {
    stage: Pick<CutsceneStage, 'spawn'>;
    /** Portraits and declared animations share the theater deadline. */
    preloadCast?(): Promise<void>;
    director: Pick<CutsceneDirector, 'wait' | 'exclaim' | 'emote'>;
    script: StoryScript;
    points: Pick<BeachStage, 'hero' | 'partnerEntry' | 'partnerStop'>;
    /** Where an off-view mark is on the camera now (`BeachOffView`). */
    offView: BeachOffView;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /**
     * Keep the story box up for the whole of `work` (`StorySayService.hold`):
     * a pause, a "!" or a turn of the head between two lines of one exchange
     * is punctuation, and an unheld box would close and reopen around it.
     */
    hold<T>(work: () => Promise<T>): Promise<T>;
    /** A one-shot `sound/battle` cue (`BattleSfxService.play`). */
    playSfx(key: string, volume?: number): void;
    stopMusic(): void;
    playDuskTheme(): void;
    /** Lift the black cover off the beach; resolves once it is gone. */
    fadeUp(): Promise<void>;
    /** Take the cover away at once — the dialog-only path's reveal. */
    uncover(): void;
}

/**
 * The cold open's sounds, one per subtitle (doc 15 A1-1 beat 1).
 *
 * Every key is a one-shot already on the CDN under `sound/battle/` — there
 * is no ambient loop of surf, wind or a heartbeat in the asset set, so these
 * are the nearest the PMDO rip has, picked by name and not yet heard in
 * place. Swapping one is a key here; the subtitle says what the sound IS, so
 * the line stands whatever plays under it.
 */
export const COLD_OPEN: readonly {
    key: string;
    sfx: readonly { key: string; volume?: number; afterMs: number }[];
}[] = [
    { key: 'story.act1.intro.coldopen.1', sfx: [{ key: 'DUN_Surf', afterMs: 500 }] },
    { key: 'story.act1.intro.coldopen.2', sfx: [{ key: 'DUN_Ominous_Wind', afterMs: 600 }] },
    // Far away, and small: the cry is the lost child the next scene goes
    // looking for (the tutorial rescue), heard before anybody says so.
    { key: 'story.act1.intro.coldopen.3', sfx: [{ key: 'DUN_Sing', volume: 0.15, afterMs: 700 }] },
    // Time is what this story is about. The clock gets two ticks before the
    // line and the line gets no third.
    {
        key: 'story.act1.intro.coldopen.4',
        sfx: [
            { key: 'DUN_Metronome', afterMs: 700 },
            { key: 'DUN_Metronome', afterMs: 700 },
        ],
    },
    { key: 'story.act1.intro.coldopen.5', sfx: [] },
];

/**
 * What the scene asks of its cast, declared up front so
 * `CutsceneStage.ensureLoaded` has it in place before the first beat.
 *
 * The hero lies on the sand and stands; the Partner walks in, and later
 * both run (or walk) off. `Sleep` is the collapsed pose (`PMDAnimationDriver.setAsleep`, which
 * falls back to `EventSleep`/`Laying` through `ANIMATION_FALLBACKS`); the
 * "!" and the "?" are director emotes, not sprite animations.
 */
export function beachIntroAnimations(script: StoryScript): CutsceneAnimationDecl {
    return [
        { species: script.cast.hero.species, animations: [...CUTSCENE_WALK_ANIMATIONS, 'Sleep'] },
        { species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS },
    ];
}

/** The Partner finds a body on the beach, and the body talks back. */
function findLines(s: StoryScript): StoryLine[] {
    return [
        s.partner('story.act1.intro.find.1', 'Surprised'),
        s.partner('story.act1.intro.find.2', 'Shouting'),
    ];
}
function wakeLines(s: StoryScript): StoryLine[] {
    return [s.hero('story.act1.intro.wake.1'), s.partner('story.act1.intro.wake.2', 'Angry')];
}
/** The sea, seen for what is (for the hero) the first time. */
function aweLines(s: StoryScript): StoryLine[] {
    return [
        s.hero('story.act1.intro.awe.1', 'Surprised'),
        s.partner('story.act1.intro.awe.2'),
        s.hero('story.act1.intro.awe.3'),
        s.partner('story.act1.intro.awe.4'),
    ];
}
/** The question. */
function askLines(s: StoryScript): StoryLine[] {
    return [s.partner('story.act1.intro.who.1')];
}
/** Who are you — nobody, apparently — and who the Partner is. */
function nameLines(s: StoryScript): StoryLine[] {
    return [
        s.hero('story.act1.intro.who.2', 'Worried'),
        s.hero('story.act1.intro.who.3', 'Worried'),
        s.partner('story.act1.intro.who.4', 'Surprised'),
        s.hero('story.act1.intro.who.5', 'Sad'),
        s.partner('story.act1.intro.who.6'),
        s.partner('story.act1.intro.names.1', 'Happy'),
        s.partner('story.act1.intro.names.2'),
        s.hero('story.act1.intro.names.3'),
        s.partner('story.act1.intro.names.4', 'Happy'),
        s.hero('story.act1.intro.names.5', 'Angry'),
        s.partner('story.act1.intro.names.6'),
    ];
}
/**
 * Every line the scene says after the cold open and before the plea, in
 * order — the dialog-only path says exactly these, and the spec holds the
 * staged path to the same list.
 */
export function beachIntroConversation(s: StoryScript): StoryLine[] {
    return [
        ...findLines(s),
        ...wakeLines(s),
        ...aweLines(s),
        ...askLines(s),
        ...nameLines(s),
    ];
}

/**
 * Doc 15 A1-1 — the game's first story scene.
 *
 * 1. **Cold open.** Black, no music. A sound, then a subtitle that says
 *    what it is in the second person: surf, wind, a cry a long way off, a
 *    clock, and a memory that is not there. Narrator lines, no portrait.
 * 2. **The beach at dusk.** The cover lifts on the sea with the sun on it;
 *    the hero is lying on the sand. "On the Beach at Dusk" comes in.
 * 3. **The Partner finds them.** Walks in along the waterline, stops ("!"),
 *    hurries over, and is not gentle about waking anybody up. The hero
 *    wakes, turns to the sea, and has nothing to say about who they are
 *    because there is nothing there. The Partner gives their own name and
 *    hands the hero one: the species they are looking at (`{{player}}`).
 * 4. **The seam.** Introduced, the two are still standing on the sand
 *    when this resolves with them: the tutorial rescue opens right here,
 *    with Smeargle running down the beach (`playBeachPlea`), and the way off
 *    the beach is the plea's answer (`leaveBeach`).
 *
 * The scene stages the CAST (doc 13 §13); nothing in the party or the
 * roster is touched.
 *
 * Failure posture: portrait/animation loading and staging before the Partner's
 * first line run under
 * `BALANCE.beachIntro.theaterDeadlineMs`, and every staging beat after it is
 * `bounded()`. A sprite that will not load or a render loop that wedges
 * turns the scene into its dialog-only form over the uncovered beach — the
 * story never soft-locks on theater. The dialog-only form resolves with null,
 * and the plea after it is dialog too.
 */
export async function playBeachIntro(ctx: BeachIntroContext): Promise<BeachPair | null> {
    const { stage, director, script, points } = ctx;

    // ─── 1. Cold open: black, sounds, subtitles ───
    ctx.stopMusic();
    await bounded(director.wait(900));
    await ctx.hold(async () => {
        for (const line of COLD_OPEN) {
            for (const cue of line.sfx) {
                ctx.playSfx(cue.key, cue.volume);
                await bounded(director.wait(cue.afterMs));
            }
            await ctx.say([script.narrator(line.key)]);
        }
    });

    // ─── 2. The beach at dusk, under the deadline ───
    // `cancelled` stops the theater cold if the deadline fired first — a
    // late-unfreezing loop must not stage actors over the fallback.
    let cancelled = false;
    const theater = async (): Promise<{ hero: StageActor; partner: StageActor } | null> => {
        await ctx.preloadCast?.();
        if (cancelled) return null;
        const hero = await stage.spawn(script.cast.hero.species, points.hero, {
            facing: 'down',
            depth: 40,
            variant: spriteVariantFor(script.cast.hero),
        });
        if (cancelled || !hero) return null;
        hero.driver.setAsleep(true);
        const partner = await stage.spawn(script.cast.partner.species, ctx.offView(points.partnerEntry), {
            facing: 'left',
            depth: 41,
            variant: spriteVariantFor(script.cast.partner),
        });
        if (cancelled || !partner) return null;
        // Out of the camera's sight, never just off the art: measured now
        // that it is drawn, so a wider sprite waits further out.
        const offstage = () => partner.placeAt(ctx.offView(points.partnerEntry, [partner]));
        offstage();

        ctx.playDuskTheme();
        await ctx.fadeUp();
        if (cancelled) return null;
        // The sea and the sleeper, before anybody arrives.
        await director.wait(1600);
        if (cancelled) return null;

        // ─── 3. The Partner, ambling along the waterline… ───
        // From the view's edge as it is NOW: a window widened while the
        // beach faded up shows more of the black past the art.
        offstage();
        await partner.walkTo({ x: points.hero.x + 130, y: points.partnerEntry.y }, 56);
        if (cancelled) return null;
        partner.faceToward(points.hero);
        await director.exclaim(partner.sprite);
        return cancelled ? null : { hero, partner };
    };

    const staged = await Promise.race([
        theater(),
        new Promise<'wedged'>(resolve =>
            setTimeout(() => resolve('wedged'), BALANCE.beachIntro.theaterDeadlineMs),
        ),
    ]);
    if (staged === 'wedged') cancelled = true;
    const actors = staged === 'wedged' ? null : staged;

    if (!actors) {
        // A sprite would not load, or the loop wedged: the scene survives as
        // dialog over the beach, and ends the way the staged one does.
        ctx.uncover();
        await ctx.say(beachIntroConversation(script));
        return null;
    }
    const { hero, partner } = actors;

    // …who hurries over, and is not gentle about it.
    await bounded(partner.walkTo(points.partnerStop, 110));
    partner.faceToward(points.hero);
    await ctx.hold(async () => {
        await ctx.say(findLines(script));
        await bounded(director.exclaim(hero.sprite));
        hero.driver.setAsleep(false);
        hero.faceToward(partner.position);
        await bounded(director.wait(300));
        await ctx.say(wakeLines(script));
    });

    // ─── The sea ───
    // The box goes away for this one: the hero turns their back on the
    // Partner, mid-complaint, to look at the water.
    hero.face('up');
    await bounded(director.wait(1400));
    await ctx.hold(async () => {
        await ctx.say(aweLines(script));
        hero.faceToward(partner.position);
        await ctx.say(askLines(script));
        await bounded(director.emote(hero.sprite, '?'));
        await ctx.say(nameLines(script));
    });

    // ─── 4. The seam ───
    // The tutorial rescue opens HERE (`playBeachPlea`), on this stage with
    // these two still standing on it.
    return { hero, partner };
}
