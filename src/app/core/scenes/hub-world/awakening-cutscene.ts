import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StageActor,
    StagePoint,
} from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../shared/lib/story/story-script';
import { spriteVariantFor } from '../../../shared/lib/dungeon/dungeon-player/sprite-variant';

/** Everything the cold open needs from the hub scene. */
export interface AwakeningContext {
    scene: Phaser.Scene;
    stage: CutsceneStage;
    director: CutsceneDirector;
    script: StoryScript;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /**
     * Keep the story box up for the whole of `work` (`StorySayService.hold`).
     * Wrap a passage whose pauses belong to the conversation — otherwise the
     * box closes at the first `wait()` and reopens for the next line, which
     * is a rebuilt panel and a re-decoded portrait between two sentences of
     * one speaker.
     */
    hold<T>(work: () => Promise<T>): Promise<T>;
    waypoint(name: 'gate' | 'spawn', dx?: number, dy?: number): StagePoint;
    /** The staged hero replaces the live player sprite for the scene. */
    setPlayerVisible(visible: boolean): void;
    playerSprite: { x: number; y: number; displayHeight?: number };
    /** Music beats (doc 15 A1-1): silence first, dusk theme at waking, hub theme out. */
    stopMusic(): void;
    playDuskTheme(): void;
    crossfadeToHubTheme(): void;
    restoreCamera(): void;
}

/** The Anthony question the scene records (doc 15 A1-1 beat 4). */
export const AWAKENING_CHOICE_ID = 'awakening-anthony';

/**
 * What this scene asks of its cast, declared up front so
 * `CutsceneStage.ensureLoaded` has it in place before the first beat (and
 * so the two staged mon load two animations instead of thirty-five).
 *
 * The hero fades in and lies there; the Partner walks over, turns, and
 * walks off. Idle and Walk — the spit and the "!" are dialog and a
 * director emote, not sprite animations. If that ever stops being true,
 * the driver's fallback keeps the sprite on screen and dev-warns; add the
 * name here rather than leaving it to the on-demand path.
 */
export function awakeningAnimations(script: StoryScript): CutsceneAnimationDecl {
    return [
        { species: script.cast.hero.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS },
    ];
}

/**
 * Whole pre-dialog theater budget. Generous for slow machines, but bounded:
 * a wedged render loop must degrade the staging, never hang the story.
 */
const THEATER_DEADLINE_MS = 40_000;

/** Per-fragment budget for post-dialog theater beats. */
const BEAT_DEADLINE_MS = 8_000;

/**
 * Await a piece of Phaser theater, but never past `ms`. Tweens and
 * delayedCalls only advance when the game loop steps — on a wedged or
 * starved loop (software-GL CI runners, throttled tabs) they simply never
 * resolve. The deadline is a DOM timer, which keeps firing regardless, so
 * the scene can fall back to its dialog-only form (CDK dialogs are
 * Angular-rendered and don't need the game loop at all).
 */
function bounded<T>(work: Promise<T>, ms = BEAT_DEADLINE_MS): Promise<T | undefined> {
    return Promise.race([
        work,
        new Promise<undefined>(resolve => setTimeout(resolve, ms)),
    ]);
}

/**
 * Doc 15 A1-1 `awakening` — the game's first story scene. Dream cold open
 * (black screen, a child's voice cut off mid-wish), then the Partner walks
 * up to the collapsed hero IN SILENCE and asks exactly one question:
 * "Hey. Is your name Anthony?" No → "Best of luck." and they walk off into
 * the distance. Yes → they spit at the hero's feet (AKHTOOP.), "Best of
 * luck.", and walk off anyway. Either way the town warms to morning around
 * a hero who has learned nothing. The scene stages the CAST (doc 13 §13) —
 * the live party/leader is never touched (the Partner is still in the
 * party; the walk-off is pure theater).
 *
 * Failure posture: if sprites fail to load OR the render loop wedges (the
 * staging runs under THEATER_DEADLINE_MS), the beat survives as pure
 * dialog over the night set — the story never soft-locks on theater.
 */
export async function playAwakeningScene(ctx: AwakeningContext): Promise<StoryTextResult> {
    const { scene, stage, director, script } = ctx;
    const camera = scene.cameras.main;

    // ─── 1. Cold open (black → night) ───
    // The dream-wish lines were cut 2026-07-18: a solemn child's-voice
    // cold open undercut the Anthony bit that follows. The wish beat
    // (the game's "called/answer" seed) should be RE-HOMED to a later
    // dream — first night's sleep or the act's end — not deleted from
    // canon. Silence + black fade-in stays: the game still opens quiet.
    ctx.stopMusic();
    ctx.setPlayerVisible(false);
    const black = scene.add
        .rectangle(0, 0, camera.width * 2, camera.height * 2, 0x000000)
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(10000)
        .setAlpha(1);
    black.setPosition(camera.width / 2, camera.height / 2);

    // Night palette = a cold blue wash over the live set (Tier 1: same map,
    // tinted). Created under the black cover; visible once it fades.
    const night = scene.add
        .rectangle(0, 0, camera.width * 2, camera.height * 2, 0x14204a)
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(9000)
        .setAlpha(0.5);
    night.setPosition(camera.width / 2, camera.height / 2);

    const well = ctx.waypoint('spawn', -8, -6);
    camera.stopFollow();
    camera.centerOn(well.x, well.y);

    /** Restore the live scene no matter which path ran (idempotent). */
    const finish = (): void => {
        if (black.active) black.destroy();
        if (night.active) night.destroy();
        stage.destroyAll();
        ctx.setPlayerVisible(true);
        ctx.crossfadeToHubTheme();
        ctx.restoreCamera();
    };

    // ─── 2+3. Staged theater, under the deadline ───
    // `cancelled` stops the theater cold if the deadline fired first — a
    // late-unfreezing loop must not replay staging over the fallback.
    let cancelled = false;
    const theater = async (): Promise<{ hero: StageActor; partner: StageActor } | null> => {
        await director.wait(700);
        if (cancelled) return null;

        // ─── Waking (night square) ───
        const hero = await stage.spawn(script.cast.hero.species, well, {
            facing: 'down',
            depth: 40,
            variant: spriteVariantFor(script.cast.hero),
        });
        if (cancelled) return null;
        hero?.setAlpha(0);

        ctx.playDuskTheme();
        await new Promise<void>(resolve => {
            scene.tweens.add({
                targets: black,
                alpha: 0,
                duration: 1200,
                onComplete: () => {
                    black.destroy();
                    resolve();
                },
            });
        });
        if (cancelled) return null;
        if (hero) {
            await new Promise<void>(resolve => {
                scene.tweens.add({
                    targets: hero.sprite,
                    alpha: 1,
                    duration: 900,
                    onComplete: () => resolve(),
                });
            });
            hero.setAlpha(1);
        }
        if (cancelled) return null;
        await director.wait(400);
        if (cancelled) return null;

        // ─── The approach — SILENT ───
        // No exclaim, no emote, no greeting. The Partner simply notices the
        // collapsed stranger and walks over. The silence is the setup.
        const edge = ctx.waypoint('spawn', 130, 40);
        const partner = await stage.spawn(script.cast.partner.species, edge, {
            depth: 40,
            variant: spriteVariantFor(script.cast.partner),
        });
        if (cancelled || !partner || !hero) return null;

        await partner.walkTo({ x: well.x + 26, y: well.y + 8 });
        if (cancelled) return null;
        partner.faceToward(well);
        // A held beat of mutual staring before the one question
        await director.wait(1100);
        return cancelled ? null : { hero, partner };
    };

    const staged = await Promise.race([
        theater(),
        new Promise<'wedged'>(resolve =>
            setTimeout(() => resolve('wedged'), THEATER_DEADLINE_MS),
        ),
    ]);
    const actors = staged === 'wedged' ? null : staged;
    if (staged === 'wedged') cancelled = true;

    if (!actors) {
        // Sprite load failed or the loop wedged — the beat survives as
        // dialog over whatever the set currently shows
        const picks = await ctx.say([
            script.choice(
                AWAKENING_CHOICE_ID,
                'story.act1.awakening.anthony',
                ['yes', 'no'],
                script.cast.partner,
            ),
        ]);
        const saidYes = picks[AWAKENING_CHOICE_ID] === 'yes';
        await ctx.say(
            saidYes
                ? [
                      script.partner('story.act1.awakening.reply.yes.1'),
                      script.partner('story.act1.awakening.reply.yes.2'),
                  ]
                : [script.partner('story.act1.awakening.reply.no.1')],
        );
        finish();
        return picks;
    }
    const { hero, partner } = actors;

    // ─── 4. The question ───
    const picks = await ctx.say([
        script.choice(
            AWAKENING_CHOICE_ID,
            'story.act1.awakening.anthony',
            ['yes', 'no'],
            script.cast.partner,
        ),
    ]);
    const saidYes = picks[AWAKENING_CHOICE_ID] === 'yes';

    // Both replies are ONE held passage. The Partner never stops speaking
    // here — the beat before the spit, the '!' over the hero, the beat after
    // it are all punctuation inside their answer, and the box is supposed to
    // stay up through them with the face just swapping emotion. Unheld, each
    // `wait()` closed the panel and the next line reopened it: the reported
    // flicker around AKHTOOP. The walk-off below is deliberately OUTSIDE the
    // hold, because that one really is staging and wants a clear screen.
    await ctx.hold(async () => {
        if (saidYes) {
            // ─── 5a. AKHTOOP ───
            await bounded(director.wait(400));
            await ctx.say([script.partner('story.act1.awakening.reply.yes.1', 'Angry')]);
            // The spit lands; the hero gets the '!' (sfx rides the exclaim hook)
            await bounded(director.exclaim(hero.sprite));
            await bounded(director.wait(500));
            await ctx.say([script.partner('story.act1.awakening.reply.yes.2')]);
        } else {
            // ─── 5b. Not Anthony ───
            await bounded(director.wait(600));
            await ctx.say([script.partner('story.act1.awakening.reply.no.1')]);
        }
    });

    // ─── 6. The walk-off, into the distance ───
    // Either answer ends the same way: the Partner leaves toward the gate
    // and fades out. (Mechanically they're still in the party — theater.)
    const gate = ctx.waypoint('gate', 0, 0);
    const walkOff = partner.walkTo({ x: gate.x, y: gate.y });
    await bounded(director.wait(900));
    void scene.tweens.add({ targets: partner.sprite, alpha: 0, duration: 1600 });
    await bounded(walkOff, BEAT_DEADLINE_MS + 4000);

    // ─── 7. Morning (tint lerp, control returns) ───
    await bounded(
        new Promise<void>(resolve => {
            scene.tweens.add({
                targets: night,
                alpha: 0,
                duration: 1500,
                onComplete: () => {
                    night.destroy();
                    resolve();
                },
            });
        }),
    );
    finish();
    return picks;
}
