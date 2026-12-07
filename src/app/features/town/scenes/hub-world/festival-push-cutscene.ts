import type { CutsceneAnimationDecl, CutsceneStage, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS, SLEEP_POSE_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import { JIRACHI, JIRACHI_STAGE, stageMark } from './jirachi-week-cutscene';

/**
 * The square's Lantern Festival push (#5705), staged: while Jirachi's Week
 * day 4 is due, Jirachi says from the stone that the festival is tonight
 * (`festival-push.ts` decides when). Its own module, which the square
 * `import()`s only on an entry that pushes, so none of it is on the boot
 * path (`scripts/boot-js.mjs`).
 */

/** Jirachi's line from the stone while day 4 is due, said awake for the push. */
export const FESTIVAL_PUSH_LINE = 'story.act2.jirachi.stone.festival';

/** The camera's way to the stone and back (ms); a cut under reduced motion. */
export const FESTIVAL_PUSH_PAN_MS = 600;

/** Portrait dex numbers, for `runStoryScene`'s pre-warm. */
export const FESTIVAL_PUSH_DEX_NOS: readonly number[] = [JIRACHI.dexNo];

/** What the push stages: Jirachi alone, asleep and awake. */
export const FESTIVAL_PUSH_ANIMATIONS: CutsceneAnimationDecl = [
    { species: JIRACHI.species, animations: [...CUTSCENE_WALK_ANIMATIONS, ...SLEEP_POSE_ANIMATIONS] },
];

/** What the push needs from the square. */
export interface FestivalPushContext {
    stage: Pick<CutsceneStage, 'spawn'>;
    director: {
        panTo(point: StagePoint, durationMs?: number): Promise<void>;
        emote(target: { x: number; y: number; displayHeight?: number }, glyph: string, holdMs?: number, color?: string): Promise<void>;
    };
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** Jirachi's spot on the crossroads stone (`SquareLayout.jirachiStone`). */
    stone(): StagePoint;
    /** The walker, where the camera goes home to. */
    playerSprite: StagePoint;
    reducedMotion(): boolean;
    /** Re-follow the walker. */
    restoreCamera(): void;
}

/**
 * Day 4 is due and unplayed: the camera goes to the stone, Jirachi stirs
 * where the sleeper lay, says the festival is tonight, and dozes off again;
 * then the camera goes home to the walker. No fade and no cast but Jirachi:
 * a pop-up in the middle of the square, not a scene. Played inside
 * `runStoryScene`, which hides the sleeper while its staged twin talks.
 * Under reduced motion both pans are cuts.
 */
export async function playFestivalPush(ctx: FestivalPushContext): Promise<void> {
    const stone = ctx.stone();
    const panMs = ctx.reducedMotion() ? 0 : FESTIVAL_PUSH_PAN_MS;
    const jirachiSays = ctx.script.as({ ...JIRACHI, name: ctx.speciesName(JIRACHI.species) });
    try {
        await bounded(ctx.director.panTo(stageMark(stone, JIRACHI_STAGE.camera), panMs));
        const jirachi = await ctx.stage.spawn(JIRACHI.species, { ...stone }, { facing: 'down', depth: 40, footing: 'air' });
        jirachi?.driver.setAsleep(false);
        if (jirachi) await bounded(ctx.director.emote(jirachi.sprite, '!'));
        await ctx.say([jirachiSays(FESTIVAL_PUSH_LINE)]);
        if (jirachi) {
            jirachi.driver.setAsleep(true);
            await bounded(ctx.director.emote(jirachi.sprite, 'z', 700, '#e8ecff'));
        }
    } finally {
        await bounded(ctx.director.panTo(ctx.playerSprite, panMs));
        ctx.restoreCamera();
    }
}
