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

/** The tone choice the scene records (doc 15 A1-1 beat 4). */
export const AWAKENING_CHOICE_ID = 'awakening-first-words';

/**
 * Doc 15 A1-1 `awakening` — the game's first story scene. Dream cold open
 * (black screen, a child's voice cut off mid-wish), then the Partner finds
 * the hero collapsed by the well at night, the first tone choice, and the
 * walk into town as the palette warms to morning. The scene stages the
 * CAST (doc 13 §13) — the live party/leader is never touched.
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

    // ─── 3. Found ───
    const edge = ctx.waypoint('spawn', 130, 40);
    const partner = await stage.spawn(script.cast.partner.species, edge, { depth: 40 });
    if (!partner || !hero) {
        // Sprite load failed — the beat survives as dialog over the night set
        const picks = await ctx.say([
            script.partner('story.act1.awakening.found.1', 'Surprised'),
            script.partner('story.act1.awakening.found.3', 'Worried'),
            script.choice(AWAKENING_CHOICE_ID, 'story.act1.awakening.found.6', [
                'name',
                'where',
                'nothing',
            ]),
            script.partner('story.act1.awakening.reply.join.2', 'Happy'),
        ]);
        night.destroy();
        stage.destroyAll();
        ctx.setPlayerVisible(true);
        ctx.crossfadeToHubTheme();
        ctx.restoreCamera();
        return picks;
    }

    await director.exclaim(partner.sprite);
    await partner.walkTo({ x: well.x + 26, y: well.y + 8 });
    partner.faceToward(well);
    await director.wait(350);

    await ctx.say([
        script.partner('story.act1.awakening.found.1', 'Surprised'),
        script.partner('story.act1.awakening.found.2', 'Worried'),
        script.partner('story.act1.awakening.found.3'),
        script.partner('story.act1.awakening.found.4', 'Worried'),
        script.partner('story.act1.awakening.found.5'),
    ]);

    // ─── 4. Tone choice #1 (teaches the choice UI on a zero-stakes line) ───
    const picks = await ctx.say([
        script.choice(
            AWAKENING_CHOICE_ID,
            'story.act1.awakening.found.6',
            ['name', 'where', 'nothing'],
            script.cast.partner,
        ),
    ]);
    const tone = picks[AWAKENING_CHOICE_ID] ?? 'nothing';
    await ctx.say([
        script.partner(`story.act1.awakening.reply.${tone}`),
        script.partner('story.act1.awakening.reply.join.1'),
        script.partner('story.act1.awakening.reply.join.2', 'Happy'),
    ]);

    // ─── 5. Walk to town (talk over an un-awaited walk — house pattern) ───
    const town = ctx.waypoint('spawn', 90, -30);
    void director.panTo(town, 1400);
    const walk = partner.walkTo({ x: town.x + 20, y: town.y + 10 });
    await director.emote(partner.sprite, '♪');
    await ctx.say([
        script.partner('story.act1.awakening.walk.1', 'Happy'),
        script.partner('story.act1.awakening.walk.2'),
        script.partner('story.act1.awakening.walk.3', 'Happy'),
    ]);
    await walk;

    // ─── 6. Morning (tint lerp, control returns) ───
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
