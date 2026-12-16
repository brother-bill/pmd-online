import { bounded } from '../../../../core/scenes/base/camera-fade';
import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryScript } from '../../../story/lib/story-script';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

/**
 * `square.post-intro` (doc 24 §5, CS-10 of the cutscene staging audit
 * 2026-11-20; re-staged by doc 87 §4, G-5): the first time the player steps
 * up to either window of the Pelipper Post Office's counter, the postmaster
 * reads them postal regulation 7-C, and the sorter gets a word in.
 *
 * Played inside `DistrictScene.runStoryScene`, so the walker is held and the
 * camera is the scene's. Nobody is staged: both Pelipper are the counter's
 * own keepers, who stand where the stations put them. The camera pans to the
 * postmaster, the narrator sets the room, a letter lands on the counter (the
 * mail sound) and an "!" pops over the postmaster, and he talks; then the
 * sorter says his one line. Then the camera goes back to the walker and
 * follows again BEFORE the scene returns, so the Trade Post dialog that
 * opens after it never opens over a camera still on its way home.
 *
 * Under reduced motion both pans are cuts. With no postmaster sprite (a
 * sprite that failed to load) the lines still play, over his window, with
 * no glyph.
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

/** The scene's lines, in order: the narrator's, the postmaster's, then the sorter's one. */
export const POST_INTRO_LINES = {
    narrator: 'story.square.post.intro.1',
    pelipper: [
        'story.square.post.intro.2',
        'story.square.post.intro.3',
        'story.square.post.intro.4',
        'story.square.post.intro.5',
    ],
    sorter: 'story.square.post.intro.sorter',
} as const;

/** What the scene needs from the post office. */
export interface PostIntroContext {
    director: {
        panTo(point: StagePoint, durationMs?: number): Promise<void>;
        emote(target: { x: number; y: number; displayHeight?: number }, glyph: string, holdMs?: number): Promise<void>;
    };
    /** Keyed line pipeline, cast params pre-injected (doc 14 §3). */
    script: StoryScript;
    /**
     * Each bird's name in the story box: both are Pelipper, so the box says
     * which one talks (`POST_OFFICE_SPEAKER_KEYS`).
     */
    names: { postmaster: string; sorter: string };
    /** Show dialogue boxes and block until the last line is advanced. */
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** The postmaster's window on the live map, or null. */
    counter: StagePoint | null;
    /** The postmaster's live sprite at his window, or null when it is not up. */
    keeper: { x: number; y: number; displayHeight?: number; visible?: boolean; active?: boolean } | null;
    /** The walker, for the camera's way home. */
    playerSprite: StagePoint;
    reducedMotion(): boolean;
    playSfx(key: string): void;
    /** Re-follow the walker. */
    restoreCamera(): void;
}

/** Pelipper's introduction at the post office's counter. Resolves true once its last line is read. */
export async function playPostIntro(ctx: PostIntroContext): Promise<boolean> {
    const { director, script } = ctx;
    const pelipper = script.as({ ...POST_INTRO_CAST.pelipper, name: ctx.names.postmaster });
    const sorter = script.as({ ...POST_INTRO_CAST.pelipper, name: ctx.names.sorter });
    const panMs = ctx.reducedMotion() ? 0 : POST_INTRO_PAN_MS;
    const keeper = ctx.keeper && ctx.keeper.visible !== false && ctx.keeper.active !== false ? ctx.keeper : null;
    const counter = keeper ? { x: keeper.x, y: keeper.y } : ctx.counter;
    try {
        if (counter) await bounded(director.panTo(counter, panMs));
        await ctx.say([script.narrator(POST_INTRO_LINES.narrator)]);
        ctx.playSfx(POST_INTRO_SFX);
        if (keeper) await bounded(director.emote(keeper, '!'));
        await ctx.say([...POST_INTRO_LINES.pelipper.map(key => pelipper(key)), sorter(POST_INTRO_LINES.sorter)]);
        return true;
    } finally {
        // Home to the walker, then follow: the camera is back where the
        // player left it before the Trade Post dialog opens.
        if (counter) await bounded(director.panTo(ctx.playerSprite, panMs));
        ctx.restoreCamera();
    }
}
