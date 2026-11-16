import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../../shared/lib/dungeon/cutscene/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
} from '../../../../shared/lib/dungeon/cutscene/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../../shared/lib/story/story-script';
import { spriteVariantFor } from '../../../../shared/lib/dungeon/dungeon-player/sprite-variant';
import { fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';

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
 * Actors sit above the placeholder interior overlay; the whole set stays
 * BELOW the director's emote glyphs (depth 8000), so '!' marks still show.
 */
const INTERIOR_DEPTH = 7500;

/**
 * Doc 15 A1-4 `guild-induction` — the Lampkeepers' Guild stops being a name.
 * Sentret's forms (bureaucratic sincerity), the Guildmaster's too-dramatic
 * entrance, the lamp oath in call-and-echo (its words return in Act 8), the
 * badge, and a pointer at the board.
 *
 * The interior is a PLACEHOLDER SET drawn from primitives (labelled as such
 * on screen) — swap for a Tiled interior map when one exists. The scene
 * plays identically either way; only `buildInterior` changes.
 */
export async function playGuildInduction(ctx: GuildInductionContext): Promise<void> {
    const { scene, stage, director, script } = ctx;
    const master = script.as({
        ...GUILDMASTER,
        name: ctx.speciesName(GUILDMASTER.species),
    });
    const clerk = script.as({ ...CLERK, name: ctx.speciesName(CLERK.species) });

    // ─── Into the interior (fade through black; player is "inside") ───
    await fadeCameraOut(scene.cameras.main, 400, CAMERA_FADE_EVENTS);
    ctx.setPlayerVisible(false);
    const camera = scene.cameras.main;
    camera.stopFollow();
    const center = { x: ctx.playerSprite.x, y: ctx.playerSprite.y };
    camera.centerOn(center.x, center.y);
    const interior = buildInterior(scene, camera);
    ctx.playGuildTheme();

    // Stage the cast inside the set: a room drawn over the square, so the
    // square's ground and y-sort are not theirs (`StageFooting` 'air').
    await stage.spawn(
        CLERK.species,
        { x: center.x - 44, y: center.y - 22 },
        { facing: 'down', depth: INTERIOR_DEPTH + 10, footing: 'air' },
    );
    await stage.spawn(
        script.cast.hero.species,
        { x: center.x - 8, y: center.y + 28 },
        { facing: 'up', depth: INTERIOR_DEPTH + 10, footing: 'air', variant: spriteVariantFor(script.cast.hero) },
    );
    await stage.spawn(
        script.cast.partner.species,
        { x: center.x + 18, y: center.y + 28 },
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
        { x: center.x - 2, y: center.y - 34 },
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

/**
 * PLACEHOLDER interior set (user-approved stopgap): a primitive-drawn room —
 * dark surround, lit floor with a tile grid, wall band — with an explicit
 * on-screen label so nobody mistakes it for final art. Replace with a Tier-1
 * Tiled map assembled from the existing dungeon tilesets (doc 14 §5).
 */
function buildInterior(
    scene: Phaser.Scene,
    camera: Phaser.Cameras.Scene2D.Camera,
): { destroy(): void } {
    const cx = camera.midPoint.x;
    const cy = camera.midPoint.y;
    // Visible world size at the hub's 4x zoom
    const viewW = camera.width / camera.zoom;
    const viewH = camera.height / camera.zoom;
    const objects: Phaser.GameObjects.GameObject[] = [];

    // Void surround
    objects.push(
        scene.add
            .rectangle(cx, cy, viewW + 8, viewH + 8, 0x0a0c14)
            .setDepth(INTERIOR_DEPTH),
    );
    // Wall band + floor
    const floorW = Math.round(viewW * 0.72);
    const floorH = Math.round(viewH * 0.62);
    objects.push(
        scene.add
            .rectangle(cx, cy - 6, floorW + 12, floorH + 24, 0x3a3226)
            .setDepth(INTERIOR_DEPTH + 1),
    );
    const floor = scene.add
        .rectangle(cx, cy, floorW, floorH, 0x6b5a3e)
        .setDepth(INTERIOR_DEPTH + 2);
    objects.push(floor);
    // Tile grid so the floor reads as tiles, not a flat rect
    const grid = scene.add.graphics().setDepth(INTERIOR_DEPTH + 3);
    grid.lineStyle(1, 0x5a4b33, 0.8);
    const tile = 12;
    for (let gx = -floorW / 2; gx <= floorW / 2; gx += tile) {
        grid.lineBetween(cx + gx, cy - floorH / 2, cx + gx, cy + floorH / 2);
    }
    for (let gy = -floorH / 2; gy <= floorH / 2; gy += tile) {
        grid.lineBetween(cx - floorW / 2, cy + gy, cx + floorW / 2, cy + gy);
    }
    objects.push(grid);
    // Lamp dots along the walls (it IS the Lampkeepers' Guild)
    const lamps = scene.add.graphics().setDepth(INTERIOR_DEPTH + 3);
    lamps.fillStyle(0xffd76a, 1);
    for (const lx of [-floorW / 2 + 8, 0, floorW / 2 - 8]) {
        lamps.fillCircle(cx + lx, cy - floorH / 2 - 8, 2.5);
    }
    objects.push(lamps);
    // The explicit placeholder marker (user request: mark stand-in sets)
    const label = scene.add
        .text(cx, cy - floorH / 2 - 22, 'PLACEHOLDER SET — guild interior (needs Tiled map)', {
            fontFamily: '"Pokemon-MD", sans-serif',
            fontSize: '8px',
            color: '#8892a8',
        })
        .setOrigin(0.5, 1)
        .setDepth(INTERIOR_DEPTH + 4);
    objects.push(label);

    return {
        destroy() {
            for (const o of objects) o.destroy();
        },
    };
}
