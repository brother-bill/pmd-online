import { BALANCE } from '../../config/balance.config';
import { isRecord } from '../util/is-record';

/**
 * `GET /api/pmd/population` (#3524), as the client reads it. The wire is
 * `{ online, inTown, totalPlayers, totalTrainers, at }` (api-time's
 * `PopulationResponseSchema`, `population.contract.ts`); this keeps the
 * three the line shows.
 *
 * - `trainers` (`totalTrainers`): accounts with a cloud save, plus installs
 *   that saved and never signed in (`/api/pmd/installs`).
 * - `online`: tabs that sent a heartbeat in the last 90 s, or null when
 *   api-time could not count them.
 * - `inTown`: seats held in Zosma, or null when the world relay did not
 *   answer.
 */
export interface Population {
    trainers: number;
    online: number | null;
    inTown: number | null;
}

function count(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** The body, or null when it is not one: the line is then left off rather than guessed at. */
export function parsePopulation(body: unknown): Population | null {
    if (!isRecord(body)) return null;
    const trainers = count(body['totalTrainers']);
    if (trainers === null) return null;
    return { trainers, online: count(body['online']), inTown: count(body['inTown']) };
}

/** Every key the line uses, spelled out so the i18n key check sees them. */
export const POPULATION_KEYS = {
    trainersOne: 'population.trainers.one',
    trainersOther: 'population.trainers.other',
    online: 'population.online',
    inTown: 'population.inTown',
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

/**
 * "1,234 trainers · 37 online", and in the square "· 12 in town" after it.
 *
 * A live count under `BALANCE.presence.liveCountShownFrom` is left out: "1
 * online" mostly tells a player they are alone, and a count that small is
 * close to naming who is on. The town count is a part of the online one,
 * so it goes with it. A count api-time could not take (null) is left out
 * the same way. Empty when there is nothing to show.
 */
export function populationLine(
    population: Population | null,
    options: { town: boolean },
    t: Translate,
    lang: string,
): string {
    if (!population) return '';
    const floor = BALANCE.presence.liveCountShownFrom;
    const parts = [
        t(isOne(population.trainers, lang) ? POPULATION_KEYS.trainersOne : POPULATION_KEYS.trainersOther, {
            count: formatCount(population.trainers, lang),
        }),
    ];
    if (population.online !== null && population.online >= floor) {
        parts.push(t(POPULATION_KEYS.online, { count: formatCount(population.online, lang) }));
        if (options.town && population.inTown !== null && population.inTown >= floor) {
            parts.push(t(POPULATION_KEYS.inTown, { count: formatCount(population.inTown, lang) }));
        }
    }
    return parts.join(POPULATION_SEPARATOR);
}
