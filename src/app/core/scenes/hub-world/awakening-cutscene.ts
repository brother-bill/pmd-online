import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import type {
    CutsceneStage,
    StagePoint,
} from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../shared/lib/story/story-script';

/** Everything the cold open needs from the hub scene. */
export interface AwakeningContext {
    scene: Phaser.Scene;
    stage: CutsceneStage;
    director: CutsceneDirector;
    script: StoryScript;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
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
 * Doc 15 A1-1 `awakening` — the game's first story scene. Dream cold open
 * (black screen, a child's voice cut off mid-wish), then the Partner walks
 * up to the collapsed hero IN SILENCE and asks exactly one question:
 * "Hey. Is your name Anthony?" No → "Best of luck." and they walk off into
 * the distance. Yes → they spit at the hero's feet (AKHTOOP.), "Best of
 * luck.", and walk off anyway. Either way the town warms to morning around
 * a hero who has learned nothing. The scene stages the CAST (doc 13 §13) —
 * the live party/leader is never touched (the Partner is still in the
 * party; the walk-off is pure theater).
 */
export async function playAwakeningScene(ctx: AwakeningContext): Promise<StoryTextResult> {
    const { scene, stage, director, script } = ctx;
    const camera = scene.cameras.main;

    // ─── 1. The wish (dream format, Tier 1.5) ───
    // Black screen, NO music — the game opens in silence on purpose (the
    // Silence gets the first word). A bell SFX deliberately does NOT play
    // here: the bell is silent for 100 dungeons; its absence is authored.
    ctx.stopMusic();
    ctx.setPlayerVisible(false);
    const black = scene.add
        .rectangle(0, 0, camera.width * 2, camera.height * 2, 0x000000)
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(10000)
        .setAlpha(1);
    black.setPosition(camera.width / 2, camera.height / 2);
    await director.wait(600);
    await ctx.say([
        script.narrator('story.act1.awakening.wish.1'),
        script.narrator('story.act1.awakening.wish.2'),
    ]);
    await director.wait(900);

    // ─── 2. Waking (night square) ───
    // Night palette = a cold blue wash over the live set (Tier 1: same map,
    // tinted). The well is staged beside the spawn point.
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

    const hero = await stage.spawn(script.cast.hero.species, well, {
        facing: 'down',
        depth: 40,
    });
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
    if (hero) {
        await new Promise<void>(resolve => {
            scene.tweens.add({ targets: hero.sprite, alpha: 1, duration: 900, onComplete: () => resolve() });
        });
        hero.setAlpha(1);
    }
    await director.wait(400);

    // ─── 3. The approach — SILENT ───
    // No exclaim, no emote, no greeting. The Partner simply notices the
    // collapsed stranger and walks over. The silence is the setup.
    const edge = ctx.waypoint('spawn', 130, 40);
    const partner = await stage.spawn(script.cast.partner.species, edge, { depth: 40 });
    if (!partner || !hero) {
        // Sprite load failed — the beat survives as dialog over the night set
        const picks = await ctx.say([
            script.choice(AWAKENING_CHOICE_ID, 'story.act1.awakening.anthony', ['yes', 'no'], script.cast.partner),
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
        night.destroy();
        stage.destroyAll();
        ctx.setPlayerVisible(true);
        ctx.crossfadeToHubTheme();
        ctx.restoreCamera();
        return picks;
    }

    await partner.walkTo({ x: well.x + 26, y: well.y + 8 });
    partner.faceToward(well);
    // A held beat of mutual staring before the one question
    await director.wait(1100);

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

    if (saidYes) {
        // ─── 5a. AKHTOOP ───
        await director.wait(400);
        await ctx.say([script.partner('story.act1.awakening.reply.yes.1', 'Angry')]);
        // The spit lands; the hero gets the '!' (sfx rides the exclaim hook)
        await director.exclaim(hero.sprite);
        await director.wait(500);
        await ctx.say([script.partner('story.act1.awakening.reply.yes.2')]);
    } else {
        // ─── 5b. Not Anthony ───
        await director.wait(600);
        await ctx.say([script.partner('story.act1.awakening.reply.no.1')]);
    }

    // ─── 6. The walk-off, into the distance ───
    // Either answer ends the same way: the Partner leaves toward the gate
    // and fades out. (Mechanically they're still in the party — theater.)
    const gate = ctx.waypoint('gate', 0, 0);
    const walkOff = partner.walkTo({ x: gate.x, y: gate.y });
    await director.wait(900);
    void scene.tweens.add({ targets: partner.sprite, alpha: 0, duration: 1600 });
    await walkOff;

    // ─── 7. Morning (tint lerp, control returns) ───
    ctx.crossfadeToHubTheme();
    await new Promise<void>(resolve => {
        scene.tweens.add({
            targets: night,
            alpha: 0,
            duration: 1500,
            onComplete: () => {
                night.destroy();
                resolve();
            },
        });
    });
    stage.destroyAll();
    ctx.setPlayerVisible(true);
    ctx.restoreCamera();
    return picks;
}
