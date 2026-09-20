"""
Beat map for the rhythm minigame, derived from the audio itself.

Spectral-flux onset detection -> tempo by autocorrelation -> beat phase by comb
filter -> a note per beat, with the lane chosen from which frequency band
carries that beat's energy. Lane-from-band rather than lane-at-random is the
whole difference between a chart that feels like the song and one that feels
like noise: the kick lands on one lane, the hats on another, so a player learns
the pattern instead of reacting to arbitrary arrows.

numpy only. librosa would do this in four lines but is a 60MB dependency for a
one-off, and the pieces here are the ones we would have to understand anyway
when this becomes the "generate timings from the waveform" system.

Usage (see scripts/README-beatmap.md for the venv):

    python3 scripts/beatmap.py stadium-rave.mp3 public/beatmaps/stadium-rave.json \
        --track custom/stadium-rave --title "Stadium Rave" \
        --title-key story.rhythm.chart.stadiumRave

The OUTPUT FILE NAME is the chart id, because that is how the game addresses a
chart (`beatmaps/<id>.json`). Everything else about the chart is metadata the
game treats as optional — see `shared/lib/minigames/rhythm/beatmap.ts` for what
is load-bearing and what is not. Regenerating a chart must stay a DATA change:
if this script ever needs the game to learn a new field, the field is wrong.
"""
import argparse, json, os, subprocess
import numpy as np

ap = argparse.ArgumentParser(description=__doc__)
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
args = ap.parse_args()
SRC, OUT = args.src, args.out
CHART_ID = os.path.splitext(os.path.basename(OUT))[0]
SR, HOP, WIN = 22050, 512, 1024

raw = subprocess.run(
    ['ffmpeg', '-v', 'error', '-i', SRC, '-ac', '1', '-ar', str(SR), '-f', 's16le', '-'],
    capture_output=True, check=True).stdout
x = np.frombuffer(raw, dtype='<i2').astype(np.float32) / 32768.0
print(f'decoded {len(x)/SR:.2f}s at {SR}Hz')

# --- STFT -------------------------------------------------------------------
n = 1 + (len(x) - WIN) // HOP
frames = np.lib.stride_tricks.as_strided(
    x, shape=(n, WIN), strides=(x.strides[0] * HOP, x.strides[0])).copy()
frames *= np.hanning(WIN).astype(np.float32)
mag = np.abs(np.fft.rfft(frames, axis=1))
fps = SR / HOP

# --- spectral flux ----------------------------------------------------------
# Half-wave rectified: only energy INCREASES are onsets. Log-compressed first so
# a quiet hat counts as much as a loud kick.
logmag = np.log1p(mag * 10.0)
flux = np.maximum(0.0, np.diff(logmag, axis=0)).sum(axis=1)
flux = np.concatenate([[0.0], flux])
# Subtract a local mean to kill the slow build/drop envelope.
w = int(fps * 0.4) | 1
kern = np.ones(w, dtype=np.float32) / w
flux = np.maximum(0.0, flux - np.convolve(flux, kern, mode='same'))
flux /= (flux.max() or 1.0)

# --- tempo ------------------------------------------------------------------
ac = np.correlate(flux, flux, mode='full')[len(flux) - 1:]
lo, hi = int(fps * 60 / 200), int(fps * 60 / 60)      # 60..200 BPM
base = lo + int(np.argmax(ac[lo:hi]))

def comb(l):
    """How much onset energy a pulse train at this lag collects, best phase."""
    if l < 4:
        return 0.0, 0
    best, bp = -1.0, 0
    for ph in range(l):
        s = float(flux[ph::l].sum()) / max(1, len(flux[ph::l]))
        if s > best:
            best, bp = s, ph
    return best, bp

# Autocorrelation loves the SUB-harmonic: a four-on-the-floor track correlates
# just as well at half or a third of its real tempo, and picking that gives a
# chart with a note every 0.7s, which is not a rhythm game. Score the integer
# divisions too and prefer a dance-range answer when it is nearly as strong.
cands = {}
for d in (1, 2, 3, 4):
    l = int(round(base / d))
    if l >= 4:
        cands[l] = comb(l)
best_lag = max(cands, key=lambda l: cands[l][0])
for l, (score, _) in sorted(cands.items()):
    b = 60.0 * fps / l
    if 105 <= b <= 165 and score >= cands[best_lag][0] * 0.80:
        best_lag = l
        break
lag = best_lag
bpm = 60.0 * fps / lag
print('candidates: ' + ', '.join(
    f'{60.0*fps/l:.1f}BPM={cands[l][0]:.4f}' for l in sorted(cands)))
print(f'tempo {bpm:.2f} BPM (lag {lag} frames)')

# --- phase ------------------------------------------------------------------
_, best_phase = comb(lag)
beats = np.arange(best_phase, len(flux), lag)
print(f'{len(beats)} beats, first at {beats[0]/fps:.3f}s')

# --- lane from band ---------------------------------------------------------
# Four bands -> four lanes. Order is deliberate: the kick (lowest band) is the
# one players feel, so it gets DOWN, the lane nearest the hand at rest.
freqs = np.fft.rfftfreq(WIN, 1.0 / SR)
bands = [(0, 150), (150, 800), (800, 4000), (4000, SR / 2)]
LANES = ['down', 'left', 'right', 'up']
band_masks = [(freqs >= f0) & (freqs < f1) for f0, f1 in bands]
band_series = np.stack([mag[:, m].mean(axis=1) for m in band_masks])
band_mean = band_series.mean(axis=1)
band_sd = np.maximum(band_series.std(axis=1), 1e-9)
notes = []
last_lanes: list[str] = []

def lane_for(b: int) -> str:
    """Which band is unusually loud on this beat, avoiding a third repeat."""
    seg = mag[max(0, b - 1):b + 2]
    z = [(float(seg[:, m].mean()) - band_mean[i]) / band_sd[i]
         for i, m in enumerate(band_masks)]
    order = sorted(range(4), key=lambda i: z[i], reverse=True)
    for i in order:
        # Three of the same arrow in a row reads as a stutter, not a pattern.
        if len(last_lanes) < 2 or not all(l == LANES[i] for l in last_lanes[-2:]):
            return LANES[i]
    return LANES[order[0]]

def emit(b: int, min_strength: float) -> None:
    if b >= len(mag) or b >= len(flux):
        return
    strength = float(flux[b])
    if strength < min_strength:
        return
    lane = lane_for(b)
    last_lanes.append(lane)
    notes.append({'t': round(float(b) / fps, 4), 'lane': lane,
                  'strength': round(strength, 4)})

# On every beat, plus the half-beat between them WHERE THE AUDIO SUPPORTS IT.
# The tempo estimator locks onto the sub-harmonic on four-on-the-floor material
# (autocorrelation scores 83 BPM 7x better than 166 here), and a chart with a
# note every 0.72s is not a rhythm game. Rather than trust a doubled tempo
# blindly, subdivide and let the onset strength decide: dense through the busy
# sections, sparse through the breakdowns, which is what the song is doing.
half = lag / 2.0
for i, b in enumerate(beats):
    emit(int(b), 0.04)
    off = int(round(b + half))
    if i + 1 < len(beats):
        emit(off, 0.14)

notes.sort(key=lambda note: note['t'])
chart = {
    'version': 1,
    'id': CHART_ID,
    'track': args.track,
    'title': args.title,
    'titleKey': args.title_key,
    'bpm': round(bpm, 2),
    'offsetSec': round(float(beats[0]) / fps, 4),
    'durationSec': round(len(x) / SR, 3),
    'playableSec': args.playable_seconds,
    'lanes': LANES,
    'beatSec': round(lag / fps, 5),
    'noteCount': len(notes),
    'generator': 'scripts/beatmap.py (spectral flux + autocorrelation tempo)',
    'notes': notes,
}
for optional in ('titleKey', 'playableSec'):
    if chart[optional] is None:
        del chart[optional]
with open(OUT, 'w') as f:
    json.dump(chart, f, indent=1)
print(f'{len(notes)} notes -> {OUT}')
from collections import Counter
print('lane spread:', Counter(x['lane'] for x in notes))
