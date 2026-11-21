// stage-audit: features/town/scenes/hub-world/chat-intro-cutscene.spec.ts
import { bounded } from '../../../../core/scenes/base/camera-fade';
import { stageDirection, type StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { Direction8 } from '../../../../shared/types/grid';
import type { StoryScript } from '../../../story/lib/story-script';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

/**
 * `square.chat-intro` (doc 23 §7; audit row 22 of the cutscene staging audit
 * 2026-11-20): once, the Guildmaster hands the team its Quick Chat words.
 *
 * Played inside `HubWorldScene.runStoryScene`, so the walker is held and the
 * camera is the scene's. Nobody is staged: Ampharos is the desk's own
 * keeper, who stands where the station puts him, as Pelipper does for
 * `square.post-intro` (CS-10, `post-intro-cutscene.ts`). The camera pans to
 * him, the hero turns to face him, the badge sound plays and an "!" pops
 * over him, and he says his line. Then the camera goes back to the walker
 * and follows again before the scene returns.
 *
 * Under reduced motion both pans are cuts. With no keeper sprite (a sprite
 * that failed to load) the line still plays, over the desk, with no glyph;
 * with no desk on the map it plays where the walker stands.
 *
 * The beat is recorded by the desk (`HubWorldScene.openGuildStation`), once,
 * after this resolves.
 */

export const CHAT_INTRO_CAST = {
    ampharos: { species: 'Ampharos', dexNo: 181 },
} as const;

/** Portrait dex numbers, for `runStoryScene`'s pre-warm. */
export const CHAT_INTRO_DEX_NOS: readonly number[] = [CHAT_INTRO_CAST.ampharos.dexNo];

/**
 * The badge sound: the same cue the induction plays when Ampharos hands over
 * the team's guild badge (`guild-induction-cutscene.ts`, "Badge + board
 * pointer"), so the chat badge sounds like the badge before it.
 */
export const CHAT_INTRO_SFX = 'DUN_Money';

/** Ampharos's one line (the text the desk always said). */
export const CHAT_INTRO_LINE = 'story.square.chat.badge';

/** The desk pan, each way (ms). */
export const CHAT_INTRO_PAN_MS = 600;

/** What the scene needs from the square. */
export interface ChatIntroContext {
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
    /** The guild desk's spot on the live map, or null. */
    desk: StagePoint | null;
    /** Ampharos's live sprite at the desk, or null when it is not up. */
    keeper: { x: number; y: number; displayHeight?: number; visible?: boolean; active?: boolean } | null;
    /** The walker, for the hero's turn and the camera's way home. */
    playerSprite: StagePoint;
    /** Turn the walker (`HubWorldPlayer.face`). */
    facePlayer(direction: Direction8): void;
    reducedMotion(): boolean;
    playSfx(key: string): void;
    /** Re-follow the walker. */
    restoreCamera(): void;
}

/** Ampharos hands over the Quick Chat badge at the guild desk. */
export async function playChatIntro(ctx: ChatIntroContext): Promise<void> {
    const { director, script } = ctx;
    const ampharos = script.as({
        ...CHAT_INTRO_CAST.ampharos,
        name: ctx.speciesName(CHAT_INTRO_CAST.ampharos.species),
    });
    const panMs = ctx.reducedMotion() ? 0 : CHAT_INTRO_PAN_MS;
    const keeper = ctx.keeper && ctx.keeper.visible !== false && ctx.keeper.active !== false ? ctx.keeper : null;
    const desk = keeper ? { x: keeper.x, y: keeper.y } : ctx.desk;
    try {
        if (desk) {
            await bounded(director.panTo(desk, panMs));
            const walker = ctx.playerSprite;
            ctx.facePlayer(stageDirection(desk.x - walker.x, desk.y - walker.y));
        }
        ctx.playSfx(CHAT_INTRO_SFX);
        if (keeper) await bounded(director.emote(keeper, '!'));
        await ctx.say([ampharos(CHAT_INTRO_LINE)]);
    } finally {
        // Home to the walker, then follow.
        if (desk) await bounded(director.panTo(ctx.playerSprite, panMs));
        ctx.restoreCamera();
    }
}
