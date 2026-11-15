/**
 * The Stadium chart format, v2 (doc 72) — what `scripts/rhythm-chart/
 * build_chart.py` writes into `public/beatmaps/<id>.json`, and the validator
 * that holds every chart to it.
 *
 * ```json
 * {
 *   "format": "pmd-rhythm-chart", "version": 2,
 *   "id": "stadium-rave", "title": "Stadium Rave",
 *   "titleKey": "story.rhythm.chart.stadiumRave",
 *   "credit": "\"Stadium Rave A\" by Mark Governor (APM Music)",
 *   "audio": { "track": "custom/stadium-rave", "durationMs": 154360, "sha256": "…" },
 *   "timing": { "bpm": 125.0267, "offsetMs": 338.4, "beatsPerBar": 4,
 *               "downbeatBeat": 2, "tempoChanges": [] },
 *   "playableMs": 60000,
 *   "preview": { "startMs": 18574, "lengthMs": 15000 },
 *   "sections": [{ "name": "intro", "startMs": 0, "endMs": 8977, "bars": 4, "energy": 0.47 }],
 *   "difficulties": {
 *     "normal": { "notes": [[338, "down", "tap"], [1298, "left", "hold", 480]] }
 *   },
 *   "generator": { … analysis, informational … }
 * }
 * ```
 *
 * - **Times are integer-or-decimal milliseconds from the first sample of the
 *   audio file**, never from the first note. `offsetMs` is where beat 0 is.
 * - **A note is `[timeMs, lane, type]`**, plus `lengthMs` for a `hold`. Lanes
 *   are `RHYTHM_LANES` by NAME, so a chart reads left-to-right as a player
 *   sees it and cannot silently transpose.
 * - `tempoChanges` is a piecewise tempo map (`[{ atMs, bpm }]`), empty for a
 *   song on one grid. `sections` must tile the song in order.
 * - `generator` is free-form evidence (librosa version, residuals, section
 *   fits) and is never read by the game.
 *
 * `validateRhythmChart` is STRICT: a chart with one bad row fails with every
 * reason listed, because a chart is authored offline and a bad one should be
 * caught by `pnpm run rhythm:validate` and the spec, not dropped quietly in a
 * player's browser. (The v1 reader in `beatmap.ts` stays lenient for the old
 * shape.)
 */
import { RHYTHM, RHYTHM_LANES, type RhythmLane } from '../config/rhythm.config';
import { isRecord } from '../../../shared/lib/util/is-record';

export const RHYTHM_CHART_FORMAT = 'pmd-rhythm-chart';
export const RHYTHM_CHART_VERSION = 2;

export const RHYTHM_DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type RhythmDifficulty = (typeof RHYTHM_DIFFICULTIES)[number];

export const RHYTHM_SECTION_NAMES = ['intro', 'verse', 'build', 'drop', 'break', 'outro'] as const;
export type RhythmSectionName = (typeof RHYTHM_SECTION_NAMES)[number];

export type RhythmChartNote =
    | readonly [timeMs: number, lane: RhythmLane, type: 'tap']
    | readonly [timeMs: number, lane: RhythmLane, type: 'hold', lengthMs: number];

export interface RhythmTempoChange {
    atMs: number;
    bpm: number;
}

export interface RhythmChartSection {
    name: RhythmSectionName;
    startMs: number;
    endMs: number;
    bars?: number;
    energy?: number;
}

export interface RhythmChartV2 {
    format: typeof RHYTHM_CHART_FORMAT;
    version: typeof RHYTHM_CHART_VERSION;
    id: string;
    title: string;
    titleKey?: string;
    credit: string;
    audio: { track: string; durationMs: number; sha256?: string };
    timing: {
        bpm: number;
        offsetMs: number;
        beatsPerBar: number;
        downbeatBeat?: number;
        tempoChanges: readonly RhythmTempoChange[];
    };
    playableMs?: number;
    preview: { startMs: number; lengthMs: number };
    sections: readonly RhythmChartSection[];
    difficulties: Partial<Record<RhythmDifficulty, { notes: readonly RhythmChartNote[] }>>;
    generator?: unknown;
}

export type RhythmChartVerdict = { ok: true; chart: RhythmChartV2 } | { ok: false; errors: string[] };

/** Bounds that are wire/sanity limits, not tuning: an hour of song, 20..400 BPM. */
const LIMITS = { durationMs: 3_600_000, minBpm: 20, maxBpm: 400, maxNotes: 20_000 } as const;

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TRACK = /^[a-z0-9_-]+\/[a-z0-9_.-]+$/i;

const LANES = new Set<string>(RHYTHM_LANES);

function finiteIn(value: unknown, min: number, max: number): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function text(value: unknown, max = 200): value is string {
    return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

/**
 * Hold a parsed JSON value to the v2 format. Every problem is reported (with a
 * path), so one run of `rhythm:validate` lists them all.
 */
export function validateRhythmChart(raw: unknown): RhythmChartVerdict {
    const errors: string[] = [];
    const fail = (path: string, why: string) => errors.push(`${path}: ${why}`);
    if (!isRecord(raw)) return { ok: false, errors: ['chart: not an object'] };

    if (raw['format'] !== RHYTHM_CHART_FORMAT) fail('format', `must be "${RHYTHM_CHART_FORMAT}"`);
    if (raw['version'] !== RHYTHM_CHART_VERSION) fail('version', `must be ${RHYTHM_CHART_VERSION}`);
    if (typeof raw['id'] !== 'string' || !ID.test(raw['id'])) fail('id', 'kebab-case id required');
    if (!text(raw['title'])) fail('title', 'required');
    if (raw['titleKey'] !== undefined && !(typeof raw['titleKey'] === 'string' && raw['titleKey'].startsWith('story.'))) {
        fail('titleKey', 'must be a story.* i18n key');
    }
    if (!text(raw['credit'], 400)) fail('credit', 'required (artist / source / licence)');

    const audio = raw['audio'];
    let durationMs = 0;
    if (!isRecord(audio)) {
        fail('audio', 'required');
    } else {
        if (typeof audio['track'] !== 'string' || !TRACK.test(audio['track'])) fail('audio.track', 'a <game>/<slug> track id');
        if (!finiteIn(audio['durationMs'], 1, LIMITS.durationMs)) fail('audio.durationMs', 'positive ms');
        else durationMs = audio['durationMs'];
        if (audio['sha256'] !== undefined && !(typeof audio['sha256'] === 'string' && /^[0-9a-f]{64}$/.test(audio['sha256']))) {
            fail('audio.sha256', 'hex sha256');
        }
    }

    const timing = raw['timing'];
    if (!isRecord(timing)) {
        fail('timing', 'required');
    } else {
        if (!finiteIn(timing['bpm'], LIMITS.minBpm, LIMITS.maxBpm)) fail('timing.bpm', `${LIMITS.minBpm}..${LIMITS.maxBpm}`);
        if (!finiteIn(timing['offsetMs'], 0, durationMs || LIMITS.durationMs)) fail('timing.offsetMs', 'inside the song');
        if (!finiteIn(timing['beatsPerBar'], 1, 16) || !Number.isInteger(timing['beatsPerBar'])) fail('timing.beatsPerBar', '1..16');
        if (timing['downbeatBeat'] !== undefined &&
            !(Number.isInteger(timing['downbeatBeat']) && finiteIn(timing['downbeatBeat'], 0, 15))) {
            fail('timing.downbeatBeat', 'a beat index inside the bar');
        }
        const changes = timing['tempoChanges'];
        if (!Array.isArray(changes)) {
            fail('timing.tempoChanges', 'an array (empty for one tempo)');
        } else {
            let last = -1;
            changes.forEach((change, i) => {
                if (!isRecord(change) || !finiteIn(change['atMs'], 0, durationMs || LIMITS.durationMs) ||
                    !finiteIn(change['bpm'], LIMITS.minBpm, LIMITS.maxBpm)) {
                    fail(`timing.tempoChanges[${i}]`, '{ atMs, bpm } inside the song');
                    return;
                }
                if ((change['atMs'] as number) <= last) fail(`timing.tempoChanges[${i}]`, 'not ascending');
                last = change['atMs'] as number;
            });
        }
    }

    if (raw['playableMs'] !== undefined && !finiteIn(raw['playableMs'], 1, durationMs || LIMITS.durationMs)) {
        fail('playableMs', 'positive ms inside the song');
    }

    const preview = raw['preview'];
    if (!isRecord(preview) || !finiteIn(preview['startMs'], 0, durationMs || LIMITS.durationMs) ||
        !finiteIn(preview['lengthMs'], 1, 60_000)) {
        fail('preview', '{ startMs, lengthMs } inside the song');
    }

    const sections = raw['sections'];
    if (!Array.isArray(sections) || sections.length === 0) {
        fail('sections', 'a non-empty array');
    } else {
        let cursor = 0;
        sections.forEach((section, i) => {
            const path = `sections[${i}]`;
            if (!isRecord(section) || !RHYTHM_SECTION_NAMES.includes(section['name'] as RhythmSectionName)) {
                fail(path, `name one of ${RHYTHM_SECTION_NAMES.join('/')}`);
                return;
            }
            const start = section['startMs'];
            const end = section['endMs'];
            if (!finiteIn(start, 0, LIMITS.durationMs) || !finiteIn(end, 0, LIMITS.durationMs) || end <= start) {
                fail(path, 'startMs < endMs');
                return;
            }
            if (start !== cursor) fail(path, `starts at ${start}, the previous section ended at ${cursor}`);
            cursor = end;
        });
        if (durationMs && cursor !== durationMs) fail('sections', `end at ${cursor}, the song at ${durationMs}`);
    }

    const difficulties = raw['difficulties'];
    if (!isRecord(difficulties)) {
        fail('difficulties', 'required');
    } else {
        const named = Object.keys(difficulties);
        if (!named.includes('normal')) fail('difficulties.normal', 'required (the one every run plays by default)');
        for (const name of named) {
            if (!RHYTHM_DIFFICULTIES.includes(name as RhythmDifficulty)) {
                fail(`difficulties.${name}`, `unknown difficulty (${RHYTHM_DIFFICULTIES.join('/')})`);
                continue;
            }
            const diff = difficulties[name];
            const notes = isRecord(diff) ? diff['notes'] : undefined;
            if (!Array.isArray(notes) || notes.length === 0 || notes.length > LIMITS.maxNotes) {
                fail(`difficulties.${name}.notes`, `1..${LIMITS.maxNotes} notes`);
                continue;
            }
            validateNotes(notes, `difficulties.${name}.notes`, durationMs, fail);
        }
    }

    return errors.length === 0 ? { ok: true, chart: raw as unknown as RhythmChartV2 } : { ok: false, errors };
}

function validateNotes(
    notes: readonly unknown[],
    path: string,
    durationMs: number,
    fail: (path: string, why: string) => void,
): void {
    let previous = -1;
    // When each lane is next free: a note may not start while its lane is
    // still inside the previous note's `good` window, or its hold.
    const laneFree = new Map<string, number>();
    notes.forEach((row, i) => {
        const at = `${path}[${i}]`;
        if (!Array.isArray(row) || (row.length !== 3 && row.length !== 4)) {
            fail(at, '[timeMs, lane, "tap"] or [timeMs, lane, "hold", lengthMs]');
            return;
        }
        const [time, lane, type, length] = row as unknown[];
        if (!finiteIn(time, 0, durationMs || LIMITS.durationMs)) {
            fail(at, 'time inside the song');
            return;
        }
        if (typeof lane !== 'string' || !LANES.has(lane)) {
            fail(at, `lane one of ${RHYTHM_LANES.join('/')}`);
            return;
        }
        if (type === 'tap') {
            if (row.length !== 3) fail(at, 'a tap has no length');
        } else if (type === 'hold') {
            if (!finiteIn(length, 50, 30_000)) fail(at, 'a hold needs lengthMs 50..30000');
        } else {
            fail(at, 'type "tap" or "hold"');
            return;
        }
        if (time < previous) fail(at, 'notes must be in time order');
        previous = time;
        const free = laneFree.get(lane);
        if (free !== undefined && time <= free) fail(at, `${lane} is still busy until ${Math.round(free)} ms`);
        const end = type === 'hold' && typeof length === 'number' ? time + length : time;
        laneFree.set(lane, end + RHYTHM.windows.good);
    });
}

/** The difficulty a chart plays when the caller asks for one it lacks. */
export function pickDifficulty(chart: RhythmChartV2, wanted: RhythmDifficulty): RhythmDifficulty {
    if (chart.difficulties[wanted]) return wanted;
    return chart.difficulties.normal ? 'normal' : (RHYTHM_DIFFICULTIES.find(d => chart.difficulties[d]) ?? 'normal');
}

/**
 * Beat `n`'s time in ms on the chart's tempo map (fractional n allowed). One
 * tempo: `offset + n × period`, computed, never accumulated. A piecewise map:
 * each segment starts where the previous one's beats run out.
 */
export function beatTimeMs(timing: RhythmChartV2['timing'], beat: number): number {
    const period = 60_000 / timing.bpm;
    const changes = timing.tempoChanges;
    if (changes.length === 0) return timing.offsetMs + beat * period;
    let t0 = timing.offsetMs;
    let b0 = 0;
    let p = period;
    for (const change of changes) {
        if (change.atMs <= t0) {
            p = 60_000 / change.bpm;
            continue;
        }
        const beatsHere = (change.atMs - t0) / p;
        if (beat <= b0 + beatsHere) break;
        b0 += beatsHere;
        t0 = change.atMs;
        p = 60_000 / change.bpm;
    }
    return t0 + (beat - b0) * p;
}
