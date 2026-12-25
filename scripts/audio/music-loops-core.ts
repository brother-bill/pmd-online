/**
 * Where a music file repeats itself, measured from its samples
 * (`measure-music-loops.ts` runs this over the whole library).
 *
 * The library's files are soundtrack rips, in two shapes:
 *
 *  - **two passes and a fade** (Blue Rescue Team, Explorers of Sky): the
 *    intro, the loop twice, then about ten seconds fading out. Looped whole,
 *    the music dies away and starts over from its intro;
 *  - **one pass and a hard end** (Rescue Team DX): the intro, the loop once,
 *    and the first moments of the loop again. Looped whole, it jumps from
 *    there back into the intro.
 *
 * Either way the file holds the same music twice, one loop length apart, and
 * a player can go round for good by jumping back that far while both places
 * sound the same. `findLoop` finds the length: it compares the end of the
 * file (before any fade) with every earlier place by spectrum, which does not
 * mind that a console's sequencer never plays a pass sample for sample the
 * same, then settles the length to a fraction of a millisecond on the
 * waveform. `findSplice` picks the moment where the two passes agree best.
 */

/** The rate the search runs at, mono. */
export const LOOP_RATE = 16_000;
/** One spectrum every 20 ms. */
const HOP = 320;
const WINDOW = 2048;
const BANDS = 48;
const HOP_S = HOP / LOOP_RATE;

/** The shortest loop looked for, in seconds. */
const MIN_LOOP_S = 8;
/** Spectral agreement (1: identical) under which two places are not the same music. */
const SAME_MUSIC = 0.8;

export interface FoundLoop {
    /** Seconds from a place to the same place one pass later. */
    readonly lengthS: number;
    /** From here on the file repeats after `lengthS`. */
    readonly fromS: number;
    /** The end of the repeat at full level: where the fade starts, or the file's end. */
    readonly untilS: number;
    readonly shape: 'two passes, then a fade' | 'one pass and its overlap';
    /** Mean spectral agreement of the two passes, 0..1. */
    readonly agreement: number;
}

export interface Splice {
    /** The playing pass is left here (the crossfade's start). */
    readonly endS: number;
    /** The next pass is joined here: the same music, one loop earlier. */
    readonly startS: number;
    /** Waveform correlation of the two places around the splice, -1..1. */
    readonly match: number;
}

/** In-place radix-2 FFT of `WINDOW` points. */
const COS = Float64Array.from({ length: WINDOW / 2 }, (_, k) => Math.cos((2 * Math.PI * k) / WINDOW));
const SIN = Float64Array.from({ length: WINDOW / 2 }, (_, k) => -Math.sin((2 * Math.PI * k) / WINDOW));
function fft(re: Float64Array, im: Float64Array): void {
    for (let i = 1, j = 0; i < WINDOW; i++) {
        let bit = WINDOW >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) {
            [re[i], re[j]] = [re[j], re[i]];
            [im[i], im[j]] = [im[j], im[i]];
        }
    }
    for (let len = 2; len <= WINDOW; len <<= 1) {
        const half = len >> 1;
        const step = WINDOW / len;
        for (let i = 0; i < WINDOW; i += len) {
            for (let k = 0; k < half; k++) {
                const a = i + k;
                const b = a + half;
                const x = re[b] * COS[k * step] - im[b] * SIN[k * step];
                const y = re[b] * SIN[k * step] + im[b] * COS[k * step];
                re[b] = re[a] - x;
                im[b] = im[a] - y;
                re[a] += x;
                im[a] += y;
            }
        }
    }
}

const HANN = Float64Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW));
/** The band each FFT bin falls in: nine to the octave from 150 Hz, or -1. */
const BAND_OF = Int16Array.from({ length: WINDOW / 2 }, (_, k) => {
    const band = k === 0 ? -1 : Math.floor(9 * Math.log2((k * LOOP_RATE) / WINDOW / 150));
    return band >= 0 && band < BANDS ? band : -1;
});

interface Spectra {
    /** `count` rows of `BANDS`, each centered and of unit length, so a dot product is their agreement. */
    readonly rows: Float32Array;
    readonly count: number;
}

/** One row of `Spectra` from the power of each bin. */
function fillRow(rows: Float32Array, row: number, power: (bin: number) => number): void {
    const bands = new Float64Array(BANDS);
    for (let k = 1; k < WINDOW / 2; k++) if (BAND_OF[k] >= 0) bands[BAND_OF[k]] += power(k);
    const top = Math.max(...bands) + 1e-12;
    let mean = 0;
    for (let k = 0; k < BANDS; k++) {
        bands[k] = Math.max(-3.5, Math.log10(bands[k] / top + 1e-9));
        mean += bands[k] / BANDS;
    }
    let norm = 1e-9;
    for (let k = 0; k < BANDS; k++) norm += (bands[k] - mean) ** 2;
    for (let k = 0; k < BANDS; k++) rows[row * BANDS + k] = (bands[k] - mean) / Math.sqrt(norm);
}

/** The log spectrum every 20 ms, level taken out: a fading pass still agrees with a full one. */
function spectra(x: Float32Array): Spectra {
    const count = Math.max(0, Math.floor((x.length - WINDOW) / HOP) + 1);
    const rows = new Float32Array(count * BANDS);
    const re = new Float64Array(WINDOW);
    const im = new Float64Array(WINDOW);
    // Two real windows to one complex transform: the second rides in the imaginary part.
    for (let row = 0; row < count; row += 2) {
        const second = Math.min(row + 1, count - 1);
        for (let i = 0; i < WINDOW; i++) {
            re[i] = x[row * HOP + i] * HANN[i];
            im[i] = x[second * HOP + i] * HANN[i];
        }
        fft(re, im);
        fillRow(rows, row, k => (re[k] + re[WINDOW - k]) ** 2 + (im[k] - im[WINDOW - k]) ** 2);
        fillRow(rows, second, k => (im[k] + im[WINDOW - k]) ** 2 + (re[WINDOW - k] - re[k]) ** 2);
    }
    return { rows, count };
}

/** Agreement of spectrum `a` with spectrum `b`. */
function agreement({ rows }: Spectra, a: number, b: number): number {
    let sum = 0;
    for (let k = 0; k < BANDS; k++) sum += rows[a * BANDS + k] * rows[b * BANDS + k];
    return sum;
}

/** Mean agreement of the `size` spectra before `until` with those `lag` earlier, every `step`th. */
function meanAgreement(s: Spectra, until: number, lag: number, size: number, step = 1): number {
    let sum = 0;
    let n = 0;
    for (let i = 1; i <= size; i += step, n++) sum += agreement(s, until - i, until - i - lag);
    return sum / Math.max(1, n);
}

/** RMS of `x` from `fromS` for `lengthS`, in dBFS. */
export function levelDb(x: Float32Array, rate: number, fromS: number, lengthS: number): number {
    const from = Math.max(0, Math.round(fromS * rate));
    const to = Math.min(x.length, Math.round((fromS + lengthS) * rate));
    let sum = 0;
    for (let i = from; i < to; i++) sum += x[i] * x[i];
    return 10 * Math.log10(sum / Math.max(1, to - from) + 1e-12);
}

/** The level a track plays at: the median of its seconds, in dBFS. */
export function usualLevelDb(x: Float32Array, rate: number): number {
    const levels = Array.from({ length: Math.max(1, Math.floor(x.length / rate)) }, (_, s) => levelDb(x, rate, s, 1));
    return levels.sort((a, b) => a - b)[levels.length >> 1];
}

/** Correlation of the `size` samples from `at` with those `lag` earlier. */
function correlation(x: Float32Array, at: number, lag: number, size: number, step = 1): number {
    let ab = 0;
    let aa = 1e-12;
    let bb = 1e-12;
    for (let i = Math.max(at, lag); i < Math.min(at + size, x.length); i += step) {
        ab += x[i] * x[i - lag];
        aa += x[i] * x[i];
        bb += x[i - lag] * x[i - lag];
    }
    return ab / Math.sqrt(aa * bb);
}

/** The lag within `reach` samples of `lag` where the waveform agrees best. */
function bestLagNear(x: Float32Array, at: number, lag: number, size: number, reach: number, step = 1): { lag: number; match: number } {
    let best = { lag, match: -Infinity };
    for (let l = Math.max(1, lag - reach); l <= lag + reach; l++) {
        const match = correlation(x, at, l, size, step);
        if (match > best.match) best = { lag: l, match };
    }
    return best;
}

/** Samples between two readings of `onsets`: 2 ms. */
const ONSET_HOP = 32;

/** How sharply each of three bands (low, middle, high) is rising, every 2 ms of `size` samples from `at`. */
function onsets(x: Float32Array, at: number, size: number): Float32Array[] {
    const slots = Math.floor(size / ONSET_HOP);
    const level = [0, 1, 2].map(() => new Float32Array(slots));
    const power = [0, 0, 0];
    let low = 0;
    let middle = 0;
    // A tenth of a second of run-up, so the filters have settled by the first reading.
    for (let i = Math.max(0, at - LOOP_RATE / 10); i < at + slots * ONSET_HOP; i++) {
        const v = x[i] ?? 0;
        low += (v - low) * 0.12;
        middle += (v - middle) * 0.5;
        const split = [low, middle - low, v - middle];
        for (let b = 0; b < 3; b++) power[b] += (split[b] * split[b] - power[b]) * 0.012;
        if (i >= at && (i - at) % ONSET_HOP === 0) {
            for (let b = 0; b < 3; b++) level[b][(i - at) / ONSET_HOP] = Math.log(power[b] + 1e-7);
        }
    }
    return level.map(band => band.map((v, i) => Math.max(0, v - band[Math.max(0, i - 5)])));
}

/**
 * How far the notes in the `size` samples from `at` sound after the same
 * notes one pass earlier: `lag`, corrected by up to 40 ms. Null when the
 * music has no onsets clear enough to tell (a pad, wind, water).
 */
export function onsetLag(x: Float32Array, at: number, lag: number, size: number): number | null {
    const reach = 20;
    const later = onsets(x, at, size);
    const earlier = onsets(x, at - lag, size);
    const slots = later[0].length;
    let best = { shift: 0, match: -1 };
    for (let shift = -reach; shift <= reach; shift++) {
        let ab = 0;
        let aa = 1e-9;
        let bb = 1e-9;
        for (let b = 0; b < 3; b++) {
            for (let i = reach; i < slots - reach; i++) {
                const a = later[b][i];
                const e = earlier[b][i + shift];
                ab += a * e;
                aa += a * a;
                bb += e * e;
            }
        }
        const match = ab / Math.sqrt(aa * bb);
        if (match > best.match) best = { shift, match };
    }
    return best.match < 0.45 || Math.abs(best.shift) === reach ? null : lag - best.shift * ONSET_HOP;
}

/** Peaks of `scores`, best first, none within a fifth of a second of a better one. */
function peaks(scores: { lag: number; score: number }[], most: number): { lag: number; score: number }[] {
    const found: { lag: number; score: number }[] = [];
    for (const entry of [...scores].sort((a, b) => b.score - a.score)) {
        if (found.every(f => Math.abs(f.lag - entry.lag) > 10)) found.push(entry);
        if (found.length === most) break;
    }
    return found;
}

/**
 * The loop of a track (mono, at `LOOP_RATE`), or null when the file never
 * repeats itself that way. `reviewedS` is a length settled by a person for a
 * file whose own evidence is ambiguous: it is refined, not searched for.
 */
export function findLoop(x: Float32Array, reviewedS?: number): FoundLoop | null {
    const s = spectra(x);
    const durationS = x.length / LOOP_RATE;
    const usual = usualLevelDb(x, LOOP_RATE);
    const fades = levelDb(x, LOOP_RATE, durationS - 1, 1) < usual - 9;
    // Before the fade when there is one: every faded rip fades for about ten seconds.
    const until = fades ? Math.floor((durationS - 10.5) / HOP_S) : s.count;
    if (until * HOP_S < MIN_LOOP_S) return null;

    let lag: number | null = reviewedS === undefined ? null : Math.round(reviewedS / HOP_S);
    if (lag === null) {
        const tail = fades ? 300 : 50;
        const scores: { lag: number; score: number }[] = [];
        for (let l = Math.ceil((fades ? until * 0.2 : MIN_LOOP_S / HOP_S)); l <= until - (fades ? tail : 40); l++) {
            scores.push({ lag: l, score: meanAgreement(s, until, l, Math.min(tail, until - l), fades ? 4 : 1) });
        }
        const best = peaks(scores, 12);
        if (fades) {
            // The true length agrees over a long stretch; a repeated phrase inside it does not.
            const whole = best.map(({ lag: l }) => ({ l, score: meanAgreement(s, until, l, Math.round(Math.min(l, until - l) * 0.6)) }));
            whole.sort((a, b) => b.score - a.score);
            if (whole[0] && whole[0].score >= SAME_MUSIC) lag = whole[0].l;
        } else {
            // One pass and its overlap: the longest strong match is the loop, a shorter one a phrase inside it.
            const strong = best.filter(b => b.score >= Math.max(SAME_MUSIC, best[0].score - 0.05));
            if (strong.length) lag = Math.max(...strong.map(b => b.lag));
        }
    }
    if (lag === null) return null;

    // Back from the end while half a second at a time still agrees.
    let from = until - lag;
    for (let sum = 0, n = 1; from > 0; from--, n++) {
        sum += agreement(s, from - 1 + lag, from - 1);
        if (n > 25) sum -= agreement(s, from + 24 + lag, from + 24);
        if (n >= 25 && sum / 25 < 0.6) break;
    }

    const size = Math.min((until - from - lag) * HOP, 30 * LOOP_RATE);
    const end = Math.min(x.length, until * HOP);
    // The notes settle it to a couple of milliseconds; the waveform alone can sit a pitch period off.
    const byNotes = onsetLag(x, end - size, lag * HOP, size);
    const rough = bestLagNear(x, end - size, byNotes ?? lag * HOP, size, byNotes === null ? 480 : 64, 3);
    const exact = bestLagNear(x, end - size, rough.lag, size, 3);
    return {
        lengthS: exact.lag / LOOP_RATE,
        fromS: from * HOP_S,
        untilS: fades ? fadeStart(x, exact.lag, from * HOP) : durationS,
        shape: fades ? 'two passes, then a fade' : 'one pass and its overlap',
        agreement: meanAgreement(s, until, lag, Math.max(1, until - from - lag)),
    };
}

/** Where the second pass starts to fall under the first: three quarter-seconds in a row over 0.7 dB down. */
function fadeStart(x: Float32Array, lag: number, from: number): number {
    const size = LOOP_RATE / 4;
    const down = (at: number) =>
        levelDb(x, LOOP_RATE, at / LOOP_RATE, 0.25) - levelDb(x, LOOP_RATE, (at - lag) / LOOP_RATE, 0.25) < -0.7;
    let at = x.length - (x.length % size) - size;
    // From the end inward: past the fade is where the level first holds for a second and a half.
    let held = 0;
    for (; at > from + lag && held < 6; at -= size) held = down(at) ? 0 : held + 1;
    return Math.min(x.length, at + size * 7) / LOOP_RATE;
}

/**
 * The place to jump back: both passes at full level, the waveforms agreeing
 * about as well as they do anywhere, and as early in the file as that allows.
 * Early, because the next pass is never sought into place (the library's MP3s
 * carry no seek table, so a seek lands a little off): it plays from the top,
 * muted, for `startS` seconds (`MusicService`), which wants at least `leadS`.
 * `fadeS` is the crossfade, which needs that much file after `endS`.
 */
export function findSplice(x: Float32Array, loop: FoundLoop, leadS: number, fadeS: number): Splice {
    const lag = Math.round(loop.lengthS * LOOP_RATE);
    const last = loop.untilS - fadeS - (loop.shape === 'two passes, then a fade' ? 1 : 0.02);
    const first = Math.min(last, loop.lengthS + Math.max(leadS, loop.fromS > 0 ? loop.fromS + 0.5 : 0));
    const size = LOOP_RATE / 2;
    const places: Splice[] = [];
    for (let endS = first; endS <= Math.min(last, first + 8) + 1e-6; endS += 0.1) {
        const near = bestLagNear(x, Math.round(endS * LOOP_RATE) - size / 2, lag, size, 48, 2);
        places.push({ endS, startS: endS - near.lag / LOOP_RATE, match: near.match });
    }
    const best = Math.max(...places.map(place => place.match));
    return places.find(place => place.match >= best - 0.03)!;
}

/**
 * How a file with no loop in it ends: the seconds of quiet at its two ends
 * (`headS` of silence before the first sound, `tailS` after the music has
 * sunk 20 dB under its usual level for the last time).
 */
export function quietEnds(x: Float32Array, rate: number): { readonly headS: number; readonly tailS: number } {
    const usual = usualLevelDb(x, rate);
    const slots = Math.floor((x.length / rate) * 20);
    const level = (slot: number) => levelDb(x, rate, slot / 20, 0.05);
    let head = 0;
    while (head < slots && level(head) < -60) head++;
    let tail = 0;
    while (tail < slots && level(slots - 1 - tail) < usual - 20) tail++;
    return { headS: head / 20, tailS: tail / 20 };
}
