// stage-audit: features/town/scenes/district/guild-hall-names.spec.ts
import type Phaser from 'phaser';
import type { CutsceneAnimationDecl, StageActor, StageFooting } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor, type SpriteVariant } from '../../../../shared/lib/sprites/sprite-variant';
import { bounded, fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import type { StoryScript } from '../../../story/lib/story-script';
import { storySfxKey } from '../../../story/config/story-sound.config';
import { ACT4_SQUARE_CAST, ACT4_SQUARE_LINES, act4SquareLines } from '../hub-world/act4-square-cutscenes';
import { frameGuildHall, type GuildInductionContext } from '../hub-world/guild-induction-cutscene';
import { HILL_HOP } from '../hub-world/hill-set';
import { cueLines } from '../hub-world/line-cues';
import { GUILD_HALL_NAMES_MARKS } from './guild-hall-stations';

/**
 * A4-7a, Names, out loud (doc 71 §10, §15 item 20), told in the guild hall
 * itself: the square hands it over (`guild-hall-story.ts`), `GuildHallScene`
 * plays it on arrival, records `epilogue.names` once it has ended and sends
 * the player back to where they stood in the square. The lines are the
 * square's (`ACT4_SQUARE_LINES.names`), so the story browser's Script tab
 * still reads them there; `playNames` is what the square tells over the
 * `guild-hall` painting while the hall's own painting will not load.
 *
 * The room is framed whole (`frameGuildHall`, the induction's framing) and
 * set before the hall fades in (`staged`): Ampharos with his list at the
 * foot of the ladder, the guild's Sentret by its board (the hall's own
 * Sentret steps aside for it), Nib floating over the cobbles, and Team
 * Rascal either side of the pair below (`GUILD_HALL_NAMES_MARKS`). Ampharos
 * reads the last name on his list, everyone turns to Nib for "Nib.", the
 * name rings (a ♪ and the "name returned" stinger, `STORY_SFX`), Nib starts
 * (a hop and a "!"), and Team Rascal have their say. Nobody walks; under
 * reduced motion Nib does not hop.
 *
 * Ends on a fade the hall holds while it sends the player home. A body whose
 * sprite will not load is left out; its lines still play.
 */

/** What A4-7a in the hall needs from it: the induction's context, and the player's motion setting. */
export interface GuildHallNamesContext extends GuildInductionContext {
    reducedMotion(): boolean;
}

/** Every face A4-7a in the hall shows, beside the pair's. */
export const GUILD_HALL_NAMES_DEX_NOS: readonly number[] = [
    ACT4_SQUARE_CAST.ampharos.dexNo,
    ACT4_SQUARE_CAST.sentret.dexNo,
    ACT4_SQUARE_CAST.nib.dexNo,
    ACT4_SQUARE_CAST.sableye.dexNo,
    ACT4_SQUARE_CAST.zangoose.dexNo,
];

/** What it loads: nobody walks, so everyone stands (Idle). */
export function guildHallNamesAnimations(script: StoryScript): CutsceneAnimationDecl {
    const C = ACT4_SQUARE_CAST;
    return [C.ampharos, C.sentret, C.nib, C.sableye, C.zangoose, script.cast.hero, script.cast.partner].map(member => ({
        species: member.species,
        animations: SPRITE_STILL_ANIMATIONS,
    }));
}

type Role = keyof typeof GUILD_HALL_NAMES_MARKS;

/** A hop where a body is (Nib's start), its shadow left where it was. Nothing under reduced motion. */
async function hop(scene: Phaser.Scene, actor: StageActor | null, still: boolean): Promise<void> {
    if (still || !actor?.sprite.active || !scene.tweens) return;
    const sprite = actor.sprite;
    const ground = sprite.y;
    const to = (y: number) =>
        bounded(new Promise<void>(resolve => scene.tweens.add({ targets: sprite, y, duration: HILL_HOP.ms, onComplete: () => resolve() })));
    await to(ground - HILL_HOP.px);
    if (sprite.active) await to(ground);
}

/**
 * Tell A4-7a in the hall. Resolves once told to its last line, the camera
 * faded to black for the way home; throws whatever a beat threw. Takes its
 * set down in `finally` either way, and the walker stands where the hero
 * stood.
 */
export async function playNamesInHall(ctx: GuildHallNamesContext, opts: { hadNickname: boolean }): Promise<void> {
    const { scene, stage, director, script } = ctx;
    const L = ACT4_SQUARE_LINES.names;
    const C = ACT4_SQUARE_CAST;
    const M = GUILD_HALL_NAMES_MARKS;
    const say = act4SquareLines(script, ctx.speciesName);
    const still = ctx.reducedMotion();
    const camera = scene.cameras.main;
    const cast = new Map<Role, StageActor>();

    // The walker and the hall's own Sentret step aside for the staged room.
    ctx.setPlayerVisible(false);
    ctx.setClerkVisible(false);
    const frame = frameGuildHall(camera);
    const heroSpot = stage.spotFor(M.hero.at, 'post');
    const stand = async (role: Role, species: string, footing: StageFooting, variant?: SpriteVariant): Promise<void> => {
        const mark = M[role];
        const actor = await bounded(stage.spawn(species, mark.at, { facing: mark.facing, footing, ...(variant ? { variant } : {}) }));
        if (actor) cast.set(role, actor);
    };
    const emote = (role: Role, glyph: string, holdMs = 700): void => {
        const actor = cast.get(role);
        if (actor) void bounded(director.emote(actor.sprite, glyph, holdMs));
    };
    try {
        await bounded(stage.ensureLoaded(guildHallNamesAnimations(script)));
        await Promise.all([
            stand('ampharos', C.ampharos.species, 'post'),
            stand('sentret', C.sentret.species, 'post'),
            stand('nib', C.nib.species, 'air'),
            stand('sableye', C.sableye.species, 'post'),
            stand('zangoose', C.zangoose.species, 'post'),
            stand('hero', script.cast.hero.species, 'post', spriteVariantFor(script.cast.hero)),
            stand('partner', script.cast.partner.species, 'post', spriteVariantFor(script.cast.partner)),
        ]);
        ctx.staged?.();
        await director.wait(500);

        await ctx.say(say(L.open));
        await ctx.say(
            cueLines(say(L.call), {
                // "One name left on the list."
                0: () => emote('ampharos', '…'),
                // Everyone, together, to Nib.
                1: () => {
                    for (const [role, actor] of cast) if (role !== 'nib') actor.faceToward(M.nib.at);
                },
                // The name rings: the "name returned" stinger (doc 71 A4-7a, doc 14 §6).
                2: () => {
                    emote('nib', '♪');
                    const stinger = storySfxKey('nameReturned');
                    if (stinger) ctx.playSfx(stinger);
                },
            }),
        );
        await ctx.say(
            cueLines(say(L.nib), {
                0: () => {
                    emote('nib', '!', 600);
                    void hop(scene, cast.get('nib') ?? null, still);
                },
            }),
        );
        if (opts.hadNickname) await ctx.say(cueLines(say(L.nickname), { 0: () => emote('nib', '♪') }));
        await ctx.say(cueLines(say(L.gang), { 0: () => emote('sableye', '♪'), 1: () => emote('zangoose', '…') }));

        await bounded(fadeCameraOut(camera, 700, CAMERA_FADE_EVENTS));
    } finally {
        for (const actor of cast.values()) stage.remove(actor);
        cast.clear();
        // A scene that failed before its cast was up still lets the hall fade in.
        ctx.staged?.();
        frame.release();
        ctx.standPlayer(heroSpot, 'up');
        ctx.setPlayerVisible(true);
        ctx.setClerkVisible(true);
        ctx.restoreCamera();
    }
}
