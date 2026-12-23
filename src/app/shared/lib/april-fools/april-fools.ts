import type { Translate } from '../log-line/log-line';

/**
 * April Fools' Day: the lines that read differently on April 1 (doc 99).
 *
 * Text and visuals only. A swap happens where a line is DRAWN, on the i18n
 * key, so the log, a seeded run, a replay and the party protocol all carry
 * the ordinary key and nothing outside the screen knows what day it is. The
 * words around a swapped key (its tone, whether it is read aloud) still come
 * from the ordinary one.
 *
 * A new joke is a row here, its own key in every pack, and a row in doc 99.
 */
export const APRIL_FOOLS_KEYS: ReadonlyMap<string, string> = new Map([
    ['dungeon.log.floor.reinforcement', 'dungeon.log.floor.reinforcement-april-fools'],
]);

/** True on April 1, given a game day key (`GAME_CLOCK.gameDay()`). */
export function isAprilFools(gameDay: string): boolean {
    return gameDay.endsWith('-04-01');
}

/** `translate`, with the day's jokes in it: itself on every day but April 1. */
export function aprilFoolsTranslate(translate: Translate, gameDay: string): Translate {
    if (!isAprilFools(gameDay)) return translate;
    return (key, params) => translate(APRIL_FOOLS_KEYS.get(key) ?? key, params);
}
