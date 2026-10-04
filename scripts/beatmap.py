"""
Beat map for the rhythm minigame, derived from the audio itself.

Spectral-flux onsets -> a MEASURED beat grid (tempo and phase fitted in
continuous time over the whole song) -> a note on each grid beat the audio
supports, with the lane chosen from which frequency band carries that beat's
energy. Lane-from-band rather than lane-at-random is the whole difference
between a chart that feels like the song and one that feels like noise: the
kick lands on one lane, the hats on another, so a player learns the pattern
instead of reacting to arbitrary arrows.

The grid is the measured-grid method of `scripts/title-film/` (cuts.js,
README): a beat is `offset + n * period`, computed for every n from two
measured floating-point numbers, never stepped frame by frame. Each step is a
function below, so `beatmap_test.py` can drive it with synthetic audio of a
known tempo:

  1. decode           ffmpeg -> mono float PCM at `sr`
  2. stft_magnitude   Hann window `win`, hop `hop`
  3. onset_envelope   log-compressed, half-wave-rectified spectral flux
  4. detector_latency where a flux peak sits relative to the onset that caused
                      it (measured on synthetic hits, NOT assumed: ~31 ms at
                      1024/256 — the old script stamped notes at the frame's
                      START, which put every note that much early)
  5. tempo_candidates autocorrelation peaks, plus their x2, /2, x3/2 and x2/3
                      harmonic alternatives
  6. search_grid      each candidate's period and phase, searched in
                      continuous time against the beat envelope (full band +
                      kick band)
  7. choose_grid      the candidate whose beats carry the most evidence,
                      weighted by a log-normal tempo prior (120 BPM, one
                      octave)
  8. fit_grid         weighted least squares of matched onset times on beat
                      number over the WHOLE song, iterated with a shrinking
                      match window
  9. grid_report      onset residuals per section, local tempi and the drift
                      slope — the evidence that one grid fits the song
 10. build_notes      a note on every grid beat with onset evidence, plus
                      strong syncopated half-beat accents; lane from band

numpy only. librosa would do this in a few lines but is a 60MB dependency for
a one-off, and the pieces here are the ones we would have to understand anyway.

Usage (see scripts/README-beatmap.md for the venv and the measured numbers):

    python3 scripts/beatmap.py stadium-rave.mp3 public/beatmaps/stadium-rave.json \
        --track custom/stadium-rave --title "Stadium Rave" \
        --title-key story.rhythm.chart.stadiumRave --playable-seconds 60

The OUTPUT FILE NAME is the chart id, because that is how the game addresses a
chart (`beatmaps/<id>.json`). Everything else about the chart is metadata the
game treats as optional — see `shared/lib/minigames/rhythm/beatmap.ts` for what
is load-bearing and what is not. Regenerating a chart must stay a DATA change:
if this script ever needs the game to learn a new field, the field is wrong.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import wave
from collections import Counter
from dataclasses import asdict, dataclass, field

import numpy as np

LANES = ('down', 'left', 'right', 'up')
# Four bands -> four lanes, in LANES order. The kick (lowest band) is the one
# players feel, so it gets DOWN, the lane nearest the hand at rest. `None` is
# Nyquist.
BANDS_HZ = ((0.0, 150.0), (150.0, 800.0), (800.0, 4000.0), (4000.0, None))
KICK_BAND_HZ = (0.0, 150.0)
GENERATOR = 'scripts/beatmap.py (spectral flux, measured continuous beat grid)'


@dataclass(frozen=True)
class Params:
    """Every number the analysis depends on. Written into the chart."""
    sr: int = 22050
    win: int = 1024
    hop: int = 256
    # Local mean subtracted from the flux, to kill the slow build/drop envelope.
    detrend_sec: float = 0.4
    # The tempo range a BEAT may have, and the prior inside it.
    min_bpm: float = 60.0
    max_bpm: float = 200.0
    prior_bpm: float = 120.0
    prior_octaves: float = 1.0
    # Grid search: +-span around each autocorrelation lag, in these steps.
    search_span: float = 0.015
    search_periods: int = 121
    search_phases: int = 64
    # Least squares: an onset within this of a grid beat is that beat's onset
    # (also capped at period / 8, so a half-beat hat is never a beat's onset).
    match_sec: float = 0.06
    fit_iterations: int = 4
    # Onset evidence for a note: the envelope's max within +-this of the beat.
    evidence_sec: float = 0.035
    # A beat gets a note when its evidence reaches this.
    beat_threshold: float = 0.10
    # A half-beat gets a note only as an ACCENT: this strong, and this many
    # times stronger than both beats beside it.
    accent_threshold: float = 0.35
    accent_ratio: float = 1.2
    # Playability guards.
    min_gap_sec: float = 0.10
    min_same_lane_sec: float = 0.15
    first_note_sec: float = 0.25
    # Grid diagnostics: section length, and the residual drift that refuses
    # a single grid.
    section_sec: float = 30.0
    max_drift_ms: float = 12.0


@dataclass
class Grid:
    period: float
    phase: float           # first beat at or after t = 0, seconds
    source: str = 'measured'

    @property
    def bpm(self) -> float:
        return 60.0 / self.period

    def beat_times(self, t0: float, t1: float) -> tuple[np.ndarray, np.ndarray]:
        """Every beat in [t0, t1): (beat numbers, times). Multiplied, never summed."""
        k0 = int(np.ceil((t0 - self.phase) / self.period))
        k1 = int(np.ceil((t1 - self.phase) / self.period))
        k = np.arange(max(k0, 0), max(k1, 0))
        return k, self.phase + k * self.period


@dataclass
class Analysis:
    params: Params
    duration: float
    mag: np.ndarray            # frames x bins
    freqs: np.ndarray
    times: np.ndarray          # onset time each envelope frame stands for, s
    env: np.ndarray            # full-band onset envelope, 0..1
    kick_env: np.ndarray       # kick-band onset envelope, 0..1
    latency: float
    onset_t: np.ndarray        # full-band onset peaks, latency-corrected
    onset_s: np.ndarray
    candidates: list = field(default_factory=list)
    grid: Grid | None = None


# --------------------------------------------------------------------- audio

def decode(path: str, sr: int, ffmpeg: str = 'ffmpeg') -> np.ndarray:
    raw = subprocess.run(
        [ffmpeg, '-v', 'error', '-i', path, '-ac', '1', '-ar', str(sr), '-f', 's16le', '-'],
        capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype='<i2').astype(np.float32) / 32768.0


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


# ------------------------------------------------------------------ analysis

def stft_magnitude(x: np.ndarray, p: Params) -> np.ndarray:
    x = np.ascontiguousarray(x, dtype=np.float32)
    n = 1 + (len(x) - p.win) // p.hop
    frames = np.lib.stride_tricks.as_strided(
        x, shape=(n, p.win), strides=(x.strides[0] * p.hop, x.strides[0])).copy()
    frames *= np.hanning(p.win).astype(np.float32)
    return np.abs(np.fft.rfft(frames, axis=1))


def onset_envelope(mag: np.ndarray, p: Params) -> np.ndarray:
    """Half-wave-rectified log spectral flux, detrended, normalized to 0..1.

    Frame i's value is the energy that ARRIVED between frame i-1 and frame i.
    Log-compressed first so a quiet hat counts as much as a loud kick.
    """
    logmag = np.log1p(mag * 10.0)
    flux = np.maximum(0.0, np.diff(logmag, axis=0)).sum(axis=1)
    flux = np.concatenate([[0.0], flux])
    w = int(p.sr / p.hop * p.detrend_sec) | 1
    flux = np.maximum(0.0, flux - np.convolve(flux, np.ones(w) / w, mode='same'))
    top = flux.max()
    return flux / top if top > 0 else flux


def band_mask(freqs: np.ndarray, band: tuple) -> np.ndarray:
    lo, hi = band
    return (freqs >= lo) & (freqs < (hi if hi is not None else np.inf))


def peak_refine(env: np.ndarray, i: np.ndarray) -> np.ndarray:
    """Parabolic sub-frame offset of each peak index, in frames."""
    a, b, c = env[i - 1], env[i], env[i + 1]
    den = a - 2 * b + c
    with np.errstate(divide='ignore', invalid='ignore'):
        d = np.where(den != 0, 0.5 * (a - c) / den, 0.0)
    return np.clip(d, -0.5, 0.5)


def pick_peaks(env: np.ndarray, floor: float = 0.02) -> tuple[np.ndarray, np.ndarray]:
    """Local maxima of the envelope: (fractional frame index, value)."""
    i = np.arange(1, len(env) - 1)
    i = i[(env[i] > env[i - 1]) & (env[i] >= env[i + 1]) & (env[i] >= floor)]
    return i + peak_refine(env, i), env[i]


_CALIBRATION_HITS = ('kick', 'snare', 'hat')


def synthetic_hit(kind: str, sr: int, rng: np.random.Generator) -> np.ndarray:
    """A short percussive hit with a sample-exact attack at index 0."""
    t = np.arange(int(0.3 * sr)) / sr
    if kind == 'kick':
        return np.sin(2 * np.pi * (50 + 100 * np.exp(-t * 30)) * t) * np.exp(-t * 12)
    if kind == 'snare':
        return (rng.standard_normal(len(t)) * np.exp(-t * 20) * 0.5
                + np.sin(2 * np.pi * 200 * t) * np.exp(-t * 25) * 0.5)
    return rng.standard_normal(len(t)) * np.exp(-t * 80) * 0.5


def detector_latency(p: Params) -> float:
    """How far after a hit's first sample its flux peak lands, in seconds.

    A frame's flux peaks when the onset is ~70% of the way into its window —
    the first frame that weighs it appreciably — not at the frame's start or
    centre, and the exact figure depends on the window, the hop and the log
    compression. So it is MEASURED for these params, on a deterministic train
    of synthetic hits swept across sub-hop positions, and subtracted from
    every onset time. The timestamp of frame i is `i * hop / sr + latency`.
    """
    rng = np.random.default_rng(0)
    gap = int(0.5 * p.sr)
    starts, x = [], np.zeros(gap * (len(_CALIBRATION_HITS) * 16 + 2), dtype=np.float32)
    for j in range(len(_CALIBRATION_HITS) * 16):
        s = gap * (j + 1) + (j * p.hop) // 16          # sweep sub-hop offsets
        hit = 0.3 * synthetic_hit(_CALIBRATION_HITS[j % 3], p.sr, rng)
        x[s:s + len(hit)] += hit.astype(np.float32)
        starts.append(s)
    env = onset_envelope(stft_magnitude(x, p), p)
    lat = []
    for s in starts:
        lo, hi = s // p.hop - p.win // p.hop - 2, (s + p.win) // p.hop + 2
        i = lo + int(np.argmax(env[lo:hi]))
        frame = i + float(peak_refine(env, np.array([i]))[0])
        lat.append(s - frame * p.hop)
    return float(np.median(lat)) / p.sr


def frame_times(n: int, p: Params, latency: float) -> np.ndarray:
    return np.arange(n) * (p.hop / p.sr) + latency


def evidence(env: np.ndarray, times: np.ndarray, t: np.ndarray, tol: float) -> np.ndarray:
    """The envelope's max within +-tol of each time (9 linear samples)."""
    t = np.asarray(t, dtype=np.float64)
    off = np.linspace(-tol, tol, 9)
    return np.interp(t[..., None] + off, times, env, left=0.0, right=0.0).max(axis=-1)


def analyse_audio(x: np.ndarray, p: Params) -> Analysis:
    mag = stft_magnitude(x, p)
    freqs = np.fft.rfftfreq(p.win, 1.0 / p.sr)
    env = onset_envelope(mag, p)
    kick_env = onset_envelope(mag[:, band_mask(freqs, KICK_BAND_HZ)], p)
    latency = detector_latency(p)
    times = frame_times(len(env), p, latency)
    pk, ps = pick_peaks(env)
    return Analysis(params=p, duration=len(x) / p.sr, mag=mag, freqs=freqs, times=times,
                    env=env, kick_env=kick_env, latency=latency,
                    onset_t=pk * (p.hop / p.sr) + latency, onset_s=ps)


# --------------------------------------------------------------------- tempo

def beat_envelope(a: Analysis) -> np.ndarray:
    """The full band and the kick band, equally — what a grid is SEARCHED on."""
    return 0.5 * (a.env + a.kick_env)


def beat_evidence(a: Analysis, grid: Grid) -> float:
    """How strongly, and how RELIABLY, a grid's beats are marked. 0..1.

    Per envelope (full band, kick band): the mean of each beat's evidence and
    its lower quartile, averaged. The two envelopes are needed because the
    full band alone cannot tell 4/4 at 125 from its 3/2 alias at 83: both
    grids sit on onsets, and the hats and stabs between the kicks are louder
    flux than the kicks. The kick band can — a kick on every beat of the
    right grid, on half the beats of the wrong one. The lower quartile is
    what makes "half the beats" cost something: a mean forgives a grid whose
    every other beat is empty; the quartile does not.
    """
    _, t = grid.beat_times(0.0, a.duration)
    total = 0.0
    for env in (a.env, a.kick_env):
        ev = evidence(env, a.times, t, a.params.evidence_sec)
        total += 0.5 * (float(ev.mean()) + float(np.quantile(ev, 0.25)))
    return total / 2


def tempo_prior(bpm, p: Params):
    return np.exp(-0.5 * (np.log2(np.asarray(bpm) / p.prior_bpm) / p.prior_octaves) ** 2)


def tempo_candidates(env: np.ndarray, p: Params, peaks: int = 6) -> list[float]:
    """Candidate beat periods (s): autocorrelation peaks and their harmonics.

    Autocorrelation scores a metrical LEVEL, not the beat: on a kick-plus-
    off-beat-hat track it peaks at the bar, the half bar, the dotted quarter
    and the eighth as readily as at the beat. So every strong lag also brings
    its x2, /2, x3/2 and x2/3 relatives, and `choose_grid` judges them all on
    the same evidence.
    """
    fps = p.sr / p.hop
    n = len(env)
    spec = np.fft.rfft(env - env.mean(), 2 * n)
    ac = np.fft.irfft(spec * np.conj(spec))[:n]
    lo, hi = int(fps * 60 / (p.max_bpm * 2)), min(n - 2, int(fps * 60 / (p.min_bpm / 2)) + 1)
    lags = [l for l in range(max(lo, 2), hi) if ac[l] > ac[l - 1] and ac[l] >= ac[l + 1]]
    lags.sort(key=lambda l: -ac[l])
    out: list[float] = []
    for lag in lags[:peaks]:
        for ratio in (1.0, 2.0, 0.5, 1.5, 2.0 / 3.0):
            period = lag / fps * ratio
            if not (60.0 / p.max_bpm <= period <= 60.0 / p.min_bpm):
                continue
            if all(abs(period / q - 1) > 0.015 for q in out):
                out.append(period)
    return sorted(out)


def search_grid(env: np.ndarray, times: np.ndarray, duration: float, period0: float,
                p: Params) -> Grid:
    """Best (period, phase) near `period0`, searched in continuous time."""
    periods = period0 * np.linspace(1 - p.search_span, 1 + p.search_span, p.search_periods)
    best = (-1.0, period0, 0.0)
    for period in periods:
        phases = np.arange(p.search_phases) / p.search_phases * period
        k = np.arange(int((duration - phases[-1]) / period))
        score = np.interp(phases[:, None] + k * period, times, env, left=0, right=0).mean(axis=1)
        i = int(np.argmax(score))
        if score[i] > best[0]:
            best = (float(score[i]), float(period), float(phases[i]))
    return Grid(period=best[1], phase=best[2])


def match_onsets(onset_t: np.ndarray, onset_s: np.ndarray, grid: Grid, tol: float,
                 t0: float = -np.inf, t1: float = np.inf):
    """The strongest onset within tol of each grid beat: (beat n, onset t, strength)."""
    k = np.round((onset_t - grid.phase) / grid.period)
    res = onset_t - (grid.phase + k * grid.period)
    ok = (np.abs(res) <= tol) & (onset_t >= t0) & (onset_t < t1) & (k >= 0)
    best: dict[int, tuple[float, float]] = {}
    for kk, t, s in zip(k[ok].astype(int), onset_t[ok], onset_s[ok]):
        if kk not in best or s > best[kk][1]:
            best[kk] = (float(t), float(s))
    ks = np.array(sorted(best), dtype=np.int64)
    return (ks, np.array([best[x][0] for x in ks]), np.array([best[x][1] for x in ks]))


def least_squares(k: np.ndarray, t: np.ndarray, w: np.ndarray) -> tuple[float, float]:
    """Weighted fit t = offset + k * period."""
    sw = w.sum()
    km, tm = (w * k).sum() / sw, (w * t).sum() / sw
    period = (w * (k - km) * (t - tm)).sum() / (w * (k - km) ** 2).sum()
    return float(period), float(tm - period * km)


def normalise(period: float, offset: float, source: str = 'measured') -> Grid:
    return Grid(period=period, phase=float(offset % period), source=source)


def fit_grid(a: Analysis, grid: Grid, t0: float = -np.inf, t1: float = np.inf) -> Grid:
    """Refine a grid by least squares on the onsets that sit on it.

    The whole song votes, so the period's error is the onset jitter divided by
    hundreds of beats: there is nothing left to accumulate.
    """
    p = a.params
    tol = min(p.match_sec, grid.period / 8)
    for _ in range(p.fit_iterations):
        k, t, s = match_onsets(a.onset_t, a.onset_s, grid, tol, t0, t1)
        if len(k) < 8:
            break
        period, offset = least_squares(k.astype(np.float64), t, s)
        grid = normalise(period, offset, grid.source)
        res = t - (grid.phase + k * grid.period)
        tol = float(np.clip(4.0 * np.median(np.abs(res - np.median(res))), 0.015, tol))
    return grid


def choose_grid(a: Analysis) -> Grid:
    """Every candidate searched, fitted and scored; the best one wins.

    score = beat_evidence x tempo_prior. The prior is what separates a tempo
    from its octaves (half tempo always has at least as much evidence, since
    it may keep the stronger half of the beats); the evidence separates it
    from 3:2 and 4:3 aliases, which the prior barely can.
    """
    p = a.params
    benv = beat_envelope(a)
    scored: list[dict] = []
    for period0 in tempo_candidates(benv, p):
        grid = fit_grid(a, search_grid(benv, a.times, a.duration, period0, p))
        # The search can settle on the off-beat (hats are loud): whichever
        # half carries the beat evidence is the beat.
        alt = fit_grid(a, Grid(period=grid.period,
                               phase=(grid.phase + grid.period / 2) % grid.period))
        grid = max((grid, alt), key=lambda g: beat_evidence(a, g))
        if any(abs(c['grid'].period / grid.period - 1) < 1e-3
               and abs(c['grid'].phase - grid.phase) < 0.005 for c in scored):
            continue
        raw = beat_evidence(a, grid)
        scored.append({'bpm': round(grid.bpm, 3), 'evidence': round(raw, 4),
                       'score': round(raw * float(tempo_prior(grid.bpm, p)), 4), 'grid': grid})
    if not scored:
        raise SystemExit('no tempo candidate in range')
    scored.sort(key=lambda c: (-c['score'], c['bpm']))
    a.candidates = [{k: v for k, v in c.items() if k != 'grid'} for c in scored]
    return scored[0]['grid']


def override_grid(a: Analysis, bpm: float, offset: float | None = None) -> Grid:
    """The grid a human passed in (--grid-bpm / --grid-offset).

    For a song the measurement gets wrong. It is a generator INPUT, recorded
    in the chart as `grid.source: "override"`, so the chart stays reproducible
    from the command line — never a hand edit of the notes. Without an offset
    the phase is still measured, at exactly that tempo.
    """
    period = 60.0 / bpm
    if offset is not None:
        grid = normalise(period, offset, 'override')
    else:
        fixed = Params(**{**asdict(a.params), 'search_span': 0.0, 'search_periods': 1,
                          'search_phases': 256})
        phase = search_grid(beat_envelope(a), a.times, a.duration, period, fixed).phase
        grid = Grid(period=period, phase=phase, source='override')
    a.candidates = [{'bpm': round(grid.bpm, 3), 'override': True}]
    return grid


def local_grid(a: Analysis, grid: Grid, t0: float, t1: float) -> Grid:
    """The grid [t0, t1) alone would choose, searched near the global period."""
    p = a.params
    benv = np.where((a.times >= t0) & (a.times < t1), beat_envelope(a), 0.0)
    near = Params(**{**asdict(p), 'search_span': 0.03, 'search_periods': 241})
    return fit_grid(a, search_grid(benv, a.times, a.duration, grid.period, near), t0, t1)


def grid_report(a: Analysis, grid: Grid) -> dict:
    """The evidence that ONE grid fits the song.

    Overall: onset residuals against the grid and their slope. Per section:
    the grid that section alone would choose — its tempo, and where its beat
    falls relative to the global one at the section's middle (`offsetMs`).
    A constant-tempo song has every section within a few ms of 0 and of the
    global tempo; a tempo change cannot hide there, because a section that
    disagrees still gets its own grid (residuals against the GLOBAL grid
    alone would miss it: the beats that disagree simply fail to match).
    """
    p = a.params
    tol = min(p.match_sec, grid.period / 8)
    k, t, s = match_onsets(a.onset_t, a.onset_s, grid, tol)
    res = (t - (grid.phase + k * grid.period)) * 1000.0
    slope = float(np.polyfit(t, res, 1)[0] * 60.0) if len(t) > 2 else 0.0
    sections = []
    for lo in np.arange(0.0, a.duration - p.section_sec / 2, p.section_sec):
        hi = min(lo + p.section_sec, a.duration)
        m = (t >= lo) & (t < hi)
        if m.sum() < 8:
            continue
        local = local_grid(a, grid, lo, hi)
        mid = (lo + hi) / 2
        tg = grid.phase + np.round((mid - grid.phase) / grid.period) * grid.period
        tl = local.phase + np.round((tg - local.phase) / local.period) * local.period
        span_beats = (hi - lo) / grid.period
        sections.append({'from': round(float(lo), 1), 'to': round(float(hi), 1),
                         'beats': int(m.sum()),
                         'medianMs': round(float(np.median(res[m])), 2),
                         'localBpm': round(local.bpm, 3),
                         'offsetMs': round(float(tl - tg) * 1000.0, 2),
                         # How far the local tempo walks from the global one
                         # across this section, ms.
                         'walkMs': round(abs(local.period - grid.period) * span_beats * 1000.0, 2)})
    return {'matched': int(len(k)), 'medianMs': round(float(np.median(res)), 2),
            'madMs': round(float(np.median(np.abs(res - np.median(res)))), 2),
            'driftMsPerMin': round(slope, 3), 'sections': sections}


def grid_misfit(report: dict, p: Params) -> str | None:
    """Why one grid does NOT fit, or None when it does."""
    offsets = [s['offsetMs'] for s in report['sections']]
    if offsets and max(offsets) - min(offsets) > p.max_drift_ms:
        return (f'section beats spread {max(offsets) - min(offsets):.1f} ms against the '
                f'global grid (limit {p.max_drift_ms} ms)')
    walks = [s for s in report['sections'] if s['walkMs'] > p.max_drift_ms]
    if walks:
        w = walks[0]
        return (f"{w['from']}-{w['to']}s runs at {w['localBpm']} BPM, {w['walkMs']} ms "
                f'off the global grid across the section (limit {p.max_drift_ms} ms)')
    return None


def residuals_at(a: Analysis, note_t: np.ndarray, windows: dict, tol: float = 0.1) -> dict:
    """Note time minus its nearest onset (ms, + = note late), per named window.

    The same measure for any chart, old or new, so the two can be compared.
    """
    out = {}
    note_t = np.asarray(note_t, dtype=np.float64)
    strong = a.onset_t[a.onset_s >= 0.1]
    for name, (lo, hi) in windows.items():
        ts = note_t[(note_t >= lo) & (note_t < hi)]
        if len(ts) == 0 or len(strong) == 0:
            continue
        j = np.clip(np.searchsorted(strong, ts), 1, len(strong) - 1)
        near = np.where(np.abs(strong[j] - ts) < np.abs(strong[j - 1] - ts), strong[j], strong[j - 1])
        r = (ts - near) * 1000.0
        r = r[np.abs(r) <= tol * 1000]
        if len(r) == 0:
            continue
        out[name] = {'from': lo, 'to': hi, 'notes': int(len(ts)), 'matched': int(len(r)),
                     'medianMs': round(float(np.median(r)), 1),
                     'madMs': round(float(np.median(np.abs(r - np.median(r)))), 1),
                     'within20ms': round(float(np.mean(np.abs(r) <= 20)), 3)}
    return out


def residual_windows(duration: float, playable: float | None) -> dict:
    mid = duration / 2
    w = {'start': (0.0, 20.0), 'middle': (mid - 10.0, mid + 10.0),
         'end': (duration - 20.0, duration)}
    if playable:
        w['playableEnd'] = (max(0.0, playable - 20.0), playable)
    return w


# --------------------------------------------------------------------- notes

def lane_picker(a: Analysis):
    """Which band's ONSET is unusually strong at a time, as a closure over the song.

    Per band: the same log flux as `onset_envelope` (what ARRIVED, not what is
    sounding), z-scored over the whole song — raw sums put ~70% of a chart on
    one lane, because the top band has far more FFT bins. Read over frame i0,
    the flux peak a hit at that time produces, and i0+1, the rest of its
    attack. Band LOUDNESS was the old measure, and on a grid that sits on the
    kicks it put 77% of Stadium Rave on one lane: the bass under every beat
    is loud whether or not anything new is hitting there.
    """
    p = a.params
    logmag = np.log1p(a.mag * 10.0)
    rise = np.maximum(0.0, np.diff(logmag, axis=0))
    series = np.stack([np.concatenate([[0.0], rise[:, band_mask(a.freqs, b)].mean(axis=1)])
                       for b in BANDS_HZ])
    mean, sd = series.mean(axis=1), np.maximum(series.std(axis=1), 1e-9)
    n = series.shape[1]

    def z(t: float) -> np.ndarray:
        i0 = min(max(int(round((t - a.latency) * p.sr / p.hop)), 0), n - 2)
        return (series[:, i0:i0 + 2].mean(axis=1) - mean) / sd
    return z


def build_notes(a: Analysis, grid: Grid) -> list[dict]:
    """A note on each grid beat the audio supports, plus strong half-beat accents.

    Every time is `phase + n * period` (or that plus half a period) straight
    from the fitted grid — the onset evidence decides WHETHER a beat gets a
    note and how bright it is, never WHEN, so the chart cannot inherit the
    analysis frame's jitter.
    """
    p = a.params
    k, t = grid.beat_times(p.first_note_sec, a.duration - 0.5)
    on = evidence(a.env, a.times, t, p.evidence_sec)
    half = t + grid.period / 2
    off = evidence(a.env, a.times, half, p.evidence_sec)
    events: list[tuple[float, float]] = []
    for i in range(len(t)):
        if on[i] >= p.beat_threshold:
            events.append((float(t[i]), float(on[i])))
        if i + 1 < len(t) and off[i] >= p.accent_threshold \
                and off[i] >= p.accent_ratio * max(on[i], on[i + 1]):
            events.append((float(half[i]), float(off[i])))
    events.sort()

    z_at = lane_picker(a)
    notes: list[dict] = []
    last_at = {lane: -np.inf for lane in LANES}
    recent: list[str] = []
    for time, strength in events:
        if notes and time - notes[-1]['t'] < p.min_gap_sec:
            continue
        z = z_at(time)
        order = sorted(range(len(LANES)), key=lambda i: (-z[i], i))
        lane = None
        for i in order:
            name = LANES[i]
            # Three of the same arrow in a row reads as a stutter, not a
            # pattern; the same arrow inside its own judgement window cannot
            # be hit twice.
            if len(recent) >= 2 and recent[-1] == recent[-2] == name:
                continue
            if time - last_at[name] < p.min_same_lane_sec:
                continue
            lane = name
            break
        if lane is None:
            continue
        recent.append(lane)
        last_at[lane] = time
        notes.append({'t': round(time, 4), 'lane': lane, 'strength': round(strength, 4)})
    return notes


def build_chart(a: Analysis, grid: Grid, notes: list[dict], *, chart_id: str, track: str,
                title: str, title_key: str | None, playable: float | None,
                source_sha256: str | None = None, pcm_sha256: str | None = None) -> dict:
    report = grid_report(a, grid)
    chart = {
        'version': 1,
        'id': chart_id,
        'track': track,
        'title': title,
        'titleKey': title_key,
        'bpm': round(grid.bpm, 4),
        'beatSec': round(grid.period, 6),
        'offsetSec': round(grid.phase, 4),
        'durationSec': round(a.duration, 3),
        'playableSec': int(playable) if playable is not None and float(playable).is_integer() else playable,
        'lanes': list(LANES),
        'noteCount': len(notes),
        'generator': GENERATOR,
        # Informational only: the game never reads it. It is what makes the
        # chart reproducible and its grid checkable.
        'analysis': {
            'sourceSha256': source_sha256,
            'pcmSha256': pcm_sha256,
            'params': asdict(a.params),
            'onsetLatencySec': round(a.latency, 5),
            'grid': {'source': grid.source, 'candidates': a.candidates},
            'residuals': {k: v for k, v in report.items() if k != 'sections'},
            'sections': report['sections'],
        },
        'notes': notes,
    }
    for optional in ('titleKey', 'playableSec'):
        if chart[optional] is None:
            del chart[optional]
    for optional in ('sourceSha256', 'pcmSha256'):
        if chart['analysis'][optional] is None:
            del chart['analysis'][optional]
    return chart


def chart_json(chart: dict) -> str:
    """The shipped chart's layout: 4-space indent, one note per line, so a
    regenerated chart diffs note by note. Objects open up two levels deep and
    a list of objects one row each; anything deeper is one compact line.
    """
    def fmt(value, depth: int) -> str:
        pad, inner = '    ' * depth, '    ' * (depth + 1)
        if isinstance(value, dict) and depth < 2:
            rows = [f'{inner}{json.dumps(k)}: {fmt(v, depth + 1)}' for k, v in value.items()]
            return '{\n' + ',\n'.join(rows) + f'\n{pad}}}'
        if isinstance(value, list) and value and all(isinstance(v, dict) for v in value):
            rows = [inner + json.dumps(v, separators=(',', ':')) for v in value]
            return '[\n' + ',\n'.join(rows) + f'\n{pad}]'
        return json.dumps(value, separators=(',', ':'))
    return fmt(chart, 0) + '\n'


# ------------------------------------------------------------------ audition

def click(sr: int, freq: float, ms: float = 25.0) -> np.ndarray:
    t = np.arange(int(sr * ms / 1000)) / sr
    return (np.sin(2 * np.pi * freq * t) * np.exp(-t * 180)).astype(np.float32)


def write_audition(path: str, x: np.ndarray, sr: int, notes: list[dict], grid: Grid,
                   t0: float, t1: float) -> None:
    """The song (x 0.6, -4.4 dB) with a click on every note (2.2 kHz) and a
    quieter one on every grid beat (900 Hz), as 16-bit stereo WAV. Listen for
    a click that flams against the kick, or drifts off it across the file.
    """
    a, b = int(t0 * sr), min(len(x), int(t1 * sr))
    music = x[a:b].astype(np.float32) * 0.6
    clicks = np.zeros_like(music)
    note_click, beat_click = click(sr, 2200.0), click(sr, 900.0, 15.0) * 0.5
    _, beats = grid.beat_times(t0, t1)
    for times, c in ((beats, beat_click), ([n['t'] for n in notes if t0 <= n['t'] < t1], note_click)):
        for t in times:
            s = int(round((t - t0) * sr))
            if 0 <= s < len(clicks):
                e = min(len(clicks), s + len(c))
                clicks[s:e] += c[:e - s]
    out = np.clip(np.stack([music + clicks * 0.5, music + clicks * 0.5], axis=1), -1, 1)
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((out * 32767).astype('<i2').tobytes())


AUDITION_SPANS = (('start', 0.0, 20.0), ('playable-mid', 20.0, 40.0),
                  ('playable-end', 45.0, 65.0), ('later-mid', 90.0, 110.0),
                  ('later-end', None, None))


# ----------------------------------------------------------------------- cli

def parse_args(argv=None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('src', help='audio file to analyse (anything ffmpeg can decode)')
    ap.add_argument('out', help='chart to write; its base name becomes the chart id')
    ap.add_argument('--track', default='custom/stadium-rave',
                    help='MusicService track id, <game>/<slug>')
    ap.add_argument('--title', default='Stadium Rave', help='song name, untranslated')
    ap.add_argument('--title-key', default=None, help='i18n key for the song name')
    ap.add_argument('--playable-seconds', type=float, default=None,
                    help='how much of the chart a RUN should play, seconds. Written as '
                         'the optional `playableSec` field; the game caps every run at '
                         'RHYTHM.runCapMs anyway, so this can only ask for LESS. Notes '
                         'past it are still written — clipping is the game\'s job, so '
                         'raising the cap later does not need a regeneration.')
    ap.add_argument('--ffmpeg', default=os.environ.get('FFMPEG', 'ffmpeg'),
                    help='ffmpeg binary (default $FFMPEG or ffmpeg on PATH)')
    ap.add_argument('--grid-bpm', type=float, default=None,
                    help='OVERRIDE the measured tempo. Recorded in the chart as '
                         'grid.source "override"; the phase is still measured unless '
                         '--grid-offset is given too. For a song the measurement gets '
                         'wrong — never hand-edit notes instead.')
    ap.add_argument('--grid-offset', type=float, default=None,
                    help='OVERRIDE the first beat time, seconds (needs --grid-bpm)')
    ap.add_argument('--compare', default=None,
                    help='an existing chart to measure against the same onsets '
                         '(prints its residuals beside the new one)')
    ap.add_argument('--audition', default=None,
                    help='directory to write click-over-audio WAVs into (not committed)')
    for f in Params.__dataclass_fields__.values():
        if f.name in ('sr', 'win', 'hop') or f.type in ('float', 'int'):
            ap.add_argument('--' + f.name.replace('_', '-'), dest='p_' + f.name,
                            type=float if f.type == 'float' else int, default=None,
                            help=f'analysis parameter (default {f.default})')
    return ap.parse_args(argv)


def params_from(args: argparse.Namespace) -> Params:
    over = {k[2:]: v for k, v in vars(args).items() if k.startswith('p_') and v is not None}
    return Params(**over)


def main(argv=None) -> int:
    args = parse_args(argv)
    p = params_from(args)
    chart_id = os.path.splitext(os.path.basename(args.out))[0]
    x = decode(args.src, p.sr, args.ffmpeg)
    print(f'decoded {len(x) / p.sr:.2f}s at {p.sr}Hz')
    a = analyse_audio(x, p)
    print(f'onset latency {a.latency * 1000:.2f} ms (win {p.win}, hop {p.hop})')

    if args.grid_bpm is not None:
        grid = override_grid(a, args.grid_bpm, args.grid_offset)
    elif args.grid_offset is not None:
        raise SystemExit('--grid-offset needs --grid-bpm')
    else:
        grid = choose_grid(a)
        print('candidates: ' + ', '.join(
            f"{c['bpm']:.2f}BPM ev={c['evidence']:.3f} score={c['score']:.3f}" for c in a.candidates))
    print(f'grid ({grid.source}): {grid.bpm:.4f} BPM, beat {grid.period * 1000:.3f} ms, '
          f'first beat {grid.phase:.4f}s')

    report = grid_report(a, grid)
    print(f"onset residuals: {report['matched']} beats, median {report['medianMs']} ms, "
          f"MAD {report['madMs']} ms, drift {report['driftMsPerMin']} ms/min")
    for s in report['sections']:
        print(f"  {s['from']:6.1f}-{s['to']:6.1f}s  {s['beats']:3d} beats  "
              f"residual {s['medianMs']:+6.2f} ms  local grid {s['localBpm']:.3f} BPM "
              f"at {s['offsetMs']:+6.2f} ms, walks {s['walkMs']:.2f} ms")
    misfit = grid_misfit(report, p)
    if misfit and grid.source == 'measured':
        print(f'refusing: {misfit}. One grid does not fit this song — measure its sections '
              'and pass the grid explicitly (--grid-bpm/--grid-offset), or split the chart. '
              'Never hand-edit the notes.', file=sys.stderr)
        return 2

    notes = build_notes(a, grid)
    pcm = hashlib.sha256((x * 32768.0).astype('<i2').tobytes()).hexdigest()
    chart = build_chart(a, grid, notes, chart_id=chart_id, track=args.track, title=args.title,
                        title_key=args.title_key, playable=args.playable_seconds,
                        source_sha256=sha256_file(args.src), pcm_sha256=pcm)
    with open(args.out, 'w') as f:
        f.write(chart_json(chart))
    print(f'{len(notes)} notes -> {args.out}')
    summarise(notes, a.duration, args.playable_seconds)

    windows = residual_windows(a.duration, args.playable_seconds)
    print('note residuals vs nearest onset (ms, + = note late):')
    print('  new  ' + json.dumps(residuals_at(a, np.array([n['t'] for n in notes]), windows)))
    if args.compare:
        with open(args.compare) as f:
            old = json.load(f)
        print('  old  ' + json.dumps(residuals_at(a, np.array([n['t'] for n in old['notes']]), windows)))

    if args.audition:
        os.makedirs(args.audition, exist_ok=True)
        for name, lo, hi in AUDITION_SPANS:
            lo = a.duration - 20.0 if lo is None else lo
            hi = a.duration if hi is None else hi
            path = os.path.join(args.audition, f'{chart_id}-{name}.wav')
            write_audition(path, x, p.sr, notes, grid, lo, hi)
            print(f'audition {lo:.1f}-{hi:.1f}s -> {path}')
    return 0


def summarise(notes: list[dict], duration: float, playable: float | None) -> None:
    t = np.array([n['t'] for n in notes])
    gaps = np.diff(t)
    print(f'  {len(t)} notes {t[0]:.3f}..{t[-1]:.3f}s of {duration:.2f}s '
          f'({len(t) / duration:.2f}/s), gap min {gaps.min():.3f} median {np.median(gaps):.3f}')
    print('  lanes:', dict(sorted(Counter(n['lane'] for n in notes).items())))
    if playable:
        run = t[t <= playable]
        print(f'  first {playable:g}s: {len(run)} notes, last at {run[-1]:.3f}s, '
              f'flawless payout {len(run) * 3 + 150}')


if __name__ == '__main__':
    sys.exit(main())
