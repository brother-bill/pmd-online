import type { SeededSeal, SeededTeamVerdict } from '@singularity/pmd-contracts';
import { isRecord } from '../util/is-record';

/**
 * The save's memory of the seeded runs (doc 87 §4.4 and §5.1, ticket SR-3):
 * the Daily Descent's one attempt a day and the Weekly Trial's best, kept in
 * `townRecords.daily.seeded` beside the Daily Dig's row (`daily-records.ts`).
 *
 * Pure, like `daily-records.ts`: every function takes the record and hands
 * back a new one, and `TownRecordsService` is the only thing that reads or
 * writes the document. It is client-authoritative on purpose (doc 87 §5.1):
 * phase 1 ranks nothing and pays nothing, so editing a save to play the
 * daily again cheats only its owner. Phase 2 (SR-4) moves the one-attempt
 * rule to the server.
 *
 * Three things live here, per mode:
 *
 * - **The attempt in play** (`attempt`): begun when the run starts, before
 *   its first floor, with the contents salt the attempt rolls its items
 *   from. Each floor the run reaches writes a checkpoint into it (the bag,
 *   the team's copies and vitals, the turns and the time), so a reload comes
 *   back to the floor it was on rather than spending the day's attempt (doc
 *   87 §4.1: "a reload resumes the attempt").
 * - **The finished attempt** (`result`): the deepest floor, the turns, the
 *   time and how it ended. The daily's is today's; the weekly's is the last.
 * - **The weekly's best** (`best`): the deepest floor of the week, the
 *   faster time breaking a tie (`betterSeededResult`).
 *
 * **The one daily attempt is enforced here** (doc 87 §7 Q4): `beginSeededAttempt`
 * refuses a daily for a day that already has an attempt, finished or not.
 * An attempt belongs to its own day or week: one left unfinished when the
 * day rolls is simply not today's, and today's is open.
 *
 * **Phase 2 (SR-5)** adds what a recorded attempt needs to survive a reload:
 * the server-held seed it plays (`seed`, `generatorVersion`), the key its
 * reports name (`recording`), and on its result whether the server has
 * recorded its end (`SeededResult.recording`). An attempt with none of them
 * is a phase 1 one: started offline or by a guest, on the public seed, and
 * never recorded (doc 87 §5.2).
 *
 * **The week's one rewarded attempt** (doc 87 §10, #7234) is marked
 * `rewarded` on its attempt and its result, from the server's ticket alone,
 * and its recorded end carries the grant (`SeededGrant`). Both are for the
 * screens: the Poké, the item and the badges are api-time's, in the Post
 * Vault and on the card, so an edited save gains nothing.
 */

export type SeededMode = 'daily' | 'weekly';

/** How an attempt ended: the run's last floor's stairs (a daily's 50th, a weekly's 99th), a collapse, or given up (Rest, an Escape Orb). */
export type SeededEnd = 'cleared' | 'fainted' | 'gave-up';

/** One of the run's team as it stood at a checkpoint: a copy's whole in-run identity. */
export interface SeededTeamMember {
    /** The roster id the run knows it by: a real member's (the daily's copies) or a preset slot's. */
    rosterId: string;
    species: string;
    dexNo: number;
    level: number;
    xp: number;
    moves: string[];
    moveLinks?: boolean[];
    heldItem?: string | null;
}

/**
 * Where a reload picks the attempt up: the floor the run had reached, as it
 * stood on arrival (the floor itself is built again from the seed, as every
 * parked run's is). The shapes are the run state's (`PmdRunState`), so the
 * scene's own resume reads them.
 */
export interface SeededCheckpoint {
    floor: number;
    belly: number;
    /** One entry per bag stack, the run state's layout. */
    inventory: { itemKey: string; count: number; sticky?: boolean }[];
    /** HP and PP on arrival, by roster id. */
    party?: { rosterId: string; hp: number; maxHp: number; pp: number[] }[];
    /** The copies' levels, moves and items on arrival, leader first. */
    team?: SeededTeamMember[];
    turnCount: number;
    maxBellyRaise?: number;
    money?: number;
}

/**
 * A recorded attempt's server half (doc 87 §5.2, SR-5): the `attemptKey`
 * api-time minted at the open, which every checkpoint and the end name.
 */
export interface SeededRecording {
    attemptKey: string;
}

/**
 * What the week's rewarded attempt paid, as api-time granted it (doc 87
 * §10.2, the contract's `SeededWeeklyReward`): shown, never applied.
 */
export interface SeededGrant {
    /** The seal its deepest accepted floor reached, 0 for none. */
    seal: SeededSeal;
    /** Poké credited to the Post Vault. */
    vaultPoke: number;
    /** The Trial Chest's rolled items, in the Post Vault. */
    items: { itemId: string; qty: number }[];
    /** The badges the account earned for the first time. */
    badges: string[];
}

/**
 * Where a recorded attempt's end stands with the server:
 *
 * - `pending`: written before the end was sent, and kept when no answer
 *   came, so the end is sent again later (`seededPendingEnds`). A repeat of
 *   the same end answers with the stored result, so a resend is safe.
 * - `recorded`: api-time recorded it; `timeMs` is its time on the server's
 *   clock (`floorAt − startedAt`), the time the friends board ranks. A
 *   daily's `team` is the server's verdict on the team it brought (doc 87
 *   §5.3.1, SR-8): `held` may go on the public daily board. Absent on a
 *   weekly, and from an api-time that sent none. The rewarded weekly's
 *   `reward` is its grant; absent while the Post still owes it.
 * - `refused`: api-time answered with a keyed refusal (`code`, one of
 *   `SEEDED_ATTEMPT_ERRORS`): the attempt is on no board.
 */
export type SeededResultRecording =
    | { attemptKey: string; state: 'pending' }
    | { attemptKey: string; state: 'recorded'; timeMs: number; team?: SeededTeamVerdict; reward?: SeededGrant }
    | { attemptKey: string; state: 'refused'; code: string };

/** The attempt in play. */
export interface SeededAttempt {
    /** The game day key (`2026-12-14`) or the game week key (`2026-W51`). */
    key: string;
    /** The contents salt the attempt rolls its items from; null for the weekly's pinned contents. */
    salt: number | null;
    /** When it began, for the Team Log and for debugging. */
    startedAt: string;
    /** The deepest floor reached so far. */
    floor: number;
    turns: number;
    /** Play time from the first floor, in ms, as of the last checkpoint. */
    elapsedMs: number;
    /** The team's species, leader first: the share line names them. */
    team: string[];
    checkpoint?: SeededCheckpoint;
    /**
     * The server-held seed this attempt plays (doc 87 §4.2, phase 2); absent
     * for the public phase 1 seed (`seededRunFor`). A reload lays the same
     * floors from it.
     */
    seed?: number;
    /**
     * The generator its floors are built on. Always with `seed`; alone, the
     * build's own for a public seed. Absent from a build before doc 87 §12
     * that played the public seed: `UNSAID_GENERATOR`.
     */
    generatorVersion?: number;
    /** Present when api-time opened the attempt: it is recorded (SR-5). */
    recording?: SeededRecording;
    /** The week's one rewarded attempt (doc 87 §10.3), as the server's ticket marked it. Absent on any other. */
    rewarded?: true;
    /** A rewarded attempt opened after the week had paid (doc 87 §12): it ranks and pays nothing. */
    paidBefore?: true;
}

/** A finished attempt, as the result screen shows it and the share line says it. */
export interface SeededResult {
    key: string;
    /** The deepest floor reached (the run's last, `run.floors`, for a clear: 50 for a daily, 99 for a weekly). */
    floor: number;
    turns: number;
    elapsedMs: number;
    end: SeededEnd;
    team: string[];
    at: string;
    /** A recorded attempt's end with the server (SR-5); absent for one never recorded. */
    recording?: SeededResultRecording;
    /** The week's one rewarded attempt (doc 87 §10.3); absent on a practice weekly and the daily. */
    rewarded?: true;
    /** As on the attempt: it ranks and pays nothing (doc 87 §12). */
    paidBefore?: true;
    /** The seed and generator it was played on, as the attempt had them. */
    seed?: number;
    generatorVersion?: number;
}

/** One mode's record. */
export interface SeededModeRecord {
    attempt?: SeededAttempt;
    /** The daily: today's finished attempt (by its `key`). The weekly: the last one finished. */
    result?: SeededResult;
    /** The weekly: the best attempt of its week (by its `key`). Unused by the daily. */
    best?: SeededResult;
}

/** `townRecords.daily.seeded`. */
export interface PmdSeededRecord {
    daily?: SeededModeRecord;
    weekly?: SeededModeRecord;
}

/** Where a mode stands for a day or a week. */
export type SeededStatus =
    | { readonly kind: 'open' }
    | { readonly kind: 'in-progress'; readonly attempt: SeededAttempt }
    | { readonly kind: 'done'; readonly result: SeededResult };

const SEEDED_ENDS: readonly SeededEnd[] = ['cleared', 'fainted', 'gave-up'];

/**
 * The verdicts a stored result can carry: pmd-contracts'
 * `SEEDED_TEAM_VERDICTS`, spelled out because the square imports this file
 * and the contract's schemas stay out of its boot closure. The spec holds
 * the two equal.
 */
export const SEEDED_RECORD_TEAMS: readonly SeededTeamVerdict[] = ['held', 'unnamed', 'out-of-sync', 'unscanned', 'lineage', 'team-flag'];

/** The seals a stored grant can name: pmd-contracts' `SEEDED_SEALS`, spelled out for the same reason and held equal by the same spec. */
export const SEEDED_RECORD_SEALS: readonly SeededSeal[] = [0, 1, 2, 3, 4, 5];

// ── the tolerant reader ────────────────────────────────────────────────────

function whole(value: unknown, min = 0): number | null {
    return typeof value === 'number' && Number.isFinite(value) && value >= min ? Math.floor(value) : null;
}

function strings(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

function teamMemberOf(raw: unknown): SeededTeamMember | null {
    if (!isRecord(raw)) return null;
    const level = whole(raw['level'], 1);
    const dexNo = whole(raw['dexNo'], 0);
    if (typeof raw['rosterId'] !== 'string' || typeof raw['species'] !== 'string' || level === null || dexNo === null) {
        return null;
    }
    const links = raw['moveLinks'];
    const held = raw['heldItem'];
    return {
        rosterId: raw['rosterId'],
        species: raw['species'],
        dexNo,
        level,
        xp: whole(raw['xp']) ?? 0,
        moves: strings(raw['moves']),
        ...(Array.isArray(links) ? { moveLinks: links.map(link => link === true) } : {}),
        ...(typeof held === 'string' || held === null ? { heldItem: held } : {}),
    };
}

function checkpointOf(raw: unknown): SeededCheckpoint | undefined {
    if (!isRecord(raw)) return undefined;
    const floor = whole(raw['floor'], 1);
    const belly = typeof raw['belly'] === 'number' && Number.isFinite(raw['belly']) ? raw['belly'] : null;
    if (floor === null || belly === null || !Array.isArray(raw['inventory'])) return undefined;
    const inventory = raw['inventory'].flatMap(entry => {
        if (!isRecord(entry) || typeof entry['itemKey'] !== 'string') return [];
        const count = whole(entry['count'], 1);
        if (count === null) return [];
        return [{ itemKey: entry['itemKey'], count, ...(entry['sticky'] === true ? { sticky: true } : {}) }];
    });
    const party = Array.isArray(raw['party'])
        ? raw['party'].flatMap(entry => {
              if (!isRecord(entry) || typeof entry['rosterId'] !== 'string') return [];
              const hp = whole(entry['hp']);
              const maxHp = whole(entry['maxHp'], 1);
              if (hp === null || maxHp === null) return [];
              const pp = Array.isArray(entry['pp']) ? entry['pp'].map(value => whole(value) ?? 0) : [];
              return [{ rosterId: entry['rosterId'], hp, maxHp, pp }];
          })
        : undefined;
    const team = Array.isArray(raw['team'])
        ? raw['team'].map(teamMemberOf).filter((member): member is SeededTeamMember => member !== null)
        : undefined;
    const maxBellyRaise = whole(raw['maxBellyRaise']);
    const money = whole(raw['money']);
    return {
        floor,
        belly,
        inventory,
        ...(party ? { party } : {}),
        ...(team ? { team } : {}),
        turnCount: whole(raw['turnCount']) ?? 0,
        ...(maxBellyRaise !== null ? { maxBellyRaise } : {}),
        ...(money !== null ? { money } : {}),
    };
}

function recordingOf(raw: unknown): SeededRecording | undefined {
    if (!isRecord(raw) || typeof raw['attemptKey'] !== 'string' || !raw['attemptKey']) return undefined;
    return { attemptKey: raw['attemptKey'] };
}

function grantOf(raw: unknown): SeededGrant | undefined {
    if (!isRecord(raw)) return undefined;
    const seal = SEEDED_RECORD_SEALS.find(known => known === raw['seal']);
    if (seal === undefined) return undefined;
    const items = Array.isArray(raw['items'])
        ? raw['items'].flatMap(entry => {
              if (!isRecord(entry) || typeof entry['itemId'] !== 'string') return [];
              const qty = whole(entry['qty'], 1);
              return qty === null ? [] : [{ itemId: entry['itemId'], qty }];
          })
        : [];
    return { seal, vaultPoke: whole(raw['vaultPoke']) ?? 0, items, badges: strings(raw['badges']) };
}

function resultRecordingOf(raw: unknown): SeededResultRecording | undefined {
    const recording = recordingOf(raw);
    if (!recording || !isRecord(raw)) return undefined;
    const { attemptKey } = recording;
    if (raw['state'] === 'pending') return { attemptKey, state: 'pending' };
    if (raw['state'] === 'recorded') {
        const timeMs = whole(raw['timeMs']);
        const team = SEEDED_RECORD_TEAMS.find(verdict => verdict === raw['team']);
        const reward = grantOf(raw['reward']);
        return timeMs === null
            ? undefined
            : { attemptKey, state: 'recorded', timeMs, ...(team ? { team } : {}), ...(reward ? { reward } : {}) };
    }
    if (raw['state'] === 'refused' && typeof raw['code'] === 'string') return { attemptKey, state: 'refused', code: raw['code'] };
    return undefined;
}

/**
 * A stored seed and generator: both, or the generator alone (the public
 * seed). A seed with no generator would lay floors no server released, so it
 * is dropped.
 */
function floorsOf(raw: Record<string, unknown>): { seed?: number; generatorVersion?: number } {
    const seed = whole(raw['seed']);
    const generatorVersion = whole(raw['generatorVersion'], 1);
    if (generatorVersion === null) return {};
    return seed === null ? { generatorVersion } : { seed, generatorVersion };
}

/** The server's marks. They mean nothing on an attempt the server never opened. */
function marksOf(raw: Record<string, unknown>, recorded: boolean): { rewarded?: true; paidBefore?: true } {
    if (!recorded || raw['rewarded'] !== true) return {};
    return raw['paidBefore'] === true ? { rewarded: true, paidBefore: true } : { rewarded: true };
}

function attemptOf(raw: unknown): SeededAttempt | undefined {
    if (!isRecord(raw) || typeof raw['key'] !== 'string' || !raw['key']) return undefined;
    const salt = raw['salt'];
    const checkpoint = checkpointOf(raw['checkpoint']);
    const recording = recordingOf(raw['recording']);
    return {
        key: raw['key'],
        salt: typeof salt === 'number' && Number.isInteger(salt) ? salt : null,
        startedAt: typeof raw['startedAt'] === 'string' ? raw['startedAt'] : '',
        floor: whole(raw['floor'], 1) ?? 1,
        turns: whole(raw['turns']) ?? 0,
        elapsedMs: whole(raw['elapsedMs']) ?? 0,
        team: strings(raw['team']),
        ...(checkpoint ? { checkpoint } : {}),
        ...floorsOf(raw),
        ...(recording ? { recording } : {}),
        ...marksOf(raw, recording !== undefined),
    };
}

function resultOf(raw: unknown): SeededResult | undefined {
    if (!isRecord(raw) || typeof raw['key'] !== 'string' || !raw['key']) return undefined;
    const end = raw['end'];
    const floor = whole(raw['floor'], 1);
    if (floor === null || typeof end !== 'string' || !SEEDED_ENDS.includes(end as SeededEnd)) return undefined;
    const recording = resultRecordingOf(raw['recording']);
    return {
        key: raw['key'],
        floor,
        turns: whole(raw['turns']) ?? 0,
        elapsedMs: whole(raw['elapsedMs']) ?? 0,
        end: end as SeededEnd,
        team: strings(raw['team']),
        at: typeof raw['at'] === 'string' ? raw['at'] : '',
        ...floorsOf(raw),
        ...(recording ? { recording } : {}),
        ...marksOf(raw, recording !== undefined),
    };
}

function modeRecordOf(raw: unknown): SeededModeRecord | undefined {
    if (!isRecord(raw)) return undefined;
    const attempt = attemptOf(raw['attempt']);
    const result = resultOf(raw['result']);
    const best = resultOf(raw['best']);
    return {
        ...(attempt ? { attempt } : {}),
        ...(result ? { result } : {}),
        ...(best ? { best } : {}),
    };
}

/**
 * The seeded record from whatever the save holds: a field this build cannot
 * read is dropped, never thrown on. The save's `townRecords` is opaque to
 * the server (`z.unknown()`), so nothing upstream checked it.
 */
export function seededRecordOf(raw: unknown): PmdSeededRecord {
    if (!isRecord(raw)) return {};
    const daily = modeRecordOf(raw['daily']);
    const weekly = modeRecordOf(raw['weekly']);
    return { ...(daily ? { daily } : {}), ...(weekly ? { weekly } : {}) };
}

// ── reading ────────────────────────────────────────────────────────────────

/**
 * Where `mode` stands for `key` (a day key for the daily, a week key for the
 * weekly). An exact key match, as `digPlayed` is: a record of another day or
 * week is not this one's, ahead or behind.
 *
 * - The daily is `done` once today's attempt has a result, `in-progress`
 *   while today's attempt is in play, else `open`.
 * - The weekly is never `done` (its attempts are unlimited): `in-progress`
 *   while this week's attempt is in play, else `open`.
 */
export function seededStatus(record: PmdSeededRecord, mode: SeededMode, key: string): SeededStatus {
    const own = record[mode];
    if (!key || !own) return { kind: 'open' };
    if (mode === 'daily' && own.result?.key === key) return { kind: 'done', result: own.result };
    if (own.attempt?.key === key) return { kind: 'in-progress', attempt: own.attempt };
    return { kind: 'open' };
}

/** The weekly's best attempt of week `key`, or null when the week has none finished. */
export function seededWeeklyBest(record: PmdSeededRecord, key: string): SeededResult | null {
    const best = record.weekly?.best;
    return best && best.key === key ? best : null;
}

/**
 * Is `a` a better attempt than `b`? Deeper first (the run is ranked by
 * depth, doc 87 §1), then a clear over a stop on the same floor, then the
 * faster time, then fewer turns. A missing `b` loses to anything.
 */
export function betterSeededResult(a: SeededResult, b: SeededResult | null | undefined): boolean {
    if (!b) return true;
    if (a.floor !== b.floor) return a.floor > b.floor;
    const aCleared = a.end === 'cleared';
    if (aCleared !== (b.end === 'cleared')) return aCleared;
    if (a.elapsedMs !== b.elapsedMs) return a.elapsedMs < b.elapsedMs;
    return a.turns < b.turns;
}

// ── a day or week that started again (doc 87 §12) ───────────────────────────

/** What of a released day or week says which floors it is played on now (the contract's `SeededRelease`). */
export interface SeededFloorsNow {
    readonly key: string;
    readonly generatorVersion: number;
    readonly seed: number;
    readonly restartedAt?: string | undefined;
}

/** The generator of an attempt that names none: every build that left it out laid 22 or older. */
const UNSAID_GENERATOR = 22;

/** Whether `played` is of `now`'s key on floors that key is no longer played on. */
function onEarlierFloors(played: Pick<SeededAttempt, 'key' | 'seed' | 'generatorVersion'> | undefined, now: SeededFloorsNow): boolean {
    if (played?.key !== now.key) return false;
    if ((played.generatorVersion ?? UNSAID_GENERATOR) !== now.generatorVersion) return true;
    // The same generator taken back and used again has another seed.
    return now.restartedAt !== undefined && played.seed !== undefined && played.seed !== now.seed;
}

/**
 * The record without what was played before a day or week started again on
 * other floors: an attempt in play (it takes no more reports, and this build
 * could not lay its floors), a result, and the weekly's best. The day is
 * open again, as it is on the server.
 *
 * Only for a run this build plays: on a build older or newer than `now`, the
 * record is as it was, and the gate says why the run cannot start. The same
 * object back when nothing is left behind.
 */
export function withoutEarlierFloors(
    record: PmdSeededRecord,
    now: { readonly daily: SeededFloorsNow; readonly weekly: SeededFloorsNow } | null | undefined,
    build: number,
): PmdSeededRecord {
    if (!now) return record;
    let settled = record;
    for (const mode of ['daily', 'weekly'] as const) {
        const own = record[mode];
        const floors = now[mode];
        if (!own || floors.generatorVersion !== build) continue;
        const { attempt, result, best } = own;
        if (![attempt, result, best].some(played => onEarlierFloors(played, floors))) continue;
        settled = withMode(settled, mode, {
            ...(attempt && !onEarlierFloors(attempt, floors) ? { attempt } : {}),
            ...(result && !onEarlierFloors(result, floors) ? { result } : {}),
            ...(best && !onEarlierFloors(best, floors) ? { best } : {}),
        });
    }
    return settled;
}

// ── writing ────────────────────────────────────────────────────────────────

function withMode(record: PmdSeededRecord, mode: SeededMode, next: SeededModeRecord): PmdSeededRecord {
    return { ...record, [mode]: next };
}

/**
 * Begin an attempt, and say whether it began. The record comes back
 * unchanged (the same object) when it did not:
 *
 * - **The daily, once a day** (doc 87 §7 Q4): refused while today has an
 *   attempt in play or finished. The one in play is resumed instead
 *   (`seededStatus`), never begun again.
 * - **The weekly**: refused only while this week's attempt is in play (it
 *   is resumed instead). A finished week begins again freely.
 *
 * An attempt of another day or week left in the record is replaced: it is
 * not today's, and nothing resumes it.
 */
export function beginSeededAttempt(
    record: PmdSeededRecord,
    mode: SeededMode,
    attempt: SeededAttempt,
): { record: PmdSeededRecord; began: boolean } {
    if (seededStatus(record, mode, attempt.key).kind !== 'open') return { record, began: false };
    const own = record[mode] ?? {};
    return { record: withMode(record, mode, { ...own, attempt }), began: true };
}

/**
 * Fold a floor's checkpoint into the attempt in play. Ignored (the same
 * object back) when no attempt of `key` is in play: a checkpoint that
 * outlived its attempt (the result already written) must not revive it.
 * The deepest floor only moves down.
 */
export function checkpointSeededAttempt(
    record: PmdSeededRecord,
    mode: SeededMode,
    key: string,
    checkpoint: SeededCheckpoint,
    elapsedMs: number,
): PmdSeededRecord {
    const own = record[mode];
    const attempt = own?.attempt;
    if (!own || !attempt || attempt.key !== key) return record;
    return withMode(record, mode, {
        ...own,
        attempt: {
            ...attempt,
            floor: Math.max(attempt.floor, checkpoint.floor),
            turns: Math.max(0, Math.floor(checkpoint.turnCount)),
            elapsedMs: Math.max(0, Math.floor(elapsedMs)),
            ...(checkpoint.team && checkpoint.team.length > 0 ? { team: checkpoint.team.map(member => member.species) } : {}),
            checkpoint,
        },
    });
}

/**
 * Record a finished attempt and close the one in play. Returns the record
 * and whether the result was written.
 *
 * - **The daily** writes today's result once: a day that already has one
 *   comes back unchanged, so a second ending (another tab) cannot replace
 *   it. It is written even with no attempt in play (a begin whose write
 *   failed), because the run was played and the day is spent.
 * - **The weekly** writes the last result, and the best of its week when
 *   this one is better (`betterSeededResult`), or the first of a new week.
 */
export function finishSeededAttempt(
    record: PmdSeededRecord,
    mode: SeededMode,
    result: SeededResult,
): { record: PmdSeededRecord; recorded: boolean } {
    const own = record[mode] ?? {};
    if (mode === 'daily' && own.result?.key === result.key) return { record, recorded: false };
    const closesAttempt = own.attempt?.key === result.key;
    const { attempt: _closed, ...rest } = own;
    const next: SeededModeRecord = { ...(closesAttempt ? rest : own), result };
    if (mode === 'weekly') {
        const best = own.best && own.best.key === result.key ? own.best : null;
        if (betterSeededResult(result, best)) next.best = result;
    }
    return { record: withMode(record, mode, next), recorded: true };
}

// ── a recorded attempt's end (SR-5) ────────────────────────────────────────

/** One end still owed to the server: the mode, and the result whose end it is. */
export interface SeededPendingEnd {
    readonly mode: SeededMode;
    readonly result: SeededResult;
    readonly attemptKey: string;
}

/**
 * Every recorded end the server has not answered yet (`state: 'pending'`),
 * one per attempt: the daily's result, the weekly's last and its best (the
 * same attempt is listed once).
 */
export function seededPendingEnds(record: PmdSeededRecord): SeededPendingEnd[] {
    const ends: SeededPendingEnd[] = [];
    const seen = new Set<string>();
    for (const mode of ['daily', 'weekly'] as const) {
        const own = record[mode];
        for (const result of [own?.result, own?.best]) {
            const recording = result?.recording;
            if (!result || recording?.state !== 'pending' || seen.has(recording.attemptKey)) continue;
            seen.add(recording.attemptKey);
            ends.push({ mode, result, attemptKey: recording.attemptKey });
        }
    }
    return ends;
}

/**
 * Settle a recorded end: every result of `mode` that carries `attemptKey`
 * (the last, and the weekly's best when it is the same attempt) takes the
 * server's answer. Pass `pending` to leave it owed. The same object back
 * when no result carries the key.
 */
export function settleSeededEnd(
    record: PmdSeededRecord,
    mode: SeededMode,
    recording: SeededResultRecording,
): PmdSeededRecord {
    const own = record[mode];
    if (!own) return record;
    const settle = (result: SeededResult | undefined): SeededResult | undefined =>
        result?.recording?.attemptKey === recording.attemptKey ? { ...result, recording } : result;
    const result = settle(own.result);
    const best = settle(own.best);
    if (result === own.result && best === own.best) return record;
    return withMode(record, mode, {
        ...own,
        ...(result ? { result } : {}),
        ...(best ? { best } : {}),
    });
}
