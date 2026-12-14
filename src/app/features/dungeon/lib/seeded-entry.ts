import {
    gameWeekKey,
    nextGameDayRollover,
    seededRunFor,
    seededWeekFor,
    type SeededRun,
    type SeededRunMode,
} from '@singularity/pmd-contracts';
import {
    seededStatus,
    seededWeeklyBest,
    type PmdSeededRecord,
    type SeededAttempt,
    type SeededEnd,
    type SeededResult,
} from '../../../shared/lib/records/seeded-records';
import type { RunResume } from '../services/parked-resume';

/**
 * The seeded runs' entry and result (doc 87 §4.4 and §5.1, ticket SR-3):
 * which run today's gate offers, how long it stays, how a saved attempt
 * comes back, and the plain line Copy result puts on the clipboard. Pure,
 * so the gate, the square and the result screen share one reading.
 *
 * The record these read is `shared/lib/records/seeded-records.ts`'s; the
 * run mode they start is SR-2's (`seeded-run.ts`).
 */

/** Translate a key: the one seam these helpers reach i18n through. */
export type SeededTranslate = (key: string, params?: Record<string, string | number>) => string;

/** The clock reads the entry needs: `ServerClock` answers both. */
export interface SeededClock {
    gameDay(): string;
    gameWeek(): string;
}

/** The key `mode`'s run goes by now: the game day for the daily, the game week for the weekly. */
export function seededKeyFor(mode: SeededRunMode, clock: SeededClock): string {
    return mode === 'daily' ? clock.gameDay() : clock.gameWeek();
}

/** `mode`'s run for `key` (pmd-contracts' `seededRunFor` / `seededWeekFor`), or null for a key no run has. */
export function seededRunForKey(mode: SeededRunMode, key: string): SeededRun | null {
    return mode === 'daily' ? seededRunFor(key) : seededWeekFor(key);
}

/**
 * How long the run of `mode` that is live at `now` stays live, in ms: to the
 * next game day's start (02:00 New York time) for the daily, to the start
 * of the next game week's first day for the weekly. Never negative.
 */
export function seededTimeLeftMs(mode: SeededRunMode, now: Date): number {
    let end = nextGameDayRollover(now);
    if (mode === 'weekly') {
        const week = gameWeekKey(now);
        // A week is seven game days; the walk stops at the first rollover
        // into the next one (bounded, so a bad clock cannot spin).
        for (let i = 0; i < 7 && gameWeekKey(end) === week; i++) end = nextGameDayRollover(end);
    }
    return Math.max(0, end.getTime() - now.getTime());
}

/** "5 h 12 min left", or "3 d 4 h left" past a day: the gate's line. */
export function seededTimeLeftLabel(t: SeededTranslate, ms: number): string {
    const minutes = Math.max(0, Math.floor(ms / 60_000));
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    if (days > 0) return t('set_out.seeded.time_left_days', { days, hours });
    return t('set_out.seeded.time_left_hours', { hours, minutes: minutes % 60 });
}

/** A play time as the share line writes it: `38:12`, or `1:02:03` past an hour. */
export function formatSeededTime(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const two = (n: number): string => String(n).padStart(2, '0');
    return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${minutes}:${two(seconds)}`;
}

/**
 * A saved attempt's checkpoint as the run's resume (`DungeonRunService.setResume`),
 * or null when it has none yet (it began and no floor came up): such an
 * attempt starts again on the first floor, with the same salt.
 *
 * The team's copies ride as `pitParty`, the slot the Pit's parked copies
 * already use, so the scene rebuilds them the same way (`pitResumeParty`).
 */
export function seededResumeOf(attempt: SeededAttempt): RunResume | null {
    const checkpoint = attempt.checkpoint;
    if (!checkpoint) return null;
    return {
        floor: checkpoint.floor,
        belly: checkpoint.belly,
        inventory: checkpoint.inventory.map(stack => ({ ...stack })),
        ...(checkpoint.party ? { party: checkpoint.party.map(member => ({ ...member, pp: [...member.pp] })) } : {}),
        turnCount: checkpoint.turnCount,
        // The floor starts again from its arrival, so its clock does too.
        turnsOnFloor: 0,
        ...(checkpoint.maxBellyRaise ? { maxBellyRaise: checkpoint.maxBellyRaise } : {}),
        ...(checkpoint.money ? { money: checkpoint.money } : {}),
        ...(checkpoint.team && checkpoint.team.length > 0
            ? { pitParty: checkpoint.team.map(member => ({ ...member, moves: [...member.moves] })) }
            : {}),
    };
}

/** How a run's end reason reads as an attempt's end. */
export function seededEndOf(endReason: string | null | undefined): SeededEnd {
    if (endReason === 'clear') return 'cleared';
    if (endReason === 'defeat') return 'fainted';
    return 'gave-up';
}

/** i18n keys of an attempt's end, as the result screen says it: the fact's word and the heading line. */
export const SEEDED_END_KEYS: Readonly<Record<SeededEnd, { readonly word: string; readonly heading: string }>> = {
    cleared: { word: 'dungeon.seeded.end.cleared', heading: 'dungeon.seeded.end.cleared_heading' },
    fainted: { word: 'dungeon.seeded.end.fainted', heading: 'dungeon.seeded.end.fainted_heading' },
    'gave-up': { word: 'dungeon.seeded.end.gave_up', heading: 'dungeon.seeded.end.gave_up_heading' },
};

/**
 * The line Copy result puts on the clipboard (doc 87 §4.4), plain text for
 * Discord: `Daily Descent 2026-12-11 · B47F · 38:12 · Pikachu, Togepi,
 * Mudkip`. Self-reported, the same trust as a screenshot. In the player's
 * language; species names stay as the game spells them.
 */
export function seededShareLine(t: SeededTranslate, mode: SeededRunMode, result: SeededResult): string {
    return t(mode === 'daily' ? 'dungeon.seeded.share.daily' : 'dungeon.seeded.share.weekly', {
        key: result.key,
        floor: result.floor,
        time: formatSeededTime(result.elapsedMs),
        team: result.team.join(', '),
    });
}

/**
 * A weekly preset's name (`dungeon.seeded.preset.<id>`, one row per
 * `SEEDED_WEEKLY_SCHEDULE` id in en, es and ja). The id itself for a preset
 * this build has no row for, so a newer contracts row still reads.
 */
export function seededPresetName(t: SeededTranslate, presetId: string): string {
    const key = `dungeon.seeded.preset.${presetId}`;
    const name = t(key);
    return name === key ? presetId : name;
}

/**
 * Where `mode` stands, in words (the gate's rows and nodes, the board's
 * notice): today's attempt open, in play on a floor, or played with its
 * floor and time; the weekly's best so far.
 */
export function seededStatusLine(
    input: { readonly t: SeededTranslate; readonly record: PmdSeededRecord; readonly dayKey: string; readonly weekKey: string },
    mode: SeededRunMode,
): string {
    const { t } = input;
    const key = mode === 'daily' ? input.dayKey : input.weekKey;
    const status = seededStatus(input.record, mode, key);
    if (status.kind === 'in-progress') return t('set_out.seeded.status.in_progress', { floor: status.attempt.floor });
    if (status.kind === 'done') {
        return t('set_out.seeded.status.played', { floor: status.result.floor, time: formatSeededTime(status.result.elapsedMs) });
    }
    if (mode === 'daily') return t('set_out.seeded.status.open');
    const best = seededWeeklyBest(input.record, key);
    return best
        ? t('set_out.seeded.status.weekly_best', { floor: best.floor, time: formatSeededTime(best.elapsedMs) })
        : t('set_out.seeded.status.weekly_none');
}
