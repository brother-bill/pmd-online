import { PopulationResponseSchema } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';

/**
 * `GET /api/pmd/population` (#3524), as the client reads it. The wire is
 * `{ online, inTown, totalPlayers, totalTrainers, at }` (api-time's
 * `PopulationResponseSchema` in `@singularity/pmd-contracts`, which
 * `parsePopulation` reads it with); this keeps the two a player is shown. The wire names stay; the words a player reads do not
 * say "trainers", because a player is a Pokémon (owner, 2026-11-03).
 *
 * - `rescueTeams` (`totalTrainers`): accounts with a cloud save, plus
 *   installs that saved and never signed in (`/api/pmd/installs`).
 * - `online`: tabs that sent a heartbeat in the last 90 s, or null when
 *   api-time could not count them. That is everyone with the game open past
 *   the title, solo players included, so a player reads it as "37 playing
 *   now", never "online" (owner 2026-12-02: players expected to SEE the
 *   people "online", and every multiplayer room is opt-in). Each count line
 *   comes with a hint on how to meet anyone (`POPULATION_KEYS.badgeHint`,
 *   `soloHint`).
 *
 * - `playedToday`: distinct tabs that sent a heartbeat since the game day
 *   began (02:00 America/New_York), or null when api-time could not count
 *   them; absent from a server older than the field. Shown to nobody: only
 *   the sky of wells reads it (`BossFloor.skyPulses`, doc 13 §9: "one for
 *   each answerer who played today"). The badge, the Zosma row and the
 *   title keep reading `online`.
 *
 * `inTown` (seats held in Zosma) is not read: the Zosma row, where these
 * counts are shown, already says "In Zosma: 23 of 50" for the world itself.
 */
export interface Population {
    rescueTeams: number;
    online: number | null;
    playedToday?: number | null;
}

/**
 * The body, or null when it is not `PopulationResponseSchema`'s: the counts
 * are then left off rather than guessed at. A body the contract refuses in
 * any field is refused whole, since a server sending one is not the server
 * the contract describes.
 */
export function parsePopulation(body: unknown): Population | null {
    const parsed = PopulationResponseSchema.safeParse(body);
    if (!parsed.success) return null;
    const population: Population = { rescueTeams: parsed.data.totalTrainers, online: parsed.data.online };
    const playedToday = playedTodayOf(parsed.data);
    if (playedToday !== undefined) population.playedToday = playedToday;
    return population;
}

/**
 * `playedToday` from a body the contract accepted, or undefined when it has
 * none. The contract validates the field; read through `in` because a
 * pinned `@singularity/pmd-contracts` from before it (pmd-shared dba7a8f)
 * strips it, and then a body never has it.
 */
function playedTodayOf(data: object): number | null | undefined {
    if (!('playedToday' in data)) return undefined;
    const value = data.playedToday;
    return typeof value === 'number' || value === null ? value : undefined;
}

/** Every key the counts use, spelled out so the i18n key check sees them. */
export const POPULATION_KEYS = {
    rescueTeamsOne: 'population.rescueTeams.one',
    rescueTeamsOther: 'population.rescueTeams.other',
    playingNowOne: 'population.playingNow.one',
    playingNowOther: 'population.playingNow.other',
    /** Under the square's badge: "Each in their own town. Talk to Chimecho to team up." */
    badgeHint: 'population.badgeHint',
    /** Under the Zosma row's counts: invite a friend to a party, or join Zosma. */
    soloHint: 'population.soloHint',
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
 * The two stats, each its own phrase: "1,234 rescue teams" and "37 playing
 * now". The Zosma row shows them as two items; the title joins them.
 *
 * A live count under `BALANCE.presence.liveCountShownFrom` is left out: "1
 * playing now" mostly tells a player they are alone, and a count that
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
        stats.push(counted(online, POPULATION_KEYS.playingNowOne, POPULATION_KEYS.playingNowOther, t, lang));
    }
    return stats;
}

/**
 * "37 playing now", the square's arrival badge (`HubOnlineBadgeComponent`):
 * the live count alone, under the same floor. Empty when it is not shown.
 */
export function onlineBadgeText(population: Population | null, t: Translate, lang: string): string {
    const online = shownOnline(population);
    return online === null ? '' : counted(online, POPULATION_KEYS.playingNowOne, POPULATION_KEYS.playingNowOther, t, lang);
}

/** "1,234 rescue teams · 37 playing now", on one line (the title's footer). */
export function populationLine(population: Population | null, t: Translate, lang: string): string {
    return populationStats(population, t, lang).join(POPULATION_SEPARATOR);
}
