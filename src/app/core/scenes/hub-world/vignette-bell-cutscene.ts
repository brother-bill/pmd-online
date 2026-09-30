import Phaser from 'phaser';
import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StagePoint,
} from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../shared/lib/story/story-script';
import { spriteVariantFor } from '../../../shared/lib/dungeon/dungeon-player/sprite-variant';

/** Everything the bell vignette needs from the hub scene. */
export interface VignetteBellContext {
    scene: Phaser.Scene;
    stage: CutsceneStage;
    director: CutsceneDirector;
    script: StoryScript;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** The evening hill over town (Tiled-overridable 'hill' waypoint). */
    hillWaypoint(): StagePoint;
    setPlayerVisible(visible: boolean): void;
    /** "At the End of the Day" in, hub theme out (doc 15 A1-6). */
    playEveningTheme(): void;
    crossfadeToHubTheme(): void;
    restoreCamera(): void;
}

/** The tone choice this vignette records (doc 15 A1-6). */
export const BELL_CHOICE_ID = 'bell-response';

/**
 * What this scene asks of its cast (see `CutsceneStage.ensureLoaded`).
 *
 * The quiet scene is quiet on the sprite sheet too: the hero walks a few
 * pixels along the hill and both of them face down. Idle and Walk.
 */
export function vignetteBellAnimations(script: StoryScript): CutsceneAnimationDecl {
    return [script.cast.hero.species, script.cast.partner.species].map(species => ({
        species,
        animations: CUTSCENE_WALK_ANIMATIONS,
    }));
}

/**
 * Doc 15 A1-6 `vignette-bell` — Partner vignette #1 and the format template
 * for all ~12 vignettes: the quiet scene between loud ones. The bell is
 * shown, not explained; the day count lands and is not explained either
 * (doc 13 §15 — Chekhov inventory, tears earned two acts early).
 * No jokes past the opening beat; the bell is adjacent to the Silence.
 */
export async function playVignetteBell(ctx: VignetteBellContext): Promise<StoryTextResult> {
    const { scene, stage, director, script } = ctx;
    const camera = scene.cameras.main;

    // ─── The evening hill (Tier 1: live map + palette tint + framing) ───
    await new Promise<void>(resolve => {
        camera.fadeOut(500, 0, 0, 0);
        camera.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => resolve());
    });
    ctx.setPlayerVisible(false);
    const evening = scene.add
        .rectangle(camera.width / 2, camera.height / 2, camera.width * 2, camera.height * 2, 0xff8a4a)
        .setScrollFactor(0)
        .setDepth(9000)
        .setAlpha(0.22);
    const dusk = scene.add
        .rectangle(camera.width / 2, camera.height / 2, camera.width * 2, camera.height * 2, 0x2a1a4a)
        .setScrollFactor(0)
        .setDepth(9001)
        .setAlpha(0.25);

    const hill = ctx.hillWaypoint();
    camera.stopFollow();
    // Frame up-slope: the pair sits high in frame, town reads as backdrop
    camera.centerOn(hill.x, hill.y + 28);

    // Seated pair, facing down toward town, backs mostly to camera
    const hero = await stage.spawn(script.cast.hero.species, { x: hill.x - 12, y: hill.y }, {
        facing: 'down',
        depth: 40,
        variant: spriteVariantFor(script.cast.hero),
    });
    const partner = await stage.spawn(
        script.cast.partner.species,
        { x: hill.x + 12, y: hill.y },
        { facing: 'down', depth: 40, variant: spriteVariantFor(script.cast.partner) },
    );

    ctx.playEveningTheme();
    camera.fadeIn(900, 0, 0, 0);
    await director.wait(1400);

    // The bell comes out — PLACEHOLDER prop (the act's single new art asset
    // is a 16px bell sprite; a glyph stands in until it exists)
    const bell = scene.add
        .text(hill.x + 18, hill.y - 10, '🔔', { fontSize: '10px' })
        .setOrigin(0.5, 1)
        .setDepth(41)
        .setAlpha(0);
    scene.tweens.add({ targets: bell, alpha: 1, duration: 500 });
    await director.wait(700);

    await ctx.say([
        script.partner('story.act1.bell.1'),
        script.partner('story.act1.bell.2'),
        script.partner('story.act1.bell.3'),
        script.partner('story.act1.bell.4'),
    ]);

    // ─── Tone choice #2 ───
    const picks = await ctx.say([
        script.choice(
            BELL_CHOICE_ID,
            'story.act1.bell.5',
            ['ask', 'wait', 'sit-closer'],
            script.cast.partner,
        ),
    ]);
    const tone = picks[BELL_CHOICE_ID] ?? 'wait';
    if (tone === 'sit-closer' && hero) {
        await hero.walkTo({ x: hill.x - 4, y: hill.y });
        hero.face('down');
    }
    await ctx.say([script.partner(`story.act1.bell.reply.${tone}`)]);

    // The bell goes away; the day count lands, unexplained
    scene.tweens.add({ targets: bell, alpha: 0, duration: 400 });
    await director.wait(500);
    await ctx.say([
        script.partner('story.act1.bell.close.1'),
        script.partner('story.act1.bell.close.2'),
    ]);

    // Fade out on the two silhouettes
    if (partner) partner.face('down');
    await director.wait(900);
    await new Promise<void>(resolve => {
        camera.fadeOut(1200, 0, 0, 0);
        camera.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => resolve());
    });

    bell.destroy();
    evening.destroy();
    dusk.destroy();
    stage.destroyAll();
    ctx.setPlayerVisible(true);
    ctx.crossfadeToHubTheme();
    ctx.restoreCamera();
    camera.fadeIn(600, 0, 0, 0);
    return picks;
}
