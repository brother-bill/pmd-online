import { bossStoryRewardMoney } from '@pmd-app/features/dungeon/lib/boss-story-reward';
import { dungeonLevel, getDungeonById } from '@pmd-app/shared/config/dungeon-registry';

/**
 * The Poké a boss's story reward pays in a registry dungeon: the curve at
 * that dungeon's level (`bossStoryRewardMoney`), as a run there pays it.
 */
export function bossRewardMoney(dungeonId: string): number {
    const def = getDungeonById(dungeonId);
    if (!def) throw new Error(`no registry dungeon ${dungeonId}`);
    return bossStoryRewardMoney(dungeonLevel(def.index));
}

/** A reward line as the box shows it in that dungeon: `{{money}}` filled in, written the English way. */
export function bossRewardLine(line: string, dungeonId: string): string {
    return line.replace('{{money}}', bossRewardMoney(dungeonId).toLocaleString('en'));
}
