import { Scenes } from '../../../../shared/enums/scenes';

/**
 * Where the personality quiz hands the player back to.
 *
 * The quiz is opened from two places that want two different answers — the
 * main menu's first run, which has nowhere to go back to, and the tent on the
 * Guild Grounds, where a retake has to end AT the tent (owner playtest: a
 * retake dropped the player at the bottom of the square). So the opener
 * passes a return address in, the same idiom `ClubScene` already uses for its
 * `from`, and the quiz obeys it instead of knowing one destination.
 *
 * Kept free of Phaser and Angular so a spec can ask the question without
 * dragging the scene's whole service graph into a jsdom worker — the same
 * reason `guild-grounds-stations.ts` is its own module.
 */
export interface QuizReturn {
    /** Scene key to hand back to. */
    scene: string;
    /**
     * The `from` value that scene resolves its spawn through — its
     * descriptor's `spawns` table (`district-descriptor.ts`). The opener
     * names it, so one room can have more than one door onto a map.
     */
    spawn?: string;
}

/** Scene data: the quiz's return address, when it has one. */
export interface PersonalityQuizSceneData {
    /** Omitted by the first-run flow out of the main menu. */
    returnTo?: QuizReturn;
}

/** The quiz's exit, as data. */
export interface QuizExit {
    scene: string;
    /** Arrival key for the target's spawn table; absent for a cold start. */
    from?: string;
    /**
     * Nobody opened the quiz, so nothing is registered to go back TO: the
     * square has to be ADDED rather than switched to. That is the one
     * difference between the two exits, and it is why this is a flag rather
     * than a scene key the caller can treat uniformly.
     */
    coldStart: boolean;
}

/** Resolve the quiz's exit from the payload it was opened with. */
export function quizExit(returnTo: QuizReturn | null | undefined): QuizExit {
    if (!returnTo) return { scene: Scenes.HubWorld, coldStart: true };
    return { scene: returnTo.scene, from: returnTo.spawn, coldStart: false };
}
