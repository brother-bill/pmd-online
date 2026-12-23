import { gameDayKey, healGameDayStamp } from '@singularity/pmd-contracts';
import type { PmdRosterEntry, RosterOrigin } from '../../../core/services/database/database.service';
import { BALANCE } from '../../config/balance.config';
import { GUMMI_TYPES, getPMDSpecies } from '../pokemon-data';
import { countCopies, duplicateKey } from './roster-duplicates';
import { originOf } from './roster-query';

/**
 * What Chansey gives back for spare duplicates set free (#7371, owner
 * 2026-12-22: "1 Gummi per 5 spares freed together, a spare shiny counts as
 * 5, at most 3 a day"; doc 28 §6). The numbers are `BALANCE.duplicateThanks`.
 * Pure and Angular-free: `SaveService` owns the writes, and the confirmation
 * reads the same function, so its words match what is given.
 *
 * It must not become a farm (doc 100): the reward stays in the player's own
 * save, only a real spare pays, and only from a source with a limit of its
 * own. Starters and partners come with unlimited quiz retakes, and Minecraft
 * and Twitch arrivals have no daily limit, so none of those pay.
 */
const PAYING_ORIGINS: ReadonlySet<RosterOrigin> = new Set<RosterOrigin>([
    'wild',
    'boss',
    'pond',
    'egg',
    'unfiled',
]);

export interface DuplicateThanks {
    /** What the paying spares count as: 1 each, `shinyPoints` for a shiny. */
    readonly points: number;
    /** Points past the last whole Gummi. They are lost, never carried over. */
    readonly leftover: number;
    /** The Gummi, all of one type: the type with the most points. */
    readonly itemId: string;
    /** How many come back, the daily limit applied. */
    readonly count: number;
    /** Gummis the daily limit withheld. */
    readonly withheld: number;
    /** The day's Gummis had all been given before this release. */
    readonly dayFull: boolean;
}

/**
 * The thanks for one release: the entries freed, the roster left AFTER it,
 * and how many Gummis today has already given. Null when no spare pays.
 *
 * At least one copy of each `duplicateKey` has to stay. When every copy went,
 * one of them earns nothing, and that one is a copy that would not have paid
 * anyway if there is one.
 */
export function duplicateThanks(
    freed: readonly PmdRosterEntry[],
    left: readonly PmdRosterEntry[],
    givenToday: number,
): DuplicateThanks | null {
    const { pointsPerGummi, shinyPoints, gummisPerDay } = BALANCE.duplicateThanks;
    const copiesLeft = countCopies(left);
    const copiesFreed = countCopies(freed);
    const paying = new Map<string, PmdRosterEntry[]>();
    for (const entry of freed) {
        if (!PAYING_ORIGINS.has(originOf(entry))) continue;
        const key = duplicateKey(entry);
        paying.set(key, [...(paying.get(key) ?? []), entry]);
    }

    let points = 0;
    const byType = new Map<string, number>();
    for (const [key, entries] of paying) {
        const spares = (copiesFreed.get(key) ?? 0) - (copiesLeft.has(key) ? 0 : 1);
        // One key is one species and one coat, so any of them speaks for all.
        const [{ species, shiny }] = entries;
        const worth = Math.min(entries.length, spares) * (shiny === true ? shinyPoints : 1);
        points += worth;
        for (const type of getPMDSpecies(species)?.types ?? []) {
            byType.set(type, (byType.get(type) ?? 0) + worth);
        }
    }
    if (points === 0) return null;

    // `>` and not `>=`: a tie stays with the first in GUMMI_TYPES order.
    const type = GUMMI_TYPES.reduce((best, next) =>
        (byType.get(next) ?? 0) > (byType.get(best) ?? 0) ? next : best,
    );
    const earned = Math.floor(points / pointsPerGummi);
    const count = Math.min(earned, Math.max(0, gummisPerDay - givenToday));
    return {
        points,
        leftover: points % pointsPerGummi,
        itemId: `${type.toLowerCase()}_gummi`,
        count,
        withheld: earned - count,
        dayFull: givenToday >= gummisPerDay,
    };
}

// ─── the day's count, in the profile's settings ───

/**
 * The day's count in the profile's synced settings bag, so it needs no schema
 * version: `<game day>|<given>`, and `|<item>|<qty>|<grant id>` after it while
 * the Gummis of the last release are counted but not yet in the grant ledger.
 *
 * The count is the cap. Grant ids cannot be: `PendingGrantStore` prunes its
 * settled rows.
 */
export const SPARE_THANKS_SETTING = 'spareThanks';

/** Gummis counted against the day that the grant ledger has to be told about. */
export interface OwedSpareThanks {
    readonly grantId: string;
    readonly itemId: string;
    readonly qty: number;
}

export interface SpareThanksRecord {
    /** The game day (`gameDayKey`) `given` belongs to; '' before the first. */
    readonly day: string;
    readonly given: number;
    readonly owed: OwedSpareThanks | null;
}

const RECORD = /^(\d{4}-\d{2}-\d{2})\|(\d{1,3})(?:\|([a-z]+_gummi)\|([1-9]\d?)\|(.+))?$/;

/** The stored record; anything that is not one reads as never given. */
export function parseSpareThanks(stored: unknown): SpareThanksRecord {
    const match = typeof stored === 'string' ? RECORD.exec(stored) : null;
    if (!match) return { day: '', given: 0, owed: null };
    const [, day, given, itemId, qty, grantId] = match;
    return {
        day,
        given: Number(given),
        owed: grantId ? { grantId, itemId, qty: Number(qty) } : null,
    };
}

export function formatSpareThanks({ day, given, owed }: SpareThanksRecord): string {
    return [day, given, ...(owed ? [owed.itemId, owed.qty, owed.grantId] : [])].join('|');
}

/**
 * The record as of `now` (`ServerClock.now()`), on today's stamp. A stamp
 * ahead of today, from a clock since wound back, is today's
 * (`healGameDayStamp`), so its count stands and no second allowance opens.
 */
export function spareThanksToday(record: SpareThanksRecord, now: Date): SpareThanksRecord {
    const today = gameDayKey(now);
    const sameDay = healGameDayStamp(record.day, today) === today;
    return { ...record, day: today, given: sameDay ? record.given : 0 };
}
