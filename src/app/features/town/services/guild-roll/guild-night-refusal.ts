import { GUILD_ERROR_CODES, type GuildNightBoard } from '@singularity/pmd-contracts';
import { daysUntil, timeWords } from '../../lib/guild-night/guild-night';
import { GUILD_OUTCOME_KEYS, type GuildOutcome } from './guild-roll.model';

type Translate = (key: string, params?: Record<string, string>) => string;

/** Why the night cannot be changed now, and when it can; null when it can be. */
export function nightWaitText(board: GuildNightBoard | null, now: Date, locale: string, t: Translate): string | null {
    if (!board?.changeAvailableAt) return null;
    const at = new Date(board.changeAvailableAt);
    if (!(at.getTime() > now.getTime())) return null;
    // The wait is a day (`GUILD_NIGHT.changeWaitHours`), so it ends today or tomorrow.
    const when = t(daysUntil(at, now) === 0 ? 'story.guild_roll.night.wait-today' : 'story.guild_roll.night.wait-tomorrow', { time: timeWords(at, locale) });
    return t('story.guild_roll.night.wait', { when });
}

/** What a refused night call says, `board` being the night as it was read again since. */
export function nightRefusalText(outcome: Exclude<GuildOutcome, 'ok'>, board: GuildNightBoard | null, now: Date, locale: string, t: Translate): string {
    if (outcome === GUILD_ERROR_CODES.nightChanged && board?.next === null) return t('story.guild_roll.night.stopped');
    if (outcome === GUILD_ERROR_CODES.nightChangeWait) return nightWaitText(board, now, locale, t) ?? t(GUILD_OUTCOME_KEYS[outcome]);
    return t(GUILD_OUTCOME_KEYS[outcome]);
}
