import { inject, type Provider } from '@angular/core';

import { SceneService } from '../../../../core/services/scene/scene.service';
import { Scenes } from '../../../../shared/enums/scenes';
import { CHARIZARD_LETTER_BEAT, OVERDUE_CHARTER_BEAT } from '../../../story/lib/campaigns/act3-epilogue.campaign';
import { BOARD_BEAT_SCENES, type BoardBeatScene } from './board-beat-scenes';

/**
 * The board notices whose beats are staged on the square (doc 70 §10.1,
 * item 15, #6490): Charizard's letter, read out at the board, and the
 * OVERDUE charter, settled at Persian's bank. The board closes and runs the
 * registered scene, and the scene hands over to the square, which stages
 * its cast (owner, 2026-12-14): never an event to the square, never a
 * second path.
 */
export const SQUARE_BOARD_BEATS: readonly string[] = [CHARIZARD_LETTER_BEAT, OVERDUE_CHARTER_BEAT];

/**
 * The square's side of the handoff (`HubWorldScene.playBoardBeat`). Plays the
 * beat's staged scene while `owns()` holds and resolves true when it played
 * to its end. It records no beat: the board records it with the director.
 */
export interface SquareBoardStage {
    playBoardBeat(beat: string, owns: () => boolean): Promise<boolean>;
}

type LiveScene = Partial<SquareBoardStage> & { scene?: { key?: string } };

/** The square's stage, when the live scene is the square and can play a board beat. */
function squareStage(scenes: Pick<SceneService, 'getCurrentScene'>): SquareBoardStage | null {
    const live = scenes.getCurrentScene() as LiveScene | undefined;
    if (live?.scene?.key !== Scenes.HubWorld || typeof live.playBoardBeat !== 'function') return null;
    return live as SquareBoardStage;
}

/**
 * One notice's scene: hand the beat to the square. Playable only while the
 * board stands on the square, so a board the gate opened elsewhere shows the
 * notice without its button.
 */
export function squareBoardScene(scenes: Pick<SceneService, 'getCurrentScene'>): BoardBeatScene {
    const play = async ({ beat, owns }: Parameters<BoardBeatScene>[0]): Promise<boolean> => {
        const stage = owns() ? squareStage(scenes) : null;
        return stage ? stage.playBoardBeat(beat, owns) : false;
    };
    return Object.assign(play, { playableHere: () => squareStage(scenes) !== null });
}

/** Registers the square's board scenes (`BOARD_BEAT_SCENES`). Called in `app.config.ts`. */
export function provideSquareBoardScenes(): Provider {
    return {
        provide: BOARD_BEAT_SCENES,
        useFactory: (): ReadonlyMap<string, BoardBeatScene> => {
            const scene = squareBoardScene(inject(SceneService));
            return new Map(SQUARE_BOARD_BEATS.map(beat => [beat, scene]));
        },
    };
}
