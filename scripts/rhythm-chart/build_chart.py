"""
Build a Stadium rhythm chart (format v2) from a song file.

    python -I scripts/rhythm-chart/build_chart.py <song.mp3> public/beatmaps/<id>.json \
        --id <id> --title "<Song Title>" --credit "<who made it, licence>" \
        --track custom/<id> [--title-key story.rhythm.chart.<key>] [--playable-seconds 60]

The output file name is the chart id (the game reads `beatmaps/<id>.json`), and
the chart is the WHOLE song: the game clips a run to `RHYTHM.runCapMs`.
Owner-facing steps: `docs/design/72-rhythm-charts.md`. Format and validator:
`src/app/shared/lib/minigames/rhythm/rhythm-chart.ts`.

## What it measures (librosa, offline)

1. **Onsets.** `librosa.onset.onset_strength_multi` on a log-mel spectrogram
   (n_fft 1024, hop 256 at 22 050 Hz), summed for the full band and kept per
   band (kick, low-mid, high-mid, highs). Onset peaks are refined to sub-frame
   time with a parabola, and `librosa.onset.onset_detect(backtrack=True)`
   gives each onset's energy-minimum start, used as the note's TRANSIENT
   window, never its time.
2. **Detector latency, measured, not assumed.** A flux peak lands a few ms
   after the transient that caused it. `detector_latency()` renders a train
   of synthetic kicks, snares and hats at known times (swept across sub-hop
   positions), runs the SAME detector on them and takes the median error.
   Every onset time has it subtracted.
3. **Tempo seed.** `librosa.beat.beat_track` (tight) gives the beat
   positions; their median spacing is the seed. Its octave and 3:2 / 2:3
   relatives are candidates too.
4. **Grid search.** For each candidate, period (±1.5 %) and phase are
   searched in continuous time against the interpolated envelope (full band
   plus kick band), then refined by weighted least squares of matched onset
   times on beat number over the whole song (window shrinking to 4 × MAD).
   A beat is `offset + n * period`, computed for every n, never stepped.
5. **Tempo changes.** Each 30 s section is fitted on its own. If any local
   grid drifts more than `--max-drift-ms` off the global one, the chart gets a
   piecewise `tempoChanges` list (one segment per section boundary where the
   tempo moved) instead of one BPM.
6. **Downbeats / bars.** The bar phase (which beat of four is "one") is the
   one whose beats carry the most low-band onset plus harmonic (chroma)
   change: chords and bass lines move on the one.
7. **Sections.** Bar-level features (RMS loudness, onset density, low-band
   energy) are cut into segments by `librosa.segment.agglomerative`, snapped
   to 4-bar phrases, and named by energy and position: intro, verse, build,
   drop, break, outro.

## How it writes notes

Per difficulty (easy / normal / hard), a candidate note on each grid beat
(and, on hard and in drops, each half-beat) whose onset evidence clears the
difficulty's threshold, thinned by the section's density (`DENSITY`).
Lanes come from a seeded mulberry32 stream (seed = hash of id + difficulty),
weighted toward the lane of the band that carries the onset (kick -> down,
low-mid -> left, high-mid -> right, highs -> up) and away from awkward
repeats: never three identical arrows in a row, never the same arrow inside
the `good` window, few immediate repeats, few fast A-B-A trills. The same
input and flags always write the same bytes.

`--audition DIR` writes 20 s WAVs of the song with a click on every normal
note, to check by ear.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
import wave
from dataclasses import dataclass

import numpy as np

FORMAT = 'pmd-rhythm-chart'
FORMAT_VERSION = 2
GENERATOR = 'scripts/rhythm-chart/build_chart.py'
# Band order for the lane hint; the lane each band leans toward.
BAND_LANES = ('down', 'left', 'right', 'up')
LANES = ('left', 'down', 'up', 'right')
# Mel-bin boundaries of the four bands at 128 mels / 22 050 Hz:
# ~0-150 Hz, ~150-800 Hz, ~800-4000 Hz, ~4000 Hz-Nyquist.
BAND_EDGES = (0, 6, 26, 72, 128)
DIFFICULTIES = ('easy', 'normal', 'hard')


@dataclass(frozen=True)
class Params:
    sr: int = 22050
    n_fft: int = 1024
    hop: int = 256
    n_mels: int = 128
    min_bpm: float = 60.0
    max_bpm: float = 200.0
    prior_bpm: float = 120.0
    search_span: float = 0.015
    search_periods: int = 241
    search_phases: int = 96
    match_ms: float = 60.0
    fit_iterations: int = 4
    evidence_ms: float = 35.0
    section_sec: float = 30.0
    max_drift_ms: float = 12.0
    # Lanes: a same arrow inside this gap is never written (> RHYTHM.windows.good).
    min_same_lane_ms: float = 150.0
    # Any two notes closer than this are never written (> RHYTHM.windows.perfect).
    min_gap_ms: float = 100.0


# ─────────────────────────────────────────────── signal

def load(path: str, p: Params) -> np.ndarray:
    import librosa
    y, _ = librosa.load(path, sr=p.sr, mono=True)
    return y.astype(np.float32)


def mel_db(y: np.ndarray, p: Params) -> np.ndarray:
    import librosa
    S = librosa.feature.melspectrogram(y=y, sr=p.sr, n_fft=p.n_fft, hop_length=p.hop, n_mels=p.n_mels)
    return librosa.power_to_db(S, ref=np.max)


def envelopes(y: np.ndarray, p: Params) -> tuple[np.ndarray, np.ndarray]:
    """Full-band onset envelope, and the per-band envelopes (4 x frames), each normalised 0..1."""
    import librosa
    S = mel_db(y, p)
    bands = librosa.onset.onset_strength_multi(
        S=S, sr=p.sr, hop_length=p.hop, channels=list(BAND_EDGES), aggregate=np.mean)
    full = librosa.onset.onset_strength(S=S, sr=p.sr, hop_length=p.hop)
    n = min(len(full), bands.shape[1])
    full, bands = full[:n], bands[:, :n]

    def norm(x: np.ndarray) -> np.ndarray:
        top = float(np.percentile(x, 99.5)) or 1.0
        return np.clip(x / top, 0.0, 1.5)

    return norm(full), np.vstack([norm(b) for b in bands])


def frame_time(frames: np.ndarray, p: Params) -> np.ndarray:
    return frames * p.hop / p.sr


def onset_peaks(env: np.ndarray, p: Params) -> tuple[np.ndarray, np.ndarray]:
    """Onset peak times (s, sub-frame, BEFORE latency correction) and strengths."""
    import librosa
    frames = librosa.onset.onset_detect(onset_envelope=env, sr=p.sr, hop_length=p.hop, units='frames',
                                        backtrack=False, delta=0.04, wait=2)
    frames = frames[(frames > 0) & (frames < len(env) - 1)]
    a, b, c = env[frames - 1], env[frames], env[frames + 1]
    denom = a - 2 * b + c
    shift = np.where(np.abs(denom) > 1e-9, 0.5 * (a - c) / np.where(denom == 0, 1, denom), 0.0)
    shift = np.clip(shift, -0.5, 0.5)
    return frame_time(frames + shift, p), b


def detector_latency(p: Params) -> float:
    """Median (detected - true) onset time for this detector, on synthetic drums."""
    rng = np.random.default_rng(7)
    sr = p.sr
    dur = 24.0
    y = np.zeros(int(dur * sr), dtype=np.float32)
    truth = []
    t = 0.5
    k = 0
    while t < dur - 0.5:
        # Sweep the hit across sub-hop positions so the median is not one phase.
        start = t + (k % 16) / 16 * (p.hop / sr)
        i = int(round(start * sr))
        n = int(0.18 * sr)
        tt = np.arange(n) / sr
        kind = k % 3
        if kind == 0:   # kick: pitched sine sweep
            hit = np.sin(2 * np.pi * (55 + 90 * np.exp(-tt * 30)) * tt) * np.exp(-tt * 18)
        elif kind == 1:  # snare: noise + tone
            hit = (rng.standard_normal(n) * 0.6 + np.sin(2 * np.pi * 190 * tt)) * np.exp(-tt * 25)
        else:            # hat: bright noise
            hit = np.diff(rng.standard_normal(n + 1)) * np.exp(-tt * 60) * 0.5
        y[i:i + n] += hit[: len(y) - i].astype(np.float32) * 0.8
        truth.append(i / sr)
        t += 0.37
        k += 1
    y += rng.standard_normal(len(y)).astype(np.float32) * 0.002
    full, _ = envelopes(y, p)
    times, _ = onset_peaks(full, p)
    truth_a = np.array(truth)
    errs = []
    for tr in truth_a:
        j = int(np.argmin(np.abs(times - tr)))
        if abs(times[j] - tr) < 0.05:
            errs.append(times[j] - tr)
    return float(np.median(errs))


def sample(env: np.ndarray, times: np.ndarray, p: Params) -> np.ndarray:
    """The envelope at continuous times (linear interpolation), 0 outside."""
    x = times * p.sr / p.hop
    return np.interp(x, np.arange(len(env)), env, left=0.0, right=0.0)


def window_max(env: np.ndarray, times: np.ndarray, half_s: float, p: Params) -> np.ndarray:
    """The envelope's max within +/- half_s of each time."""
    out = np.zeros(len(times))
    r = max(1, int(round(half_s * p.sr / p.hop)))
    for i, t in enumerate(times):
        c = int(round(t * p.sr / p.hop))
        lo, hi = max(0, c - r), min(len(env), c + r + 1)
        out[i] = float(env[lo:hi].max()) if hi > lo else 0.0
    return out


# ─────────────────────────────────────────────── grid

@dataclass
class Grid:
    period: float
    offset: float
    evidence: float = 0.0
    score: float = 0.0

    @property
    def bpm(self) -> float:
        return 60.0 / self.period

    def beats(self, start: float, end: float) -> np.ndarray:
        n0 = math.ceil((start - self.offset) / self.period)
        n1 = math.floor((end - self.offset) / self.period)
        return self.offset + np.arange(n0, n1 + 1) * self.period


def beat_env(full: np.ndarray, bands: np.ndarray) -> np.ndarray:
    return 0.5 * full + 0.5 * bands[0]


def search(env: np.ndarray, period: float, dur: float, latency: float, p: Params) -> Grid:
    periods = period * (1 + np.linspace(-p.search_span, p.search_span, p.search_periods))
    best = Grid(period, 0.0, -1.0)
    for per in periods:
        phases = np.linspace(0, per, p.search_phases, endpoint=False)
        n = np.arange(int(dur / per))
        # Envelope times carry the detector latency; the GRID is in audio time.
        times = phases[:, None] + n[None, :] * per + latency
        ok = times < dur
        vals = sample(env, np.where(ok, times, 0), p) * ok
        mean = vals.sum(axis=1) / np.maximum(ok.sum(axis=1), 1)
        j = int(np.argmax(mean))
        if mean[j] > best.evidence:
            best = Grid(float(per), float(phases[j]), float(mean[j]))
    # Fine phase pass, 0.5 ms steps around the winner.
    fine = best.offset + np.arange(-6, 6.5, 0.5) / 1000
    n = np.arange(int(dur / best.period))
    times = fine[:, None] + n[None, :] * best.period + latency
    ok = (times < dur) & (times >= 0)
    vals = sample(env, np.where(ok, times, 0), p) * ok
    mean = vals.sum(axis=1) / np.maximum(ok.sum(axis=1), 1)
    best.offset = float(fine[int(np.argmax(mean))]) % best.period
    return best


def fit(grid: Grid, onsets: np.ndarray, strengths: np.ndarray, start: float, end: float,
        p: Params) -> tuple[Grid, dict]:
    """Weighted least squares of matched onsets (latency-corrected) on beat number."""
    window = min(p.match_ms / 1000, grid.period / 8)
    g = Grid(grid.period, grid.offset, grid.evidence)
    resid = np.array([])
    for _ in range(p.fit_iterations):
        beats = g.beats(start, end)
        if len(beats) < 8:
            break
        idx = np.searchsorted(onsets, beats)
        cand = []
        for b, j in zip(beats, idx):
            best = None
            for k in (j - 1, j):
                if 0 <= k < len(onsets) and abs(onsets[k] - b) <= window:
                    if best is None or strengths[k] > strengths[best]:
                        best = k
            if best is not None:
                cand.append((round((b - g.offset) / g.period), onsets[best], strengths[best]))
        if len(cand) < 8:
            break
        n = np.array([c[0] for c in cand], dtype=float)
        t = np.array([c[1] for c in cand])
        w = np.array([c[2] for c in cand])
        A = np.vstack([n, np.ones_like(n)]).T * w[:, None]
        per, off = np.linalg.lstsq(A, t * w, rcond=None)[0]
        g = Grid(float(per), float(off), grid.evidence)
        resid = t - (off + n * per)
        mad = float(np.median(np.abs(resid - np.median(resid)))) or 0.001
        window = max(0.008, min(window, 4 * mad * 1.4826))
    report = {
        'matched': int(len(resid)),
        'medianMs': round(float(np.median(resid)) * 1000, 2) if len(resid) else None,
        'madMs': round(float(np.median(np.abs(resid - np.median(resid)))) * 1000, 2) if len(resid) else None,
    }
    return g, report


def prior(bpm: float, p: Params) -> float:
    return math.exp(-0.5 * (math.log2(bpm / p.prior_bpm)) ** 2)


def measure_grid(y: np.ndarray, full: np.ndarray, bands: np.ndarray, onsets: np.ndarray,
                 strengths: np.ndarray, latency: float, p: Params, override: tuple[float | None, float | None]):
    import librosa
    dur = len(y) / p.sr
    env = beat_env(full, bands)
    _, beat_frames = librosa.beat.beat_track(onset_envelope=env, sr=p.sr, hop_length=p.hop,
                                             start_bpm=p.prior_bpm, tightness=400, units='frames')
    beat_times = frame_time(beat_frames.astype(float), p)
    seed = float(np.median(np.diff(beat_times))) if len(beat_times) > 4 else 0.5
    if override[0]:
        seeds = [60.0 / override[0]]
    else:
        seeds = sorted({seed * f for f in (1, 2, 0.5, 1.5, 2 / 3)})
        seeds = [s for s in seeds if p.min_bpm <= 60 / s <= p.max_bpm]
    candidates = []
    for s in seeds:
        g = search(env, s, dur, latency, p)
        g, rep = fit(g, onsets, strengths, 0, dur, p)
        # Evidence: mean and lower quartile of each beat's envelope, full + kick.
        beats = g.beats(0, dur)
        ev_full = window_max(full, beats + latency, p.evidence_ms / 1000, p)
        ev_kick = window_max(bands[0], beats + latency, p.evidence_ms / 1000, p)
        g.evidence = float(0.5 * (ev_full.mean() + np.percentile(ev_full, 25))
                           + 0.5 * (ev_kick.mean() + np.percentile(ev_kick, 25))) / 2
        g.score = g.evidence * prior(g.bpm, p)
        candidates.append((g, rep))
    candidates.sort(key=lambda c: -c[0].score)
    grid, report = candidates[0]
    if override[0]:
        grid.period = 60.0 / override[0]
    if override[1] is not None:
        grid.offset = override[1]
    # The earliest beat at or after 0.
    grid.offset = grid.offset % grid.period
    report['librosaBeatTrackBpm'] = round(60 / seed, 3)
    report['candidates'] = [{'bpm': round(c.bpm, 3), 'evidence': round(c.evidence, 4), 'score': round(c.score, 4)}
                            for c, _ in candidates]
    report['source'] = 'override' if override[0] or override[1] is not None else 'measured'
    return grid, report


def section_fits(grid: Grid, onsets: np.ndarray, strengths: np.ndarray, dur: float, p: Params) -> list[dict]:
    out = []
    t = 0.0
    while t < dur - 5:
        end = min(dur, t + p.section_sec)
        local, rep = fit(grid, onsets, strengths, t, end, p)
        mid = (t + end) / 2
        n_mid = round((mid - grid.offset) / grid.period)
        here_local = local.offset + n_mid * local.period
        here_global = grid.offset + n_mid * grid.period
        walk = abs(local.period - grid.period) * (end - t) / grid.period * 1000
        out.append({
            'fromMs': round(t * 1000), 'toMs': round(end * 1000),
            'bpm': round(local.bpm, 3), 'beatVsGlobalMs': round((here_local - here_global) * 1000, 2),
            'walkMs': round(walk, 2), 'matched': rep['matched'], 'residualMedianMs': rep['medianMs'],
        })
        t = end
    return out


def tempo_changes(grid: Grid, fits: list[dict], p: Params) -> list[dict]:
    """Piecewise tempo only when a section genuinely leaves the global grid."""
    moved = [f for f in fits if abs(f['beatVsGlobalMs']) > p.max_drift_ms or f['walkMs'] > p.max_drift_ms]
    if not moved:
        return []
    return [{'atMs': f['fromMs'], 'bpm': f['bpm']} for f in fits]


# ─────────────────────────────────────────────── bars and sections

def downbeat_phase(y: np.ndarray, grid: Grid, bands: np.ndarray, latency: float, p: Params) -> int:
    import librosa
    dur = len(y) / p.sr
    beats = grid.beats(0, dur)
    chroma = librosa.feature.chroma_cqt(y=librosa.effects.harmonic(y), sr=p.sr, hop_length=p.hop)
    frames = np.clip(np.round(beats * p.sr / p.hop).astype(int), 0, chroma.shape[1] - 1)
    sync = chroma[:, frames]
    change = np.r_[0, np.linalg.norm(np.diff(sync, axis=1), axis=0)]
    change = change / (np.percentile(change, 95) or 1)
    low = window_max(bands[0], beats + latency, p.evidence_ms / 1000, p)
    score = [float((change[r::4]).mean() + low[r::4].mean()) for r in range(4)]
    return int(np.argmax(score))


SECTION_ORDER = ('intro', 'verse', 'build', 'drop', 'break', 'outro')


def sections(y: np.ndarray, grid: Grid, phase: int, full: np.ndarray, bands: np.ndarray, p: Params) -> list[dict]:
    import librosa
    dur = len(y) / p.sr
    bar = grid.period * 4
    first = grid.offset + phase * grid.period
    if first - bar >= 0:
        first -= bar * math.floor(first / bar)
    edges = np.arange(first, dur + bar, bar)
    rms = librosa.feature.rms(y=y, frame_length=p.n_fft, hop_length=p.hop)[0]
    feats = []
    for a, b in zip(edges[:-1], edges[1:]):
        fa, fb = int(a * p.sr / p.hop), max(int(a * p.sr / p.hop) + 1, int(b * p.sr / p.hop))
        feats.append([
            float(20 * np.log10(rms[fa:fb].mean() + 1e-6)),
            float(full[fa:fb].mean()) if fb <= len(full) else 0.0,
            float(bands[0, fa:fb].mean()) if fb <= bands.shape[1] else 0.0,
            float(bands[3, fa:fb].mean()) if fb <= bands.shape[1] else 0.0,
        ])
    F = np.array(feats)
    Z = (F - F.mean(axis=0)) / (F.std(axis=0) + 1e-9)
    k = max(3, min(14, int(round(dur / 14))))
    bounds = librosa.segment.agglomerative(Z.T, k)
    # Snap to 4-bar phrases, keep order, de-duplicate, drop tiny pieces.
    snapped = sorted({0, *[int(round(b / 4) * 4) for b in bounds if b > 0]})
    snapped = [b for b in snapped if b < len(F)]
    pieces = []
    for i, s in enumerate(snapped):
        e = snapped[i + 1] if i + 1 < len(snapped) else len(F)
        if e - s >= 2:
            pieces.append((s, e))
    # Energy per piece: onset activity (full band, kick, highs) relative to
    # the song's own median piece, so a silent fade-out tail cannot squash
    # every other piece into "loud".
    energy = np.array([Z[s:e, 1:].mean() for s, e in pieces])
    rel = energy - float(np.median(energy))
    spread = float(np.percentile(np.abs(rel), 75)) or 1.0
    rel = rel / spread
    lo, hi = float(energy.min()), float(energy.max())
    norm = (energy - lo) / ((hi - lo) or 1)
    out = []
    for i, ((s, e), en) in enumerate(zip(pieces, norm)):
        d = rel[i]
        if i == 0 and d < -0.5:
            name = 'intro'
        elif i == len(pieces) - 1 and d < -0.5:
            name = 'outro'
        elif i + 1 < len(pieces) and rel[i + 1] > d + 0.5 and rel[i + 1] > 0:
            name = 'build'
        elif d < -0.5:
            name = 'break'
        elif d >= 0:
            name = 'drop'
        else:
            name = 'verse'
        out.append({
            'name': name,
            'startMs': round(max(0.0, edges[s] if s > 0 else 0.0) * 1000),
            'endMs': round(min(dur, edges[e] if e < len(edges) else dur) * 1000),
            'bars': int(e - s),
            'energy': round(float(en), 3),
        })
    out[-1]['endMs'] = round(dur * 1000)
    for a, b in zip(out, out[1:]):
        b['startMs'] = a['endMs']
    # Two neighbours with one name are one section.
    merged: list[dict] = []
    for sec in out:
        if merged and merged[-1]['name'] == sec['name']:
            prev = merged[-1]
            total = prev['bars'] + sec['bars']
            prev['energy'] = round((prev['energy'] * prev['bars'] + sec['energy'] * sec['bars']) / max(1, total), 3)
            prev['bars'] = total
            prev['endMs'] = sec['endMs']
        else:
            merged.append(dict(sec))
    return merged


def section_at(secs: list[dict], ms: float) -> str:
    for s in secs:
        if s['startMs'] <= ms < s['endMs']:
            return s['name']
    return secs[-1]['name']


# ─────────────────────────────────────────────── notes

# Per difficulty and section: (beat step, half-beat accents allowed, evidence threshold).
#   step 1 = every beat, 2 = every other beat (on the bar's 1 and 3), 4 = the 1 only.
DENSITY = {
    'easy':   {'intro': 4, 'verse': 2, 'build': 2, 'drop': 2, 'break': 4, 'outro': 4},
    'normal': {'intro': 2, 'verse': 1, 'build': 1, 'drop': 1, 'break': 2, 'outro': 2},
    'hard':   {'intro': 1, 'verse': 1, 'build': 1, 'drop': 1, 'break': 1, 'outro': 1},
}
HALF_BEATS = {'easy': (), 'normal': ('drop',), 'hard': ('verse', 'build', 'drop', 'break')}
THRESHOLD = {'easy': 0.12, 'normal': 0.10, 'hard': 0.08}
# A half-beat is written only as an accent: this strong, and this much
# stronger than both beats beside it (normal), or just this strong (hard).
ACCENT = {'normal': (0.35, 1.2), 'hard': (0.22, 0.7)}


def fnv1a(text: str) -> int:
    h = 0x811C9DC5
    for byte in text.encode('utf-8'):
        h ^= byte
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


class Mulberry32:
    """The game's own seeded stream (`mulberry32` in pmd-contracts), so a chart is reproducible anywhere."""

    def __init__(self, seed: int):
        self.a = seed & 0xFFFFFFFF

    def next(self) -> float:
        self.a = (self.a + 0x6D2B79F5) & 0xFFFFFFFF
        t = self.a
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296


def choose_lane(rng: Mulberry32, hint: str, history: list[tuple[float, str]], t_ms: float, p: Params) -> str:
    weights = {}
    last = history[-1] if history else None
    for lane in LANES:
        w = 1.0
        if lane == hint:
            w += 1.6
        recent = [h for h in history if h[1] == lane]
        if recent and t_ms - recent[-1][0] <= p.min_same_lane_ms:
            w = 0.0
        if len(history) >= 2 and history[-1][1] == lane and history[-2][1] == lane:
            w = 0.0
        if last and last[1] == lane:
            w *= 0.18
        # A fast A-B-A trill is a hand cramp, not a pattern.
        if len(history) >= 2 and history[-2][1] == lane and t_ms - history[-2][0] < 600:
            w *= 0.45
        weights[lane] = w
    total = sum(weights.values())
    if total <= 0:
        # Every lane blocked (cannot happen with 4 lanes and these rules); least recent wins.
        return min(LANES, key=lambda l: max([h[0] for h in history if h[1] == l], default=-1))
    r = rng.next() * total
    for lane in LANES:
        r -= weights[lane]
        if r < 0 and weights[lane] > 0:
            return lane
    return [l for l in LANES if weights[l] > 0][-1]


def band_hint(bands: np.ndarray, t: float, latency: float, p: Params) -> str:
    vals = [float(window_max(bands[i], np.array([t + latency]), 0.02, p)[0]) for i in range(4)]
    z = np.array(vals) / (np.array([bands[i].mean() + 1e-6 for i in range(4)]))
    return BAND_LANES[int(np.argmax(z))]


def build_notes(difficulty: str, chart_id: str, grid: Grid, phase: int, secs: list[dict], full: np.ndarray,
                bands: np.ndarray, latency: float, dur: float, p: Params, tempo: list[dict]) -> list[list]:
    first_note = 0.25
    beats = grid.beats(first_note, dur - 0.5)
    n_index = np.round((beats - grid.offset) / grid.period).astype(int)
    ev = window_max(full, beats + latency, p.evidence_ms / 1000, p)
    halves = beats[:-1] + grid.period / 2
    ev_half = window_max(full, halves + latency, p.evidence_ms / 1000, p)
    cands: list[tuple[float, float]] = []
    for i, (t, n) in enumerate(zip(beats, n_index)):
        sec = section_at(secs, t * 1000)
        step = DENSITY[difficulty][sec]
        pos = (n - phase) % 4
        on_step = pos % step == 0
        if on_step and ev[i] >= THRESHOLD[difficulty]:
            cands.append((t, ev[i]))
        if i < len(halves) and sec in HALF_BEATS[difficulty]:
            strong, ratio = ACCENT[difficulty]
            nb = max(ev[i], ev[i + 1] if i + 1 < len(ev) else 0)
            if ev_half[i] >= strong and ev_half[i] >= ratio * nb:
                cands.append((halves[i], ev_half[i]))
    cands.sort()
    rng = Mulberry32(fnv1a(f'{chart_id}:{difficulty}'))
    history: list[tuple[float, str]] = []
    notes = []
    for t, strength in cands:
        ms = int(round(t * 1000))
        if notes and ms - notes[-1][0] < p.min_gap_ms:
            continue
        lane = choose_lane(rng, band_hint(bands, t, latency, p), history, ms, p)
        history.append((ms, lane))
        notes.append([ms, lane, 'tap'])
    return notes


# ─────────────────────────────────────────────── preview, audition, output

def preview_window(secs: list[dict], grid: Grid, phase: int, length_ms: int, playable_ms: int | None) -> dict:
    """The first drop's downbeat inside the playable part, else the loudest section."""
    limit = playable_ms or 10 ** 9
    drops = [s for s in secs if s['name'] == 'drop' and s['startMs'] + length_ms <= limit]
    pick = drops[0] if drops else max(secs, key=lambda s: s['energy'])
    bar_ms = grid.period * 4000
    first_ms = (grid.offset + phase * grid.period) * 1000
    start = first_ms + math.ceil((pick['startMs'] - first_ms) / bar_ms) * bar_ms
    return {'startMs': int(round(start)), 'lengthMs': length_ms}


def audition(y: np.ndarray, notes: list[list], grid: Grid, out_dir: str, chart_id: str, p: Params) -> list[str]:
    import os
    os.makedirs(out_dir, exist_ok=True)
    sr = p.sr
    mix = 0.6 * y.copy()
    click_hi = np.sin(2 * np.pi * 2200 * np.arange(int(0.02 * sr)) / sr) * np.exp(-np.arange(int(0.02 * sr)) / (0.004 * sr))
    click_lo = np.sin(2 * np.pi * 900 * np.arange(int(0.02 * sr)) / sr) * np.exp(-np.arange(int(0.02 * sr)) / (0.004 * sr))
    for ms, *_ in notes:
        i = int(ms / 1000 * sr)
        mix[i:i + len(click_hi)] += 0.5 * click_hi[: len(mix) - i]
    for t in grid.beats(0, len(y) / sr):
        i = int(t * sr)
        mix[i:i + len(click_lo)] += 0.2 * click_lo[: len(mix) - i]
    mix = np.clip(mix, -1, 1)
    files = []
    dur = len(y) / sr
    for start in (0.0, dur / 2 - 10, max(0.0, dur - 20)):
        a, b = int(start * sr), int(min(dur, start + 20) * sr)
        path = f'{out_dir}/{chart_id}-{int(start):03d}s.wav'
        with wave.open(path, 'wb') as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(sr)
            w.writeframes((mix[a:b] * 32767).astype('<i2').tobytes())
        files.append(path)
    return files


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def dump(chart: dict) -> str:
    """JSON with one note per line: diffable, and stable byte for byte."""
    blocks = {}
    shallow = json.loads(json.dumps(chart))
    for name, diff in shallow['difficulties'].items():
        token = f'@@notes:{name}@@'
        rows = ',\n'.join('        ' + json.dumps(row, ensure_ascii=False) for row in diff['notes'])
        blocks[f'"{token}"'] = '[\n' + rows + '\n      ]' if rows else '[]'
        diff['notes'] = token
    text = json.dumps(shallow, indent=2, ensure_ascii=False)
    for token, block in blocks.items():
        text = text.replace(token, block)
    return text + '\n'


def build(args: argparse.Namespace) -> dict:
    import librosa
    p = Params(**{k: v for k, v in vars(args).items() if k in Params.__dataclass_fields__ and v is not None})
    y = load(args.audio, p)
    dur = len(y) / p.sr
    full, bands = envelopes(y, p)
    latency = detector_latency(p)
    raw_onsets, strengths = onset_peaks(full, p)
    onsets = raw_onsets - latency
    grid, grid_report = measure_grid(y, full, bands, onsets, strengths, latency, p,
                                     (args.grid_bpm, args.grid_offset))
    fits = section_fits(grid, onsets, strengths, dur, p)
    tempo = tempo_changes(grid, fits, p)
    phase = downbeat_phase(y, grid, bands, latency, p)
    secs = sections(y, grid, phase, full, bands, p)
    playable_ms = int(args.playable_seconds * 1000) if args.playable_seconds else None
    difficulties = {}
    for d in DIFFICULTIES:
        notes = build_notes(d, args.id, grid, phase, secs, full, bands, latency, dur, p, tempo)
        difficulties[d] = {'notes': notes}
    backtracked = librosa.onset.onset_detect(onset_envelope=full, sr=p.sr, hop_length=p.hop, backtrack=True,
                                             units='time')
    chart = {
        'format': FORMAT,
        'version': FORMAT_VERSION,
        'id': args.id,
        'title': args.title,
        **({'titleKey': args.title_key} if args.title_key else {}),
        'credit': args.credit,
        'audio': {
            'track': args.track,
            'durationMs': int(round(dur * 1000)),
            'sha256': sha256(args.audio),
        },
        'timing': {
            'bpm': round(grid.bpm, 4),
            'offsetMs': round(grid.offset * 1000, 1),
            'beatsPerBar': 4,
            'downbeatBeat': phase,
            'tempoChanges': tempo,
        },
        **({'playableMs': playable_ms} if playable_ms else {}),
        'preview': preview_window(secs, grid, phase, int(args.preview_seconds * 1000), playable_ms),
        'sections': secs,
        'difficulties': difficulties,
        'generator': {
            'script': GENERATOR,
            'librosa': librosa.__version__,
            'numpy': np.__version__,
            'params': {k: getattr(p, k) for k in Params.__dataclass_fields__},
            'detectorLatencyMs': round(latency * 1000, 2),
            'onsets': {'peaks': int(len(onsets)), 'backtracked': int(len(backtracked))},
            'grid': grid_report,
            'sectionFits': fits,
        },
    }
    if args.audition:
        files = audition(y, difficulties['normal']['notes'], grid, args.audition, args.id, p)
        print('audition:', *files, sep='\n  ', file=sys.stderr)
    return chart


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('audio', help='the song file (mp3, ogg, wav, flac)')
    ap.add_argument('out', help='public/beatmaps/<id>.json')
    ap.add_argument('--id', required=True, help='chart id, also the file name (kebab-case)')
    ap.add_argument('--title', required=True, help='song title as players see it')
    ap.add_argument('--credit', required=True, help='artist / source / licence line')
    ap.add_argument('--track', required=True, help='MusicService track id, e.g. custom/stadium-rave')
    ap.add_argument('--title-key', help='i18n key for the title, when it is translated')
    ap.add_argument('--playable-seconds', type=float, help='how much of the song a run plays')
    ap.add_argument('--preview-seconds', type=float, default=15.0)
    ap.add_argument('--grid-bpm', type=float, help='override the measured tempo')
    ap.add_argument('--grid-offset', type=float, help='override the first beat, seconds')
    ap.add_argument('--audition', help='write click-over-song WAVs into this directory')
    for name, f in Params.__dataclass_fields__.items():
        ap.add_argument('--' + name.replace('_', '-'), dest=name, type=type(f.default))
    args = ap.parse_args(argv)
    if not args.out.endswith(f'/{args.id}.json') and args.out != f'{args.id}.json':
        ap.error(f'the output file must be named {args.id}.json (the game addresses a chart by its id)')
    chart = build(args)
    with open(args.out, 'w', encoding='utf-8') as f:
        f.write(dump(chart))
    g = chart['generator']['grid']
    print(f"{args.id}: {chart['timing']['bpm']} BPM, first beat {chart['timing']['offsetMs']} ms, "
          f"bar starts on beat {chart['timing']['downbeatBeat']}, latency {chart['generator']['detectorLatencyMs']} ms, "
          f"residual median {g['medianMs']} ms (MAD {g['madMs']}) over {g['matched']} beats", file=sys.stderr)
    for d in DIFFICULTIES:
        print(f"  {d}: {len(chart['difficulties'][d]['notes'])} notes", file=sys.stderr)
    print('  sections: ' + ', '.join(f"{s['name']} {s['startMs'] / 1000:.1f}s" for s in chart['sections']), file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main())
