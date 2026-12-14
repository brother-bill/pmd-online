import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { SceneService } from '../../../../core/services/scene/scene.service';
import { Scenes } from '../../../../shared/enums/scenes';
import { CHARIZARD_LETTER_BEAT, OVERDUE_CHARTER_BEAT } from '../../../story/lib/campaigns/act3-epilogue.campaign';
import { BOARD_NOTICES } from '../../config/board-notices';
import { BOARD_BEAT_SCENES, type BoardBeatSceneContext } from './board-beat-scenes';
import { SQUARE_BOARD_BEATS, provideSquareBoardScenes } from './square-board-scenes';

/**
 * The board's side of §10.1's two notices (doc 70 item 15, #6490): the
 * scenes `provideSquareBoardScenes` registers hand the beat to the square
 * (`HubWorldScene.playBoardBeat`, whose own spec is `hub-board-beats.spec.ts`),
 * and only while the live scene IS the square.
 */
function registered(live: object | undefined) {
    TestBed.configureTestingModule({
        providers: [provideSquareBoardScenes(), { provide: SceneService, useValue: { getCurrentScene: () => live } }],
    });
    return TestBed.inject(BOARD_BEAT_SCENES);
}

const context = (beat: string, owns: () => boolean = () => true): BoardBeatSceneContext => ({
    beat, kind: beat === OVERDUE_CHARTER_BEAT ? 'pay' : 'read', owns, say: vi.fn(async () => ({})),
});

const square = (played: boolean) => ({
    scene: { key: Scenes.HubWorld },
    playBoardBeat: vi.fn(async (_beat: string, _owns: () => boolean) => played),
});

describe('provideSquareBoardScenes', () => {
    it('registers a scene for every shipped notice action, and for nothing else', () => {
        const scenes = registered(square(true));
        expect([...scenes.keys()]).toEqual([CHARIZARD_LETTER_BEAT, OVERDUE_CHARTER_BEAT]);
        expect(BOARD_NOTICES.flatMap(n => (n.action ? [n.action.beat] : []))).toEqual([...SQUARE_BOARD_BEATS]);
    });

    it.each([CHARIZARD_LETTER_BEAT, OVERDUE_CHARTER_BEAT])('hands %s to the square, which plays it', async beat => {
        const live = square(true);
        const scene = registered(live).get(beat)!;
        expect(scene.playableHere?.()).toBe(true);
        const owns = () => true;
        expect(await scene(context(beat, owns))).toBe(true);
        expect(live.playBoardBeat).toHaveBeenCalledExactlyOnceWith(beat, owns);
    });

    it("answers what the square answers: a scene cut short leaves the beat due", async () => {
        const live = square(false);
        expect(await registered(live).get(CHARIZARD_LETTER_BEAT)!(context(CHARIZARD_LETTER_BEAT))).toBe(false);
        expect(live.playBoardBeat).toHaveBeenCalledTimes(1);
    });

    it('is not playable from a board opened anywhere but the square, and plays nothing there', async () => {
        const elsewhere = { scene: { key: Scenes.DistrictSouth }, playBoardBeat: vi.fn(async () => true) };
        for (const live of [elsewhere, { scene: { key: Scenes.HubWorld } }, undefined]) {
            TestBed.resetTestingModule();
            const scene = registered(live).get(OVERDUE_CHARTER_BEAT)!;
            expect(scene.playableHere?.()).toBe(false);
            expect(await scene(context(OVERDUE_CHARTER_BEAT))).toBe(false);
        }
        expect(elsewhere.playBoardBeat).not.toHaveBeenCalled();
    });

    it('plays nothing once the board has lost its visit', async () => {
        const live = square(true);
        expect(await registered(live).get(CHARIZARD_LETTER_BEAT)!(context(CHARIZARD_LETTER_BEAT, () => false))).toBe(false);
        expect(live.playBoardBeat).not.toHaveBeenCalled();
    });
});
