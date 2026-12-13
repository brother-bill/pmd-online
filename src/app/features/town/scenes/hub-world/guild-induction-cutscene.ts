import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StagePoint,
} from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';

/**
 * Everything the guild induction needs from the guild hall (`GuildHallScene`,
 * R83), the map it plays on since R84: the hall's painting IS the room, so
 * the cast stands on its floor in the painting's own pixels.
 */
export interface GuildInductionContext {
    scene: Phaser.Scene;
    stage: CutsceneStage;
    director: CutsceneDirector;
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    setPlayerVisible(visible: boolean): void;
    /**
     * The hall's own Sentret, the clerk station on the induction's clerk
     * mark: hidden while the scene stages its clerk there.
     */
    setClerkVisible(visible: boolean): void;
    /** Put the walker where the hero stood, facing the room, before the hall is the player's again. */
    standPlayer(at: StagePoint, facing: 'up'): void;
    playSfx(key: string): void;
    restoreCamera(): void;
    /**
     * Called once the cast is on its marks and the camera on the room, before
     * the first line: the hall's arrival fades in on the scene already set.
     */
    staged?(): void;
}

/** Guildmaster placeholder species (doc 15 A1-4): Ampharos, the Light Pokémon. */
const GUILDMASTER = { species: 'Ampharos', dexNo: 181 };
const CLERK = { species: 'Sentret', dexNo: 161 };

export const GUILD_DEX_NOS = [GUILDMASTER.dexNo, CLERK.dexNo];

/**
 * What this scene asks of its cast (see `CutsceneStage.ensureLoaded`).
 *
 * Nobody walks in the guild hall: the clerk, the two recruits and the
 * Guildmaster are spawned facing a direction and stand there while the
 * dialog and the director's flash do the work. Idle — with Walk as
 * `setIdle`'s fallback for a species that has no Idle art.
 */
export function guildInductionAnimations(script: StoryScript): CutsceneAnimationDecl {
    return [
        GUILDMASTER.species,
        CLERK.species,
        script.cast.hero.species,
        script.cast.partner.species,
    ].map(species => ({ species, animations: CUTSCENE_WALK_ANIMATIONS }));
}

/**
 * The guild's interior: Explorers' "Guild middle level" (G01P03A, a grassy
 * hall under the ladder, notice boards either side), the zone registry row
 * the CDN already hosts. Drawn at its native 696×456, 1:1.
 */
export const GUILD_INTERIOR_ZONE = 'eos-g01p03a-png-878';

/**
 * The painting's surround color: the camera's background while the
 * induction frames the room, so a screen wider than the painting shows more
 * of the surround rather than the hall's own backdrop.
 */
export const GUILD_INTERIOR_SURROUND = 0x17173f;

/**
 * The room inside the painting, in its own pixels: the bounding box of
 * everything that is not the surround, ladder top to front hedge
 * (`guild-induction-cutscene.spec.ts` measures it off the committed PNG).
 * This box is what the camera centers and fits (`frameGuildHall`).
 */
export const GUILD_INTERIOR_ROOM = { x: 77, y: 32, width: 542, height: 342 } as const;

/**
 * Where each of the cast stands, in painting pixels (a sprite's stand point):
 * all on the grass and the cobbles of the hall floor, read off the image and
 * pinned to floor-coloured pixels by the spec. The clerk works the left
 * notice board, the Guildmaster arrives at the foot of the ladder, and the
 * team faces him from the cobbles, all above the story box (the view's
 * bottom quarter, whose top is never above y 288 at a fitting zoom).
 */
export const GUILD_INTERIOR_MARKS = {
    clerk: { x: 272, y: 240 },
    master: { x: 344, y: 228 },
    hero: { x: 330, y: 270 },
    partner: { x: 358, y: 270 },
} as const;

/**
 * The camera zoom that shows the whole room: the largest whole zoom it fits
 * at, so every texel is a whole number of screen px; a view too small for
 * zoom 1 takes the fractional fit instead of cutting the room.
 */
export function guildInteriorZoom(view: { width: number; height: number }): number {
    const fit = Math.min(view.width / GUILD_INTERIOR_ROOM.width, view.height / GUILD_INTERIOR_ROOM.height);
    if (!(fit > 0) || !Number.isFinite(fit)) return 1;
    return fit >= 1 ? Math.floor(fit) : fit;
}

/**
 * Doc 15 A1-4 `guild-induction` — the Lampkeepers' Guild stops being a name.
 * Sentret's forms (bureaucratic sincerity), the Guildmaster's too-dramatic
 * entrance, the lamp oath in call-and-echo (its words return in Act 3's worst
 * oath and at Act 4's second festival), the badge, and a pointer at the board.
 *
 * It plays in the guild hall (R84: the tour from the desk ends there, or the
 * desk's Skip goes straight there), framed by `frameGuildHall` so the whole
 * room is on screen, and the hall is the player's to walk once it ends. The
 * hall records the beat after this resolves; this records nothing.
 */
export async function playGuildInduction(ctx: GuildInductionContext): Promise<void> {
    const { scene, stage, director, script } = ctx;
    const master = script.as({
        ...GUILDMASTER,
        name: ctx.speciesName(GUILDMASTER.species),
    });
    const clerk = script.as({ ...CLERK, name: ctx.speciesName(CLERK.species) });
    const camera = scene.cameras.main;

    // ─── The room, set before the hall fades in ───
    // The walker steps aside for the staged team, and the hall's own Sentret
    // for the staged clerk on the same mark. Ampharos has no post in the
    // hall: his entrance is the scene's. Nobody walks, so everyone is a
    // `post` on the hall's floor: set down on the mark (each one on the
    // floor's own pixels, by the spec) and sorted by feet with the room.
    ctx.setPlayerVisible(false);
    ctx.setClerkVisible(false);
    const frame = frameGuildHall(camera);
    const heroSpot = stage.spotFor(GUILD_INTERIOR_MARKS.hero, 'post');
    try {
        await stage.spawn(CLERK.species, GUILD_INTERIOR_MARKS.clerk, { facing: 'down', footing: 'post' });
        await stage.spawn(script.cast.hero.species, GUILD_INTERIOR_MARKS.hero, {
            facing: 'up',
            footing: 'post',
            variant: spriteVariantFor(script.cast.hero),
        });
        await stage.spawn(script.cast.partner.species, GUILD_INTERIOR_MARKS.partner, {
            facing: 'up',
            footing: 'post',
            variant: spriteVariantFor(script.cast.partner),
        });
        ctx.staged?.();
        await director.wait(500);

        // ─── Sentret buries the team in forms ───
        await ctx.say([
            clerk('story.act1.guild.forms.1', 'Happy'),
            clerk('story.act1.guild.forms.2'),
            script.partner('story.act1.guild.forms.3', 'Worried'),
            clerk('story.act1.guild.forms.4'),
        ]);

        // ─── The Guildmaster enters — one flash too dramatic for the room ───
        ctx.playSfx('EVT_CH01_Transition');
        await director.flashWhite(1);
        const masterActor = await stage.spawn(GUILDMASTER.species, GUILD_INTERIOR_MARKS.master, { facing: 'down', footing: 'post' });
        if (masterActor) await director.exclaim(masterActor.sprite);
        await ctx.say([master('story.act1.guild.master.1', 'Happy'), master('story.act1.guild.master.2')]);
        await ctx.say([master('story.act1.guild.master.3')]);

        // ─── The lamp oath (call and echo — "repeat after me" is not a choice) ───
        await ctx.say([
            master('story.act1.guild.oath.1'),
            script.hero('story.act1.guild.oath.2'),
            master('story.act1.guild.oath.3'),
            script.hero('story.act1.guild.oath.4'),
            master('story.act1.guild.oath.5', 'Happy'),
            script.partner('story.act1.guild.oath.6', 'Happy'),
        ]);

        // ─── Badge + board pointer ───
        ctx.playSfx('DUN_Money');
        await ctx.say([master('story.act1.guild.badge.1'), script.partner('story.act1.guild.board.1', 'Happy')]);

        // ─── The hall is the player's: the team stands where it stood ───
        await fadeCameraOut(camera, 400, CAMERA_FADE_EVENTS);
    } finally {
        stage.destroyAll();
        // A scene that failed before its cast was up still lets the hall fade in.
        ctx.staged?.();
        frame.release();
        ctx.standPlayer(heroSpot, 'up');
        ctx.setPlayerVisible(true);
        ctx.setClerkVisible(true);
        ctx.restoreCamera();
    }
    camera.fadeIn(400, 0, 0, 0);
}

/** The camera framing the induction holds, and how to give the hall's own back. */
export interface GuildHallFrame {
    release(): void;
}

/**
 * Frame the whole room for the induction: the camera off the walker, at
 * `guildInteriorZoom`, on the room's middle over the surround's color (the hall's painting is drawn at
 * the world's origin, 1:1, so painting px are world px). `release` puts the
 * hall's zoom and bounds back, before the walker's follow resumes.
 */
export function frameGuildHall(camera: Phaser.Cameras.Scene2D.Camera): GuildHallFrame {
    const room = GUILD_INTERIOR_ROOM;
    const zoomBefore = camera.zoom;
    const boundsBefore = camera.useBounds;
    const { red, green, blue, alpha } = camera.backgroundColor;
    const zoom = guildInteriorZoom({ width: camera.width, height: camera.height });
    camera.stopFollow();
    // The hall's bounds would pull a fitted room off center on a wide screen.
    camera.useBounds = false;
    camera.setZoom(zoom);
    camera.setBackgroundColor(GUILD_INTERIOR_SURROUND);
    camera.centerOn(room.x + room.width / 2, room.y + room.height / 2);
    let released = false;
    return {
        release() {
            if (released) return;
            released = true;
            // A resize while framed scaled the zoom by its own factor; undo only ours.
            camera.setZoom(camera.zoom * (zoomBefore / zoom));
            camera.useBounds = boundsBefore;
            camera.setBackgroundColor({ r: red, g: green, b: blue, a: alpha });
        },
    };
}
