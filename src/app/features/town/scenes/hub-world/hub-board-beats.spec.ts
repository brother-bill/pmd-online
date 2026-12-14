import { describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import { ACT3_NORTH_DEX_NOS, ALAKAZAM_CHARTER_CHOICE } from './act3-north-cutscenes';
import { fakeStoryDirector } from '../../../../../testing/fake-story-director';
import { CHARIZARD_LETTER_BEAT, OVERDUE_CHARTER_BEAT } from '../../../story/lib/campaigns/act3-epilogue.campaign';

/**
 * §10.1's letter and charter, played from their board notices (doc 70 item
 * 15, #6490). The board closes and its registered scene hands the beat to
 * the square (`square-board-scenes.ts`), which stages the same scenes a
 * square entry used to push: the letter at the board, the charter at
 * Persian's bank. The square records the charter's answer, as it always
 * did, and never the beat: the board records that with the director.
 *
 * The staged scene is stubbed (`playAct2Square`): its staging and lines are
 * `act3-epilogue-cutscene.spec.ts`'s. Driven through the prototype on a
 * stand-in, as `hub-story-moments.spec.ts` does; a real HubWorldScene needs
 * a Phaser game.
 */
function makeSquare(options: { money?: number; answer?: 'pay' | 'leave' | undefined; dragon?: string; active?: boolean } = {}) {
    const director = fakeStoryDirector({ held: ['act3.complete'] });
    const scored: (string | null)[] = [];
    const choices = new Map<string, string>(options.dragon ? [['north-dragon', options.dragon]] : []);
    const live = { active: options.active ?? true };
    const storyState = {
        getChoice: vi.fn(async (id: string) => choices.get(id) ?? null),
        setChoice: vi.fn(async (id: string, value: string) => void choices.set(id, value)),
        hasBeat: async (beat: string) => director.beats.has(beat),
        markBeat: vi.fn(async () => undefined),
    };
    const save = {
        getProfile: vi.fn(async () => ({ money: options.money ?? 0 })),
        spendMoney: vi.fn(async () => true),
    };
    const playAct2Square = vi.fn(async (_cast: unknown, _play: unknown, _script: unknown, _dexNos: readonly number[]) => {
        scored.push(Reflect.get(scene, 'beatInPlay') as string | null);
        return options.answer;
    });
    const scene: HubWorldScene = Object.assign(Object.create(HubWorldScene.prototype), {
        scene: { isActive: () => live.active },
        player: { sprite: { x: 0, y: 0 } },
        cutsceneActive: false,
        buildStoryScript: async () => ({ cast: { hero: { dexNo: 4 }, partner: { dexNo: 7 } } }),
        storyDirector: director,
        storyState,
        save,
        playAct2Square,
    }) as HubWorldScene;
    return { scene, director, scored, choices, live, storyState, save, playAct2Square };
}

describe('HubWorldScene.playBoardBeat — the board hands §10.1 to the square', () => {
    it("plays Charizard's letter at the board, scored as its beat, and leaves recording it to the board", async () => {
        const { scene, director, scored, choices, storyState, playAct2Square } = makeSquare({ dragon: 'zekrom' });
        expect(await scene.playBoardBeat(CHARIZARD_LETTER_BEAT, () => true)).toBe(true);
        expect(playAct2Square).toHaveBeenCalledExactlyOnceWith(null, expect.any(Function), expect.anything(), ACT3_NORTH_DEX_NOS);
        expect(scored).toEqual([CHARIZARD_LETTER_BEAT]);
        // The P.S. reads `north-dragon`; nothing new is chosen.
        expect(storyState.setChoice).not.toHaveBeenCalled();
        expect(choices.get('north-dragon')).toBe('zekrom');
        expect(storyState.markBeat).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled();
    });

    it.each([
        { answer: 'pay' as const, money: 1500, recorded: 'pay' },
        { answer: 'leave' as const, money: 1500, recorded: 'leave' },
        { answer: undefined, money: 10, recorded: 'leave' },
    ])("settles the charter at Persian's bank and records $recorded ($money Poké)", async ({ answer, money, recorded }) => {
        const { scene, director, scored, storyState, save, playAct2Square } = makeSquare({ answer, money });
        expect(await scene.playBoardBeat(OVERDUE_CHARTER_BEAT, () => true)).toBe(true);
        expect(playAct2Square).toHaveBeenCalledTimes(1);
        expect(scored).toEqual([OVERDUE_CHARTER_BEAT]);
        expect(storyState.setChoice).toHaveBeenCalledExactlyOnceWith(ALAKAZAM_CHARTER_CHOICE.id, recorded);
        // The fee is the scene's to take, through its own `charge`; the square takes nothing itself.
        expect(save.spendMoney).not.toHaveBeenCalled();
        expect(storyState.markBeat).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled();
    });

    it('records nothing and says so when the visit is lost during the scene', async () => {
        let owned = true;
        const { scene, storyState, playAct2Square } = makeSquare({ answer: 'pay', money: 1500 });
        playAct2Square.mockImplementation(async () => {
            owned = false;
            return undefined;
        });
        expect(await scene.playBoardBeat(OVERDUE_CHARTER_BEAT, () => owned)).toBe(false);
        expect(storyState.setChoice).not.toHaveBeenCalled();
    });

    it('plays nothing over a cutscene, off the square, for a lost visit or for a beat that is not a notice', async () => {
        const busy = makeSquare();
        Reflect.set(busy.scene, 'cutsceneActive', true);
        expect(await busy.scene.playBoardBeat(CHARIZARD_LETTER_BEAT, () => true)).toBe(false);
        const asleep = makeSquare({ active: false });
        expect(await asleep.scene.playBoardBeat(CHARIZARD_LETTER_BEAT, () => true)).toBe(false);
        const lost = makeSquare();
        expect(await lost.scene.playBoardBeat(CHARIZARD_LETTER_BEAT, () => false)).toBe(false);
        const other = makeSquare();
        expect(await other.scene.playBoardBeat('act4.two-seats', () => true)).toBe(false);
        for (const { playAct2Square } of [busy, asleep, lost, other]) expect(playAct2Square).not.toHaveBeenCalled();
    });
});
