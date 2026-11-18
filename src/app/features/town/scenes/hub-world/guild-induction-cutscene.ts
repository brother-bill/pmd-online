import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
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
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';

/** Everything the guild induction needs from the hub scene. */
export interface GuildInductionContext {
    scene: Phaser.Scene;
    stage: CutsceneStage;
    director: CutsceneDirector;
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    setPlayerVisible(visible: boolean): void;
    playerSprite: { x: number; y: number };
    playSfx(key: string): void;
    /** Wigglytuff's-Guild-register interior theme in/out (doc 15 A1-4). */
    playGuildTheme(): void;
    crossfadeToHubTheme(): void;
    restoreCamera(): void;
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
 * The guild room is drawn over the square; the whole set stays BELOW the
 * director's emote glyphs (depth 8000), so '!' marks still show.
 */
const INTERIOR_DEPTH = 7500;

/**
 * The guild's interior: Explorers' "Guild middle level" (G01P03A, a grassy
 * hall under the ladder, notice boards either side), the zone registry row
 * the CDN already hosts. Drawn at its native 696×456, 1:1.
 */
export const GUILD_INTERIOR_ZONE = 'eos-g01p03a-png-878';

/** The painting's surround colour: the fill behind it, and all there is if it fails to load. */
export const GUILD_INTERIOR_SURROUND = 0x17173f;

/**
 * The room inside the painting, in its own pixels: the bounding box of
 * everything that is not the surround, ladder top to front hedge
 * (`guild-induction-cutscene.spec.ts` measures it off the committed PNG).
 * This box is what the camera centres and fits.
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

/** How long the induction waits for the painting before it plays on the plain fill. */
export const GUILD_INTERIOR_LOAD_TIMEOUT_MS = 2500;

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
 * entrance, the lamp oath in call-and-echo (its words return in Act 8), the
 * badge, and a pointer at the board.
 *
 * It plays inside the guild hall painting (`GUILD_INTERIOR_ZONE`), centred
 * on the camera at a zoom that shows the whole room; a painting that fails
 * to load leaves a plain dark fill and the scene plays the same.
 */
export async function playGuildInduction(ctx: GuildInductionContext): Promise<void> {
    const { scene, stage, director, script } = ctx;
    const master = script.as({
        ...GUILDMASTER,
        name: ctx.speciesName(GUILDMASTER.species),
    });
    const clerk = script.as({ ...CLERK, name: ctx.speciesName(CLERK.species) });

    // ─── Into the interior (fade through black; player is "inside") ───
    // The painting loads while the square fades out.
    const painting = loadGuildInterior(scene);
    await fadeCameraOut(scene.cameras.main, 400, CAMERA_FADE_EVENTS);
    ctx.setPlayerVisible(false);
    const interior = buildInterior(scene, scene.cameras.main, ctx.playerSprite, await painting);
    ctx.playGuildTheme();

    // Stage the cast inside the set: a room drawn over the square, so the
    // square's ground and y-sort are not theirs (`StageFooting` 'air').
    await stage.spawn(
        CLERK.species,
        interior.at(GUILD_INTERIOR_MARKS.clerk),
        { facing: 'down', depth: INTERIOR_DEPTH + 10, footing: 'air' },
    );
    await stage.spawn(
        script.cast.hero.species,
        interior.at(GUILD_INTERIOR_MARKS.hero),
        { facing: 'up', depth: INTERIOR_DEPTH + 10, footing: 'air', variant: spriteVariantFor(script.cast.hero) },
    );
    await stage.spawn(
        script.cast.partner.species,
        interior.at(GUILD_INTERIOR_MARKS.partner),
        { facing: 'up', depth: INTERIOR_DEPTH + 10, footing: 'air', variant: spriteVariantFor(script.cast.partner) },
    );
    scene.cameras.main.fadeIn(400, 0, 0, 0);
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
    const masterActor = await stage.spawn(
        GUILDMASTER.species,
        interior.at(GUILD_INTERIOR_MARKS.master),
        { facing: 'down', depth: INTERIOR_DEPTH + 10, footing: 'air' },
    );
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

    // ─── Back out to the square ───
    await fadeCameraOut(scene.cameras.main, 400, CAMERA_FADE_EVENTS);
    interior.destroy();
    stage.destroyAll();
    ctx.setPlayerVisible(true);
    ctx.crossfadeToHubTheme();
    ctx.restoreCamera();
    scene.cameras.main.fadeIn(400, 0, 0, 0);
}

/** A scene that can join a CDN path into a URL (`DistrictScene.assetUrl`, the joiner the story backdrops load through). */
interface AssetUrlHost {
    assetUrl?(path: string): string;
}

/**
 * Load the guild painting onto `scene`: its texture key once it is in the
 * cache, null on a load error, a scene with no asset joiner, or the timeout.
 * Never rejects.
 */
export function loadGuildInterior(
    scene: Phaser.Scene,
    timeoutMs = GUILD_INTERIOR_LOAD_TIMEOUT_MS,
): Promise<string | null> {
    const path = ZONE_REGISTRY.find(row => row.slug === GUILD_INTERIOR_ZONE)?.image;
    const key = `guild-interior:${path}`;
    const host = scene as unknown as AssetUrlHost;
    if (!path || typeof host.assetUrl !== 'function' || !scene.load || !scene.textures) return Promise.resolve(null);
    if (scene.textures.exists(key)) return Promise.resolve(key);
    const url = host.assetUrl(path);
    if (!url) return Promise.resolve(null);
    return new Promise<string | null>(resolve => {
        let done = false;
        const finish = (ok: boolean) => {
            if (done) return;
            done = true;
            scene.load.off(`filecomplete-image-${key}`, onFile);
            scene.load.off('loaderror', onError);
            resolve(ok ? key : null);
        };
        const onFile = () => finish(true);
        const onError = (file: { key?: string }) => {
            if (file?.key === key) finish(false);
        };
        scene.load.once(`filecomplete-image-${key}`, onFile);
        scene.load.on('loaderror', onError);
        scene.time?.delayedCall(timeoutMs, () => finish(scene.textures.exists(key)));
        scene.load.image(key, url);
        if (!scene.load.isLoading()) scene.load.start();
    });
}

/** The interior on screen: where a painting point is in the world, and how to take it down. */
export interface GuildInterior {
    at(point: { x: number; y: number }): { x: number; y: number };
    destroy(): void;
}

/**
 * Put the guild hall on the camera: the painting at 1:1 (whole world px,
 * the game's nearest-neighbour sampling), its room centred on the camera at
 * `guildInteriorZoom`, over a surround-coloured fill the size of the view.
 * `texture` null (the load failed) leaves the fill alone. The camera's zoom
 * and bounds come back on `destroy`, before the hub's follow resumes.
 */
export function buildInterior(
    scene: Phaser.Scene,
    camera: Phaser.Cameras.Scene2D.Camera,
    near: { x: number; y: number },
    texture: string | null,
): GuildInterior {
    const room = GUILD_INTERIOR_ROOM;
    // The painting's top-left on a whole world px, the room's middle where the player stood.
    const origin = {
        x: Math.round(near.x - (room.x + room.width / 2)),
        y: Math.round(near.y - (room.y + room.height / 2)),
    };
    const centre = { x: origin.x + room.x + room.width / 2, y: origin.y + room.y + room.height / 2 };

    const zoomBefore = camera.zoom;
    const boundsBefore = camera.useBounds;
    const zoom = guildInteriorZoom({ width: camera.width, height: camera.height });
    camera.stopFollow();
    // The square's bounds would pull a room near its edge off centre.
    camera.useBounds = false;
    camera.setZoom(zoom);
    camera.centerOn(centre.x, centre.y);

    const objects: Phaser.GameObjects.GameObject[] = [
        scene.add
            .rectangle(centre.x, centre.y, camera.width / zoom + 8, camera.height / zoom + 8, GUILD_INTERIOR_SURROUND)
            .setDepth(INTERIOR_DEPTH),
    ];
    if (texture) {
        objects.push(scene.add.image(origin.x, origin.y, texture).setOrigin(0, 0).setDepth(INTERIOR_DEPTH + 1));
    }

    return {
        at: point => ({ x: origin.x + point.x, y: origin.y + point.y }),
        destroy() {
            for (const o of objects) o.destroy();
            // A resize while inside scaled the zoom by its own factor; undo only ours.
            camera.setZoom(camera.zoom * (zoomBefore / zoom));
            camera.useBounds = boundsBefore;
        },
    };
}
