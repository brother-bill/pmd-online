/**
 * The rules the Pit and the dojo keep to themselves, and the moves that do
 * something else to a boss, for the wiki (owner, 2026-12-28: keep them, and
 * tell players; 2026-12-29: short, and nothing another topic says already,
 * such as the Pit's turn limit). One line a rule. Every number is read from what the engine
 * runs on, and `own-rules.spec.ts` holds the rest to the code.
 *
 * Language-free, as `board-depth.ts` is: each line is a key of
 * `story.wiki.ownRules.*`, resolved by the reader in the player's language
 * and by the static site in English.
 */
import { BALANCE } from '../../../shared/config/balance.config';
import type { WikiText } from '../wiki.models';

/** A Pit run's own rules (`DungeonScene`'s `isPit` gates, `pitCopyOf`, `BALANCE.pitExp`). */
export function pitRuleLines(): readonly WikiText[] {
    return [
        { key: 'story.wiki.ownRules.pit.boosts' },
        { key: 'story.wiki.ownRules.pit.leader' },
        { key: 'story.wiki.ownRules.pit.exp' },
        { key: 'story.wiki.ownRules.pit.lasts' },
        { key: 'story.wiki.ownRules.pit.leaves' },
    ];
}

/** The mat's own rules, in a solo bout and a spar alike (`DungeonRunService.isDojo`). */
export function dojoRuleLines(): readonly WikiText[] {
    return [
        { key: 'story.wiki.ownRules.dojo.exclusive' },
        { key: 'story.wiki.ownRules.dojo.belly' },
        { key: 'story.wiki.ownRules.dojo.walkOut' },
    ];
}

/** Moves that do something else to a boss, wherever it stands (`DungeonEntity.isBoss`). */
export function bossMoveLines(): readonly WikiText[] {
    return [
        { key: 'story.wiki.ownRules.boss.thrown' },
        {
            key: 'story.wiki.ownRules.boss.curse',
            params: { share: Math.round(1 / BALANCE.curseBossMaxHpFraction) },
        },
        { key: 'story.wiki.ownRules.boss.payDay' },
    ];
}
