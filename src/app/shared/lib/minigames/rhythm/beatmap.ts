/**
 * The beat map format (doc 26 §10.2) — v1.
 *
 * A chart is DATA, fetched from `public/beatmaps/<id>.json`, never a literal
 * in a scene. That split is the point of this file: the timings for Stadium
 * Rave come out of `scripts/beatmap.py` (spectral flux + autocorrelation over
 * the real mp3), and regenerating them must be a file swap and nothing else —
 * no TS edit, no rebuild of the game's logic, no spec churn.
 *
 * ## The wire shape
 *
 * ```json
 * {
 *   "version": 1,
 *   "id": "stadium-rave",
 *   "track": "custom/stadium-rave",
 *   "title": "Stadium Rave",
 *   "titleKey": "story.rhythm.chart.stadiumRave",
 *   "bpm": 125.0268, "beatSec": 0.479897, "offsetSec": 0.337,
 *   "durationSec": 154.36, "playableSec": 60,
 *   "lanes": ["down", "left", "right", "up"],
 *   "notes": [{ "t": 0.337, "lane": "down", "strength": 0.3841 }]
 * }
 * ```
 *
 * **Required:** `track` (the MusicService id, `<game>/<slug>`), `durationSec`,
 * and `notes`, each with `t` (seconds from the START OF THE AUDIO FILE, not
 * from the first note) and `lane`.
 *
 * **Optional and purely informational:** `version`, `id`, `title`, `titleKey`,
 * `bpm`, `beatSec`, `offsetSec`, `lanes`, `noteCount`, `generator`, and the
 * generator's `analysis` block (source digest, parameters, grid residuals). The game
 * plays correctly with every one of them absent — they exist so a human
 * reading the file, or a future editor, knows what it is looking at.
 *
 * **`playableSec`** is the one optional field with teeth, and it still is not
 * required: it is how much of itself a chart wants played. Stadium Rave is a
 * 154 s track and a 60 s game, and rather than cut the mp3 or hand-edit 147
 * notes out of a generated file, the chart says `"playableSec": 60` and
 * `clipBeatmap` does the rest. A chart that says nothing gets
 * `RHYTHM.runCapMs`, which is also the ceiling — see `clipBeatmap`.
 *
 * **`strength`** is the generator's normalized onset strength, 0..1. The game
 * must play correctly IGNORING it, and does: it is used only to draw a louder
 * note slightly brighter (`club-stage.ts` / the overlay), never in scoring.
 * A chart without it renders every note the same.
 *
 * ## Why seconds and not milliseconds
 *
 * The audio analysis works in seconds and so does `HTMLAudioElement.
 * currentTime`; converting once, here, at parse time, keeps every rounding
 * decision in one place. Everything downstream of `parseBeatmap` is integer
 * milliseconds.
 *
 * ## What the parser guarantees
 *
 * `parseBeatmap` is total: it never throws on a malformed row, it drops it.
 * A chart that arrives with a lane this build does not know, a NaN time or a
 * negative time loses those notes and keeps the rest — the same "a row this
 * build does not know is dropped on receive" discipline as the emote wire.
 * It throws only when there is no playable chart at all (no track, no notes).
 */
import { RHYTHM_LANES, type RhythmLane } from '../../../config/rhythm.config';

/** One arrow, normalized: integer ms from the start of the audio file. */
export interface BeatmapNote {
    /** Milliseconds from the start of the audio file. */
    timeMs: number;
    lane: RhythmLane;
    /** Onset strength 0..1, or 1 when the chart does not carry one. */
    strength: number;
}

/** A parsed, sorted, playable chart. */
export interface Beatmap {
    id: string;
    /** MusicService track id — `<game>/<slug>`, e.g. `custom/stadium-rave`. */
    track: string;
    /** i18n key for the song's name, when the chart names one. */
    titleKey?: string;
    /** Untranslated song name — the fallback when `titleKey` is absent. */
    title: string;
    durationMs: number;
    /** Ascending by `timeMs`; ties broken by lane order for determinism. */
    notes: readonly BeatmapNote[];
    /**
     * How much of itself this chart wants played, ms, when it says so
     * (`playableSec`). Optional metadata exactly like `bpm`: absent, the
     * run's own cap decides. It can only make a run SHORTER than
     * `RHYTHM.runCapMs` — see `clipBeatmap`.
     */
    playableMs?: number;
    /** Informational, for the results panel and for debugging a chart. */
    bpm?: number;
    generator?: string;
}

/** Where a chart lives. One place, so the fetch and the script agree. */
export function beatmapUrl(id: string): string {
    return `beatmaps/${id}.json`;
}

const LANES = new Set<string>(RHYTHM_LANES);

function isLane(value: unknown): value is RhythmLane {
    return typeof value === 'string' && LANES.has(value);
}

function finite(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Parse and normalize a chart. Total over note rows (bad rows are dropped),
 * throws only when the result would be unplayable.
 *
 * `fallbackId` names the chart when the file does not name itself — the id is
 * the file name, so the caller always has one.
 */
export function parseBeatmap(raw: unknown, fallbackId: string): Beatmap {
    if (!raw || typeof raw !== 'object') throw new Error('beatmap: not an object');
    const doc = raw as Record<string, unknown>;

    const track = typeof doc['track'] === 'string' ? doc['track'].trim() : '';
    if (!track) throw new Error('beatmap: missing track');

    const rawNotes = Array.isArray(doc['notes']) ? doc['notes'] : [];
    const notes: BeatmapNote[] = [];
    for (const entry of rawNotes) {
        if (!entry || typeof entry !== 'object') continue;
        const row = entry as Record<string, unknown>;
        const seconds = finite(row['t']);
        if (seconds === null || seconds < 0) continue;
        if (!isLane(row['lane'])) continue;
        const strength = finite(row['strength']);
        notes.push({
            timeMs: Math.round(seconds * 1000),
            lane: row['lane'],
            // Clamped rather than rejected: a generator that emits raw (not
            // normalized) strengths should still produce a playable chart.
            strength: strength === null ? 1 : Math.min(1, Math.max(0, strength)),
        });
    }
    if (notes.length === 0) throw new Error('beatmap: no playable notes');

    // Ascending by time; lane order breaks ties so two peers reading the same
    // file always hold the same array (the sort is not stable across engines).
    notes.sort(
        (a, b) => a.timeMs - b.timeMs || RHYTHM_LANES.indexOf(a.lane) - RHYTHM_LANES.indexOf(b.lane),
    );

    const lastNoteMs = notes[notes.length - 1]!.timeMs;
    const declaredDuration = finite(doc['durationSec']);
    const durationMs =
        declaredDuration !== null && declaredDuration > 0
            ? Math.round(declaredDuration * 1000)
            : lastNoteMs;

    const declaredPlayable = finite(doc['playableSec']);
    const playableMs =
        declaredPlayable !== null && declaredPlayable > 0
            ? Math.round(declaredPlayable * 1000)
            : undefined;

    const id = typeof doc['id'] === 'string' && doc['id'] ? doc['id'] : fallbackId;
    const title = typeof doc['title'] === 'string' && doc['title'] ? doc['title'] : id;
    const titleKey = typeof doc['titleKey'] === 'string' ? doc['titleKey'] : undefined;
    const bpm = finite(doc['bpm']) ?? undefined;
    const generator = typeof doc['generator'] === 'string' ? doc['generator'] : undefined;

    return {
        id,
        track,
        title,
        titleKey,
        // A chart whose notes run past its declared duration is a generator
        // bug, but the run must still cover every note it is going to draw.
        durationMs: Math.max(durationMs, lastNoteMs),
        notes,
        playableMs,
        bpm,
        generator,
    };
}

/**
 * The chart as a RUN will actually play it: every note past the playable
 * window dropped, and the duration pulled in to match (doc 26 §10.3a).
 *
 * This is how "the song is one minute" is implemented, and it is on purpose
 * that it happens HERE — before `RhythmMachine` ever sees the chart — rather
 * than as a stop condition inside the machine. A machine that simply stopped
 * at 60 s would still be holding 147 pending notes, and every one of them
 * would land in the tally as a miss: no full combo, a wrecked accuracy, and
 * a grade that says D for a flawless minute. Clipping the DATA keeps the
 * tally, the accuracy, the full-combo bonus and the payout all talking about
 * the same 60 seconds.
 *
 * The cap is a ceiling, not a target: a chart that declares its own, shorter
 * `playableSec` gets that, and a chart that declares a longer one still gets
 * the cap. So "one minute for now" holds for whatever lands in
 * `public/beatmaps/`, and lengthening the game is one config number.
 *
 * Returns the chart itself (not a copy) when there is nothing to drop, so a
 * chart that already fits costs nothing.
 */
export function clipBeatmap(chart: Beatmap, capMs: number): Beatmap {
    const requested = Math.min(
        chart.playableMs ?? Number.POSITIVE_INFINITY,
        capMs > 0 ? capMs : Number.POSITIVE_INFINITY,
    );
    if (!Number.isFinite(requested)) return chart;

    const notes = chart.notes;
    const last = notes[notes.length - 1];
    if (!last || last.timeMs <= requested) return chart;

    // A cap that lands before the first note would leave nothing to play.
    // Keep that note rather than shipping an empty chart: a one-note song is
    // a bug somebody can SEE, and a chart with no notes is a run that can
    // never start (`parseBeatmap` refuses one, and this must not manufacture
    // what it refuses).
    const kept = notes.filter(note => note.timeMs <= requested);
    const playable = kept.length > 0 ? kept : [notes[0]!];

    return {
        ...chart,
        notes: playable,
        durationMs: Math.max(
            playable[playable.length - 1]!.timeMs,
            Math.min(chart.durationMs, requested),
        ),
    };
}
