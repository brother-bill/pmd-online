/**
 * The Stadium's song clock (doc 72 §4): where the song IS, for the note
 * highway and the judge, from the audio and not from frames.
 *
 * Three corrections, each a pure function or a small state machine so the
 * spec can drive it with a fake clock:
 *
 * 1. **Smoothing.** `HTMLMediaElement.currentTime` is the audio clock, but it
 *    arrives in steps: a few ms in Chrome, up to tens in Firefox and Safari,
 *    and frozen for the length of a task. Reading it raw each frame makes
 *    notes judder and a press judged between two steps lands early or late
 *    by the step. `AudioClockFilter` keeps a line `song = anchor + (perf −
 *    perfAnchor) × rate` through the readings, nudged a share of each
 *    reading's error, snapped when a reading is far off (a seek, a stall).
 *    It never runs backwards between snaps.
 * 2. **Output latency.** The element's position is what the browser has
 *    handed the audio device, not what the player hears. `heardMs` takes
 *    away the latency the AudioContext reports (`outputLatency +
 *    baseLatency`), capped, and the player's own calibration offset.
 * 3. **Press time.** A key's `KeyboardEvent.timeStamp` is on the same
 *    `performance.now()` clock, so `AudioClockFilter.at(stamp)` judges a press
 *    at the moment it happened rather than on the next frame's reading.
 */
import { BALANCE } from '../../../shared/config/balance.config';
import { clamp } from '../../../shared/lib/util/clamp';

export interface AudioClockConfig {
    smoothingGain: number;
    resyncMs: number;
}

/** A smoothed, monotonic song clock through raw audio readings. */
export class AudioClockFilter {
    private anchorPerf = 0;
    private anchorSong = 0;
    private rate = 1;
    private primed = false;
    private lastOut = Number.NEGATIVE_INFINITY;
    /** Snaps taken since `reset` — a seek, a stall recovered, the first reading. */
    snaps = 0;

    constructor(private readonly cfg: AudioClockConfig = BALANCE.stadiumClock) {}

    reset(): void {
        this.primed = false;
        this.lastOut = Number.NEGATIVE_INFINITY;
        this.snaps = 0;
    }

    get ready(): boolean {
        return this.primed;
    }

    /**
     * Feed one raw reading (`songMs` read at `perfMs`, playing at `rate`) and
     * get the smoothed song position for `perfMs`.
     */
    sample(songMs: number, perfMs: number, rate = 1): number {
        if (!this.primed) {
            this.snap(songMs, perfMs, rate);
            return songMs;
        }
        if (rate !== this.rate) {
            // A drift-correction nudge changes the slope, not the position:
            // re-anchor where the line is now and carry on at the new rate.
            this.anchorSong = this.at(perfMs);
            this.anchorPerf = perfMs;
            this.rate = rate;
        }
        const predicted = this.at(perfMs);
        const error = songMs - predicted;
        if (Math.abs(error) > this.cfg.resyncMs) {
            this.snap(songMs, perfMs, rate);
            return songMs;
        }
        // Re-anchor on the nudged prediction: the slope stays the rate, the
        // offset walks a share of the error each reading.
        this.anchorPerf = perfMs;
        this.anchorSong = predicted + error * this.cfg.smoothingGain;
        const out = Math.max(this.anchorSong, this.lastOut);
        this.anchorSong = out;
        this.lastOut = out;
        return out;
    }

    /** The smoothed song position at any `performance.now()` time (an input event's stamp). */
    at(perfMs: number): number {
        if (!this.primed) return Number.NaN;
        return this.anchorSong + (perfMs - this.anchorPerf) * this.rate;
    }

    private snap(songMs: number, perfMs: number, rate: number): void {
        this.anchorPerf = perfMs;
        this.anchorSong = songMs;
        this.rate = rate;
        this.primed = true;
        this.lastOut = songMs;
        this.snaps++;
    }
}

/**
 * What the player hears, from where the element is: the device's output
 * latency (capped — a context that reports nonsense must not move the notes
 * by a second) and the player's calibration taken away.
 *
 * Positive `calibrationMs` means "my audio arrives later than the game thinks"
 * (a Bluetooth headset, a TV): the notes are held back by that much, so they
 * reach the receptor when the sound reaches the ear.
 */
export function heardMs(
    elementMs: number,
    outputLatencyMs: number,
    calibrationMs: number,
    maxLatencyMs: number = BALANCE.stadiumClock.maxOutputLatencyMs,
): number {
    const latency = Number.isFinite(outputLatencyMs) ? clamp(outputLatencyMs, 0, maxLatencyMs) : 0;
    const calibration = Number.isFinite(calibrationMs) ? calibrationMs : 0;
    return elementMs - latency - calibration;
}

/** A calibration value as the setting stores it: whole steps inside the range. */
export function normalizeCalibration(
    value: unknown,
    cfg: { calibrationMinMs: number; calibrationMaxMs: number; calibrationStepMs: number } = BALANCE.stadiumClock,
): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
    const stepped = Math.round(value / cfg.calibrationStepMs) * cfg.calibrationStepMs;
    return clamp(stepped, cfg.calibrationMinMs, cfg.calibrationMaxMs);
}

/**
 * One line of the drift log: where the clock put a beat against where the
 * chart says it is. `expectedMs` is the grid time of the beat the clock just
 * crossed; `clockMs` the clock's reading on the frame it crossed it (so the
 * error is at most one frame late, never early); `rawMs` the element's own
 * reading on that frame. A healthy run shows `clockMs − expectedMs` within a
 * frame (0..17 ms at 60 Hz) and `rawMs − clockMs` within the filter's step,
 * with no trend across the song.
 */
export interface DriftSample {
    beat: number;
    expectedMs: number;
    clockMs: number;
    rawMs: number;
    /** The AudioContext's own clock advanced since the run began, ms — an independent witness. */
    contextMs: number | null;
}

/** Median, max and the least-squares trend (ms per minute) of a drift log's clock − expected. */
export function summarizeDrift(samples: readonly DriftSample[]): {
    count: number;
    medianMs: number;
    maxAbsMs: number;
    trendMsPerMin: number;
    rawVsClockMaxMs: number;
} {
    if (samples.length === 0) return { count: 0, medianMs: 0, maxAbsMs: 0, trendMsPerMin: 0, rawVsClockMaxMs: 0 };
    const errors = samples.map(s => s.clockMs - s.expectedMs);
    const sorted = [...errors].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    const medianMs = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
    const xs = samples.map(s => s.expectedMs / 60_000);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = errors.reduce((a, b) => a + b, 0) / errors.length;
    let num = 0;
    let den = 0;
    xs.forEach((x, i) => {
        num += (x - mx) * (errors[i]! - my);
        den += (x - mx) ** 2;
    });
    return {
        count: samples.length,
        medianMs,
        maxAbsMs: Math.max(...errors.map(Math.abs)),
        trendMsPerMin: den > 0 ? num / den : 0,
        rawVsClockMaxMs: Math.max(...samples.map(s => Math.abs(s.rawMs - s.clockMs))),
    };
}
