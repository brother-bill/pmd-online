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
import { bounded } from '../../../../core/scenes/base/camera-fade';
import { GRAYPATCH_REVEAL_SFX } from '../../../../shared/config/graypatch-sfx.config';

/** Everything the pond unlock beat needs from the hub scene. */
export interface PondCutsceneContext {
    stage: CutsceneStage;
    director: CutsceneDirector;
    /** Keyed line pipeline, cast params pre-injected (doc 14 §3). */
    script: StoryScript;
    /** Species display name through i18n (doc 13 §14 rule 5). */
    speciesName(species: string): string;
    /** Show dialogue boxes and block until the last line is advanced. */
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** The pond station's spot on the live map. */
    pondPoint: StagePoint;
    /** Live position of the Luminous Spring NPC (Manaphy — the grudge). */
    springPoint: StagePoint | null;
    /** The local player's sprite (for facing/emotes). */
    playerSprite: { x: number; y: number; displayHeight?: number };
    /** A `sound/battle` one-shot; `volume` omitted = the service's own level. */
    playSfx(key: string, volume?: number): void;
    /** Re-follow the player when the camera comes back. */
    restoreCamera(): void;
    /**
     * Give the pond's water its colour back over `ms` (the Landing's
     * graypatch wash); resolves when it has. Optional: a host without one
     * plays the scene unchanged, the reveal cue included.
     */
    healPond?(ms: number): Promise<void>;
}

/** The water remembering, while the rod changes hands. */
const POND_HEAL_MS = 3000;

/**
 * The water remembering: the graypatch reveal cue as the color starts coming
 * back (owner R10, the same cue as every other heal), and the heal itself.
 * Undefined, and silent, for a host with no wash.
 */
function healPond(ctx: PondCutsceneContext): Promise<void> | undefined {
    if (!ctx.healPond) return undefined;
    ctx.playSfx(GRAYPATCH_REVEAL_SFX.key, GRAYPATCH_REVEAL_SFX.volume);
    return ctx.healPond(POND_HEAL_MS);
}

const WHISCASH = { species: 'Whiscash', dexNo: 340 } as const;

/** Portrait dex numbers, for the caller's portrait pre-warm. */
export const POND_CUTSCENE_DEX_NOS = [WHISCASH.dexNo];

/**
 * What this scene asks of its cast (see `CutsceneStage.ensureLoaded`).
 *
 * One actor, the elder, who turns twice and never leaves his spot: Idle,
 * plus Walk as `setIdle`'s fallback.
 */
export function pondCutsceneAnimations(): CutsceneAnimationDecl {
    return [{ species: WHISCASH.species, animations: CUTSCENE_WALK_ANIMATIONS }];
}

/**
 * `square.pond` unlock (doc 27 §1, doc 20 §4 cast row): the second Tiny
 * Woods visit turned up an Old Rod, and the elder it belongs to wakes up.
 * Whiscash "lost his lines" — fishing lines and story lines both — and the
 * player returning one is the whole scene. One small want, one grudge
 * (Manaphy's spring, next door, "outranks" the pond), and the rod changes
 * hands. Fast: surface, three exchanges, settle back into the mud.
 */
export async function playPondUnlock(ctx: PondCutsceneContext): Promise<void> {
    const { stage, director, script } = ctx;
    const whiscash = script.as({ ...WHISCASH, name: ctx.speciesName(WHISCASH.species) });

    // The pond stirs — Whiscash surfaces where his station will stand.
    ctx.playSfx('EVT_CH01_Transition');
    await bounded(director.flashWhite(1));
    // In the pond, where his station stands: off the ground on purpose (`StageFooting`).
    const elder = await bounded(stage.spawn(WHISCASH.species, ctx.pondPoint, { facing: 'right', depth: 40, footing: 'post' }));

    if (!elder) {
        // Sprite load failed or the loop is starved — dialog-only fallback.
        const healing = healPond(ctx);
        await ctx.say([
            script.narrator('story.square.pond.unlock.narrator'),
            whiscash('story.square.pond.unlock.1'),
            whiscash('story.square.pond.unlock.2'),
            whiscash('story.square.pond.unlock.3'),
            whiscash('story.square.pond.unlock.4'),
        ]);
        await bounded(healing ?? Promise.resolve());
        stage.destroyAll();
        ctx.restoreCamera();
        return;
    }

    await bounded(director.panTo(ctx.pondPoint, 600));
    await bounded(director.emote(elder.sprite, '…'));
    await ctx.say([
        script.narrator('story.square.pond.unlock.narrator'),
        whiscash('story.square.pond.unlock.1'),
        whiscash('story.square.pond.unlock.2'),
    ]);

    // The grudge looks toward the spring next door.
    if (ctx.springPoint) {
        elder.faceToward(ctx.springPoint);
        await bounded(director.emote(elder.sprite, '💢'));
    }
    await ctx.say([whiscash('story.square.pond.unlock.3')]);

    // The rod changes hands — and the water remembers its colour.
    elder.faceToward(ctx.playerSprite);
    const healing = healPond(ctx);
    await bounded(director.emote(ctx.playerSprite, '!'));
    await ctx.say([
        whiscash('story.square.pond.unlock.4'),
        whiscash('story.square.pond.unlock.5'),
    ]);
    await bounded(healing ?? Promise.resolve());

    stage.destroyAll();
    ctx.restoreCamera();
}
