import { BALANCE } from '../../config/balance.config';
import { isRecord } from '../util/is-record';

/**
 * `GET /api/pmd/population` (#3524), as the client reads it. The wire is
 * `{ online, inTown, totalPlayers, totalTrainers, at }` (api-time's
 * `PopulationResponseSchema`, `population.contract.ts`); this keeps the two
 * a player is shown. The wire names stay; the words a player reads do not
 * say "trainers", because a player is a Pokémon (owner, 2026-11-03).
 *
 * - `rescueTeams` (`totalTrainers`): accounts with a cloud save, plus
 *   installs that saved and never signed in (`/api/pmd/installs`).
 * - `online`: tabs that sent a heartbeat in the last 90 s, or null when
 *   api-time could not count them.
 *
 * `inTown` (seats held in Zosma) is not read: the Zosma row, where these
 * counts are shown, already says "Zosma 23/50".
 */
export interface Population {
    rescueTeams: number;
    online: number | null;
}

function count(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** The body, or null when it is not one: the counts are then left off rather than guessed at. */
export function parsePopulation(body: unknown): Population | null {
    if (!isRecord(body)) return null;
    const rescueTeams = count(body['totalTrainers']);
    if (rescueTeams === null) return null;
    return { rescueTeams, online: count(body['online']) };
}

/** Every key the counts use, spelled out so the i18n key check sees them. */
export const POPULATION_KEYS = {
    rescueTeamsOne: 'population.rescueTeams.one',
    rescueTeamsOther: 'population.rescueTeams.other',
    playersOnlineOne: 'population.playersOnline.one',
    playersOnlineOther: 'population.playersOnline.other',
    online: 'population.online',
} as const;

/** Between the parts, as the title's legal line has it. */
export const POPULATION_SEPARATOR = ' · ';

export type Translate = (key: string, params?: Record<string, string>) => string;

function formatCount(n: number, lang: string): string {
    try {
        return new Intl.NumberFormat(lang || 'en-US').format(n);
    } catch {
        return new Intl.NumberFormat('en-US').format(n);
    }
}

function isOne(n: number, lang: string): boolean {
    try {
        return new Intl.PluralRules(lang || 'en-US').select(n) === 'one';
    } catch {
        return n === 1;
    }
}

/** One count, in the plural the language picks for it. */
function counted(n: number, one: string, other: string, t: Translate, lang: string): string {
    return t(isOne(n, lang) ? one : other, { count: formatCount(n, lang) });
}

/** The online count when it is shown at all (see `populationStats`), else null. */
function shownOnline(population: Population | null): number | null {
    const online = population?.online ?? null;
    return online !== null && online >= BALANCE.presence.liveCountShownFrom ? online : null;
}

/**
 * The two stats, each its own phrase: "1,234 rescue teams" and "37 players
 * online". The Zosma row shows them as two items; the title joins them.
 *
 * A live count under `BALANCE.presence.liveCountShownFrom` is left out: "1
 * player online" mostly tells a player they are alone, and a count that
 * small is close to naming who is on. A count api-time could not take
 * (null) is left out the same way. Empty when there is nothing to show.
 */
export function populationStats(population: Population | null, t: Translate, lang: string): string[] {
    if (!population) return [];
    const stats = [
        counted(population.rescueTeams, POPULATION_KEYS.rescueTeamsOne, POPULATION_KEYS.rescueTeamsOther, t, lang),
    ];
    const online = shownOnline(population);
    if (online !== null) {
        stats.push(counted(online, POPULATION_KEYS.playersOnlineOne, POPULATION_KEYS.playersOnlineOther, t, lang));
    }
    return stats;
}

/**
 * "37 online", the square's arrival badge (`HubOnlineBadgeComponent`): the
 * live count alone, under the same floor. Empty when it is not shown.
 */
export function onlineBadgeText(population: Population | null, t: Translate, lang: string): string {
    const online = shownOnline(population);
    return online === null ? '' : t(POPULATION_KEYS.online, { count: formatCount(online, lang) });
}

/** "1,234 rescue teams · 37 players online", on one line (the title's footer). */
export function populationLine(population: Population | null, t: Translate, lang: string): string {
    return populationStats(population, t, lang).join(POPULATION_SEPARATOR);
}
