import { InjectionToken } from '@angular/core';

import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { BOARD_NOTICES, type NoticeAction, type NoticeDef } from '../../config/board-notices';

/**
 * What a board notice's beat may do once the board has handed itself over
 * (doc 70 item 15, #6490). The board has closed by then, and every call is
 * guarded by the visit that opened it: `owns()` goes false the moment the
 * scene, the save or the account changes, and a story box `say` opened is
 * closed by the board's handoff when that happens.
 */
export interface BoardBeatSceneContext {
    /** The beat the notice names. */
    readonly beat: string;
    /** `read` or `pay` (`NoticeAction`). A `pay` scene takes the fee itself. */
    readonly kind: NoticeAction['kind'];
    /** Whether the board's visit still owns the scene, save and account. */
    readonly owns: () => boolean;
    /**
     * Open one story box over the scene and wait for it. Resolves with the
     * choices made, or null when the visit was lost (the box is closed for
     * you) or another dialog was already up.
     */
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult | null>;
}

/**
 * A beat's scene as the board plays it. Resolves true when the beat
 * HAPPENED (read to its end, the fee paid): the board then records it with
 * the director. False leaves the beat due, so the notice stays up.
 *
 * `playableHere`, when present, says whether the scene can play from where
 * the board was opened (a scene staged on the square cannot play from a
 * board the gate opened elsewhere). False shows the notice without its
 * button. Absent: it can play anywhere.
 */
export type BoardBeatScene = ((context: BoardBeatSceneContext) => Promise<boolean>) & {
    readonly playableHere?: () => boolean;
};

/**
 * The scenes a notice's button can hand the board to, by beat id. Empty by
 * default; the shipped scenes are registered by `provideSquareBoardScenes()`
 * (`square-board-scenes.ts`, called in `app.config.ts`). A notice whose beat
 * has no scene here shows no button.
 *
 * The board plays the beat HERE, never by an event to the square (owner,
 * 2026-12-14, #6490). A beat that needs a staged cast (a walk to a counter,
 * a square scene) hands over to the square from its registered scene.
 */
export const BOARD_BEAT_SCENES = new InjectionToken<ReadonlyMap<string, BoardBeatScene>>('BOARD_BEAT_SCENES', {
    providedIn: 'root',
    factory: () => new Map(),
});

/**
 * The notices the board filters (`availableNotices`): the shipped
 * `BOARD_NOTICES`. A seam for specs, which pin the action on a fixture row
 * no shipped notice carries.
 */
export const BOARD_NOTICE_ROWS = new InjectionToken<readonly NoticeDef[]>('BOARD_NOTICE_ROWS', {
    providedIn: 'root',
    factory: () => BOARD_NOTICES,
});
