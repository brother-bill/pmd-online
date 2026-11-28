import { describe, expect, it } from 'vitest';
import { bossLevel, dungeonLevel, enemyLevelForFloor, getDungeonById } from '../../../../../shared/config/dungeon-registry';
import { storyDescentFor } from '../../../../story/config/story-descents.config';
import type { StoryDescentDef } from '../../../../story/config/story-descents.config';
import { dungeonRow, type GateRowContext } from './gate-rows';

/**
 * A row's levels while a story descent applies (R59): Apple Woods is #91,
 * Lv. 89 at full depth, and the story's run of it is a 20-floor descent at
 * Lv. 51. The row read the registry's numbers, so a player out of Act 3 was
 * told to come back 40 levels later for a run that is five levels up.
 */
function ctx(descent: StoryDescentDef | null): GateRowContext {
    return {
        t: key => key,
        isUnlocked: () => true,
        isCleared: () => false,
        isRegionArrived: () => true,
        whyDungeonLocked: () => null,
        whyRegionLocked: () => null,
        whyThreadLocked: () => null,
        missionCount: () => 0,
        isExpanded: (_, open) => open,
        storyDescent: () => descent,
    };
}

describe('dungeonRow and a story descent (R59)', () => {
    const apple = getDungeonById('apple-woods')!;
    const descent = storyDescentFor('apple-woods', 'act4.calyrex')!;

    it("states the descent's level band, ramped over the descent's own floors", () => {
        const row = dungeonRow(ctx(descent), apple, 0);
        const dl = dungeonLevel(descent.levelIndex);
        expect(row.recommendedLevel).toBe(dl);
        expect(row.levelMin).toBe(dl);
        expect(row.levelMax).toBe(enemyLevelForFloor(dl, descent.floors - 1, descent.floors - 1));
        expect(row.bossLv).toBe(bossLevel(dl));
        expect(row.recommendedLevel).toBeLessThan(dungeonLevel(apple.index));
    });

    it('keeps the full depth numbers in free play', () => {
        const row = dungeonRow(ctx(null), apple, 0);
        expect(row.recommendedLevel).toBe(dungeonLevel(apple.index));
        expect(row.levelMax).toBe(enemyLevelForFloor(dungeonLevel(apple.index), apple.floors, apple.floors));
        expect(row.bossLv).toBe(bossLevel(dungeonLevel(apple.index)));
    });
});
