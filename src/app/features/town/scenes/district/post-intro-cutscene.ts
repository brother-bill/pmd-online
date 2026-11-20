import { bounded } from '../../../../core/scenes/base/camera-fade';
import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryScript } from '../../../story/lib/story-script';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

/**
 * `square.post-intro` (doc 24 §5, CS-10 of the cutscene staging audit
 * 2026-11-20): the first time the player steps up to the Trade Post counter
 * on the Landing, Pelipper reads them postal regulation 7-C.
 *
 * Played inside `DistrictScene.runStoryScene`, so the walker is held and the
 * camera is the scene's. Nobody is staged: Pelipper is the counter's own
 * keeper, who stands where the station puts him. The camera pans to the
 * counter, the narrator sets it, a letter lands on the counter (the mail
 * sound) and an "!" pops over Pelipper, and he talks. Then the camera goes
 * back to the walker and follows again BEFORE the scene returns, so the
 * Trade Post dialog that opens after it never opens over a camera still on
 * its way home.
 *
 * Under reduced motion both pans are cuts. With no keeper sprite (a sprite
 * that failed to load) the lines still play, over the counter, with no glyph.
 */

export const POST_INTRO_CAST = {
    pelipper: { species: 'Pelipper', dexNo: 279 },
} as const;

/** Portrait dex numbers, for `runStoryScene`'s pre-warm. */
export const POST_INTRO_DEX_NOS: readonly number[] = [POST_INTRO_CAST.pelipper.dexNo];

/**
 * The mail sound: a letter set down on the counter. A STAND-IN, like the
 * café kitchen's (`kitchen-sfx.config.ts`): the PMDO rip under
 * `sound/battle/` has no mail cue, so this is its item-placed one-shot
 * (checked with a HEAD request on 2026-11-20, already in
 * `public/asset-attribution/audio.json`). A swap is this one line.
 */
export const POST_INTRO_SFX = 'EVT_CH02_Item_Place';

/** The counter pan, each way (ms). */
const POST_INTRO_PAN_MS = 600;

/** The scene's lines, in order: the narrator's, then Pelipper's. */
export const POST_INTRO_LINES = {
    narrator: 'story.square.post.intro.1',
    pelipper: [
        'story.square.post.intro.2',
        'story.square.post.intro.3',
        'story.square.post.intro.4',
        'story.square.post.intro.5',
    ],
} as const;

/** What the scene needs from the Landing. */
export interface PostIntroContext {
    director: {
        panTo(point: StagePoint, durationMs?: number): Promise<void>;
        emote(target: { x: number; y: number; displayHeight?: number }, glyph: string, holdMs?: number): Promise<void>;
    };
    /** Keyed line pipeline, cast params pre-injected (doc 14 §3). */
    script: StoryScript;
    /** Species display name through i18n (doc 13 §14 rule 5). */
    speciesName(species: string): string;
    /** Show dialogue boxes and block until the last line is advanced. */
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** The counter's spot on the live map, or null. */
    counter: StagePoint | null;
    /** Pelipper's live sprite at the counter, or null when it is not up. */
    keeper: { x: number; y: number; displayHeight?: number; visible?: boolean; active?: boolean } | null;
    /** The walker, for the camera's way home. */
    playerSprite: StagePoint;
    reducedMotion(): boolean;
    playSfx(key: string): void;
    /** Re-follow the walker. */
    restoreCamera(): void;
}

/** Pelipper's introduction at the Trade Post counter. Resolves true once its last line is read. */
export async function playPostIntro(ctx: PostIntroContext): Promise<boolean> {
    const { director, script } = ctx;
    const pelipper = script.as({
        ...POST_INTRO_CAST.pelipper,
        name: ctx.speciesName(POST_INTRO_CAST.pelipper.species),
    });
    const panMs = ctx.reducedMotion() ? 0 : POST_INTRO_PAN_MS;
    const keeper = ctx.keeper && ctx.keeper.visible !== false && ctx.keeper.active !== false ? ctx.keeper : null;
    const counter = keeper ? { x: keeper.x, y: keeper.y } : ctx.counter;
    try {
        if (counter) await bounded(director.panTo(counter, panMs));
        await ctx.say([script.narrator(POST_INTRO_LINES.narrator)]);
        ctx.playSfx(POST_INTRO_SFX);
        if (keeper) await bounded(director.emote(keeper, '!'));
        await ctx.say(POST_INTRO_LINES.pelipper.map(key => pelipper(key)));
        return true;
    } finally {
        // Home to the walker, then follow: the camera is back where the
        // player left it before the Trade Post dialog opens.
        if (counter) await bounded(director.panTo(ctx.playerSprite, panMs));
        ctx.restoreCamera();
    }
}
