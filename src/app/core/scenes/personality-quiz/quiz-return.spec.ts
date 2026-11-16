import { describe, expect, it } from 'vitest';
import { Scenes } from '../../../shared/enums/scenes';
import { NORTH_DESCRIPTOR } from '../../../features/town/scenes/district/guild-grounds-stations';
import { quizExit } from './quiz-return';

/**
 * The quiz goes back where it was opened from (owner playtest).
 *
 * Retaking the quiz at the tent on the Guild Grounds used to end in the
 * SQUARE — the scene hard-coded `Scenes.HubWorld` with no `from`, so a player
 * who walked up to Wobbuffet was put down a district away and had to walk the
 * whole north road again. The fix is a return address carried in, and these
 * are the two shapes it takes.
 */
describe('the quiz hands the player back where they came from', () => {
    it('lands in the square when nobody opened it — the first run', () => {
        // Out of the main menu there is nothing to go back to, and nothing
        // registered either: `coldStart` is what tells the scene to ADD the
        // square rather than switch to a key that is not there yet.
        expect(quizExit(null)).toEqual({ scene: Scenes.HubWorld, coldStart: true });
        expect(quizExit(undefined).coldStart).toBe(true);
    });

    it('carries the tent retake back to the Guild Grounds, at the tent', () => {
        const exit = quizExit({ scene: Scenes.DistrictNorth, spawn: Scenes.PersonalityQuiz });
        expect(exit).toEqual({
            scene: Scenes.DistrictNorth,
            from: Scenes.PersonalityQuiz,
            coldStart: false,
        });
        // And the `from` it carries is a row that map actually has — the
        // half of the round trip that lives in the descriptor. Without it the
        // arrival falls through to `spawnDefault`, which IS the old bug.
        expect(NORTH_DESCRIPTOR.spawns?.[exit.from!]).toBeTruthy();
        expect(NORTH_DESCRIPTOR.spawnFallbacks?.[exit.from!]).toBeTruthy();
    });

    it('lets an opener hand back without naming a spawn', () => {
        // A room with one door needs no spawn key; the target then resolves
        // its own default, exactly as an unlisted arrival always has.
        expect(quizExit({ scene: Scenes.DistrictNorth })).toEqual({
            scene: Scenes.DistrictNorth,
            from: undefined,
            coldStart: false,
        });
    });
});
