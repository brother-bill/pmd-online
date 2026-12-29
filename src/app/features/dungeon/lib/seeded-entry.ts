import { InjectionToken } from '@angular/core';
import {
    gameWeekKey,
    nextGameDayRollover,
    seededRunFor,
    seededWeekFor,
    type SeededRun,
    type SeededRunMode,
    type SeededRelease,
    type SeededTeamVerdict,
    type SeededTodayResponse,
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
import { GENERATOR_VERSION } from './dungeon-generator/generator-version';
import { seededGeneratorFit } from './seeded-run';
import { seededOmenForWeek, seededOmenName } from './seeded-omen';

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

/**
 * The floor generator this build plays seeded runs on, as the gate and the
 * board read it (#7345): `GENERATOR_VERSION`. A token only so a component
 * spec can state a version of its own.
 */
export const SEEDED_BUILD_GENERATOR = new InjectionToken<number>('SEEDED_BUILD_GENERATOR', {
    providedIn: 'root',
    factory: () => GENERATOR_VERSION,
});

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
 * `run` played on a server-held seed (doc 87 §4.2, phase 2): the seed and
 * the generator api-time released it at. Everything else (the segments, the
 * weekly's preset, the contents rule) stays the public definition's.
 */
export function withServerSeed<R extends SeededRun>(run: R, seed: number, generatorVersion: number): R {
    return { ...run, seed, generatorVersion };
}

/** The release of `mode` for `key` among the ones read, or null when the last answer has none for it. */
export function seededReleaseFor(released: SeededTodayResponse | null | undefined, mode: SeededRunMode, key: string): SeededRelease | null {
    const release = released?.[mode];
    return release?.key === key ? release : null;
}

/**
 * `mode`'s run for `key` as it is played now (doc 87 §12): on the seed and
 * generator api-time releases it at. With no release read, the public seed
 * on this build's own floors, which is what an attempt with no answer plays.
 * Null for a key no run has.
 */
export function seededRunNow(mode: SeededRunMode, key: string, release: Pick<SeededRelease, 'key' | 'seed' | 'generatorVersion'> | null, build: number): SeededRun | null {
    const run = seededRunForKey(mode, key);
    if (!run) return null;
    return release?.key === key ? withServerSeed(run, release.seed, release.generatorVersion) : { ...run, generatorVersion: build };
}

/**
 * The run a saved attempt plays: its own key's, on the server-held seed it
 * was started with, or on the public seed for a phase 1 attempt, and always
 * on the generator it was started on. Null for a key no run has.
 */
export function seededRunOfAttempt(mode: SeededRunMode, attempt: SeededAttempt): SeededRun | null {
    const run = seededRunForKey(mode, attempt.key);
    if (!run) return null;
    return withServerSeed(run, attempt.seed ?? run.seed, attempt.generatorVersion ?? run.generatorVersion);
}

/**
 * What a fresh attempt plays, from where its seed came (`SeededSource`,
 * minus a refusal):
 *
 * - **Recorded**: the ticket's day or week (the server's own, which can be a
 *   minute off this device's at the rollover), its seed and generator, the
 *   `attemptKey` the reports name, and the ticket's own `rewarded` mark (doc
 *   87 §10.3), never what was asked for.
 * - **Released** (a guest online): the day's released seed, unrecorded.
 * - **Public** (no answer): `clientKey`'s phase 1 run, on this build's floors.
 *
 * The attempt fields are what `beginSeededAttempt` stores, so a reload
 * comes back to the same floors and the same recording. Null for a key no
 * run has.
 */
export function seededStartOf(
    mode: SeededRunMode,
    clientKey: string,
    source:
        | { readonly kind: 'recorded'; readonly ticket: { readonly attemptKey: string; readonly key: string; readonly seed: number; readonly generatorVersion: number; readonly rewarded?: boolean; readonly paidBefore?: true } }
        | { readonly kind: 'released'; readonly release: { readonly key: string; readonly seed: number; readonly generatorVersion: number } }
        | { readonly kind: 'public' },
    build: number = GENERATOR_VERSION,
): { run: SeededRun; attempt: Pick<SeededAttempt, 'key' | 'seed' | 'generatorVersion' | 'recording' | 'rewarded' | 'paidBefore'> } | null {
    if (source.kind === 'public') {
        const run = seededRunNow(mode, clientKey, null, build);
        return run ? { run, attempt: { key: clientKey, generatorVersion: build } } : null;
    }
    const served = source.kind === 'recorded' ? source.ticket : source.release;
    const base = seededRunForKey(mode, served.key);
    if (!base) return null;
    return {
        run: withServerSeed(base, served.seed, served.generatorVersion),
        attempt: {
            key: served.key,
            seed: served.seed,
            generatorVersion: served.generatorVersion,
            ...(source.kind === 'recorded'
                ? { recording: { attemptKey: source.ticket.attemptKey }, ...ticketMarks(source.ticket) }
                : {}),
        },
    };
}

/** The server's marks on a ticket, as the record keeps them. */
function ticketMarks(ticket: { readonly rewarded?: boolean; readonly paidBefore?: true }): Pick<SeededAttempt, 'rewarded' | 'paidBefore'> {
    if (ticket.rewarded !== true) return {};
    return ticket.paidBefore ? { rewarded: true, paidBefore: true } : { rewarded: true };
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
 * Mudkip`, and a Weekly Trial's with the week's omen after its key.
 * Self-reported, the same trust as a screenshot. In the player's language;
 * species names stay as the game spells them.
 */
export function seededShareLine(t: SeededTranslate, mode: SeededRunMode, result: SeededResult): string {
    const params = {
        key: result.key,
        floor: result.floor,
        time: formatSeededTime(result.elapsedMs),
        team: result.team.join(', '),
    };
    if (mode === 'daily') return t('dungeon.seeded.share.daily', params);
    // A week with an omen names it after the week (doc 95 §1.4):
    // `Weekly Trial 2026-W52 · Trawl · B47F · 38:12 · Treecko, Torchic,
    // Mudkip`. The omen is the week's, read off the result's own key.
    const omen = seededOmenForWeek(result.key);
    if (omen) return t('dungeon.seeded.share.weekly_omen', { ...params, omen: seededOmenName(t, omen) });
    return t('dungeon.seeded.share.weekly', params);
}

/** api-time's refusal of a report from before its day or week started again: `SEEDED_ATTEMPT_ERRORS.attemptRestarted`, held equal by the spec. */
export const SEEDED_RESTARTED_CODE = 'seeded.attempt-restarted';

/** Whether the attempt's day or week started again on new floors while it was played (doc 87 §12): it is not ranked, and a fresh one is open. */
export function cutShortByRestart(result: Pick<SeededResult, 'recording'>): boolean {
    return result.recording?.state === 'refused' && result.recording.code === SEEDED_RESTARTED_CODE;
}

/**
 * Whether `mode`'s run for `key` started again on new floors since the day or
 * week began (doc 87 §12): the row's icon. Its reset never moved for it.
 */
export function seededNewFloors(released: SeededTodayResponse | null | undefined, mode: SeededRunMode, key: string): boolean {
    return seededReleaseFor(released, mode, key)?.restartedAt !== undefined;
}

/** What that icon's tooltip says, on the gate's row and on the board. */
export function seededNewFloorsKey(mode: SeededRunMode): string {
    return mode === 'weekly' ? 'dungeon.seeded.new_floors.weekly' : 'dungeon.seeded.new_floors.daily';
}

/**
 * The result screen's line on where the attempt stands with the server
 * (SR-5): recorded with its server time, still to be sent,
 * refused (`cutShortByRestart` says why), or never recorded (offline or a guest). A recorded practice
 * weekly says it is on no board: the week's boards rank the rewarded
 * attempts only (doc 87 §10.5).
 */
export function seededRecordingLine(t: SeededTranslate, mode: SeededRunMode, result: SeededResult): string {
    const recording = result.recording;
    if (!recording) return t('dungeon.seeded.record.unrecorded');
    if (recording.state === 'pending') return t('dungeon.seeded.record.pending');
    if (recording.state === 'refused') {
        return t(cutShortByRestart(result) ? 'dungeon.seeded.record.restarted' : 'dungeon.seeded.record.refused');
    }
    const practice = mode === 'weekly' && !result.rewarded;
    return t(practice ? 'dungeon.seeded.record.recorded_practice' : 'dungeon.seeded.record.recorded', {
        floor: result.floor,
        time: formatSeededTime(recording.timeMs),
    });
}

/**
 * What each team verdict says to its own player (doc 87 §5.3.1, SR-8): the
 * result can go on the public daily board, or why it cannot.
 */
export const SEEDED_TEAM_KEYS: Readonly<Record<SeededTeamVerdict, string>> = {
    held: 'dungeon.seeded.team.held',
    unnamed: 'dungeon.seeded.team.unnamed',
    'out-of-sync': 'dungeon.seeded.team.out_of_sync',
    unscanned: 'dungeon.seeded.team.unscanned',
    lineage: 'dungeon.seeded.team.lineage',
    'team-flag': 'dungeon.seeded.team.team_flag',
};

/**
 * The result screen's line on the public daily board: the server's verdict on
 * the team a recorded daily brought. Empty for a weekly, an attempt not
 * recorded, or one recorded by an api-time that sent no verdict.
 */
export function seededTeamLine(t: SeededTranslate, result: SeededResult): string {
    const team = result.recording?.state === 'recorded' ? result.recording.team : undefined;
    return team ? t(SEEDED_TEAM_KEYS[team]) : '';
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

/** What the status line reads: the record, today's and this week's keys, and the build's generator. */
export interface SeededStatusInput {
    readonly t: SeededTranslate;
    readonly record: PmdSeededRecord;
    readonly dayKey: string;
    readonly weekKey: string;
    /** The build's floor generator; `GENERATOR_VERSION` when absent. */
    readonly generatorVersion?: number;
    /** The runs as api-time last released them; absent, nothing is known against playing them. */
    readonly released?: SeededTodayResponse | null;
}

/**
 * Why this build cannot play `mode`'s run for `key`, as a status line, or
 * null when it can (doc 87 §4.3 and §4.4, #7345): a build older than the
 * run needs the update; a newer one says its floors open soon
 * (`seededGeneratorFit`), never "reload". Null too with no release read, and
 * for a key no run has.
 */
export function seededGeneratorStatus(
    t: SeededTranslate,
    mode: SeededRunMode,
    key: string,
    released: SeededTodayResponse | null | undefined,
    generatorVersion: number = GENERATOR_VERSION,
): string | null {
    const run = seededRunNow(mode, key, seededReleaseFor(released, mode, key), generatorVersion);
    if (!run) return null;
    const fit = seededGeneratorFit(run, generatorVersion);
    if (fit.kind === 'plays') return null;
    return t(fit.kind === 'older' ? 'set_out.seeded.status.older' : 'set_out.seeded.status.newer');
}

/**
 * Where `mode` stands, in words (the gate's rows and nodes, the board's
 * notice): today's attempt open, in play on a floor, or played with its
 * floor and time; the weekly's best so far. Where the attempt would be open
 * (or the weekly has no best yet) but this build cannot play the run, it
 * says why instead (`seededGeneratorStatus`).
 */
export function seededStatusLine(input: SeededStatusInput, mode: SeededRunMode): string {
    const { t } = input;
    const key = mode === 'daily' ? input.dayKey : input.weekKey;
    const status = seededStatus(input.record, mode, key);
    if (status.kind === 'in-progress') return t('set_out.seeded.status.in_progress', { floor: status.attempt.floor });
    if (status.kind === 'done') {
        return t('set_out.seeded.status.played', { floor: status.result.floor, time: formatSeededTime(status.result.elapsedMs) });
    }
    const unplayable = seededGeneratorStatus(t, mode, key, input.released, input.generatorVersion);
    if (mode === 'daily') return unplayable ?? t('set_out.seeded.status.open');
    const best = seededWeeklyBest(input.record, key);
    if (best) return t('set_out.seeded.status.weekly_best', { floor: best.floor, time: formatSeededTime(best.elapsedMs) });
    return unplayable ?? t('set_out.seeded.status.weekly_none');
}
