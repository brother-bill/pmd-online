"""
beatmap.py against synthetic audio of a KNOWN grid.

    python3 -m unittest discover -s scripts -p beatmap_test.py

(numpy required; ffmpeg is not — nothing here decodes a file.)

The hits below are deliberately NOT the ones `detector_latency` calibrates on
(different pitch sweeps, decays and noise colour), so the phase test checks
the latency correction rather than restating it.
"""
import unittest

import numpy as np

import beatmap as bm

SR = bm.Params().sr


def _kick(rng):
    # A pitch-swept body plus the beater's click: a real kick's attack is
    # broadband, which is why it shows in the full-band flux at all.
    t = np.arange(int(0.25 * SR)) / SR
    body = np.sin(2 * np.pi * (45 + 140 * np.exp(-t * 40)) * t) * np.exp(-t * 9)
    return body + rng.standard_normal(len(t)) * np.exp(-t * 400) * 0.4


def _hat(rng):
    t = np.arange(int(0.08 * SR)) / SR
    return np.diff(rng.standard_normal(len(t) + 1)) * np.exp(-t * 60) * 0.25


def _stab(rng):
    t = np.arange(int(0.2 * SR)) / SR
    tone = sum(np.sign(np.sin(2 * np.pi * f * t)) for f in (311.1, 392.0, 466.2)) / 3
    return tone * np.exp(-t * 14) * 0.6


def track(bpm, phase, seconds, *, kick=1.0, hat=0.0, stab_every=None, stab=1.0,
          sixteenths=0.0, bpm_after=None, change_at=None, noise=0.002, seed=1):
    """Kicks on every beat from `phase`, optional off-beat hats, 16th hats and
    stabs every `stab_every` beats. Returns (signal, true kick times)."""
    rng = np.random.default_rng(seed)
    x = rng.standard_normal(int(seconds * SR)).astype(np.float64) * noise
    beats, t, period = [], phase, 60.0 / bpm
    while t < seconds - 0.5:
        beats.append(t)
        if change_at is not None and t >= change_at:
            period = 60.0 / bpm_after
        t += period
    beats = np.array(beats)

    def put(at, hit, gain):
        s = int(round(at * SR))
        if 0 <= s < len(x) and gain > 0:
            e = min(len(x), s + len(hit))
            x[s:e] += gain * hit[:e - s]

    for i, b in enumerate(beats):
        put(b, _kick(rng), kick)
        nxt = beats[i + 1] if i + 1 < len(beats) else b + period
        put((b + nxt) / 2, _hat(rng), hat)
        for q in (1, 3):
            put(b + (nxt - b) * q / 4, _hat(rng), sixteenths)
    if stab_every:
        # Accents on their own grid, every `stab_every` beats (1.5: dotted quarters).
        p0 = 60.0 / bpm * stab_every
        n = 0
        while phase + n * p0 < seconds - 0.5:
            put(phase + n * p0, _stab(rng), stab)
            n += 1
    return x.astype(np.float32), beats


def measure(x, **params):
    a = bm.analyse_audio(x, bm.Params(**params))
    return a, bm.choose_grid(a)


class PhaseAccuracy(unittest.TestCase):
    def test_first_beat_lands_on_the_hit_not_the_frame(self):
        for phase in (0.4137, 0.0291):
            with self.subTest(phase=phase):
                x, beats = track(128.0, phase, 40.0, hat=0.5)
                a, grid = measure(x)
                self.assertAlmostEqual(grid.bpm, 128.0, delta=0.02)
                # Phase within 3 ms of the true first kick (one hop is 11.6 ms;
                # the old script's frame-start stamp was ~31 ms early).
                self.assertLess(abs(grid.phase - beats[0]), 0.003)
                notes = bm.build_notes(a, grid)
                on_beat = [n['t'] for n in notes if np.min(np.abs(beats - n['t'])) < 0.05]
                err = [np.min(np.abs(beats - t)) for t in on_beat]
                self.assertLess(max(err), 0.003)

    def test_latency_is_measured_for_the_params(self):
        # Where a flux peak sits depends on the window and the hop: it is
        # measured, and it moves when they do.
        coarse = bm.detector_latency(bm.Params())
        fine = bm.detector_latency(bm.Params(win=512, hop=128))
        self.assertGreater(coarse, 0.02)
        self.assertLess(coarse, 0.045)
        self.assertLess(fine, coarse - 0.008)


class HarmonicSelection(unittest.TestCase):
    def test_four_on_the_floor_with_dotted_quarter_stabs_is_not_its_3_2_alias(self):
        # Stadium Rave's shape: a kick on every beat, a hat on every off-beat
        # and an accent every 1.5 beats. Both 125 and 83.3 sit on onsets; only
        # 125 has a kick on every beat.
        x, beats = track(125.0, 0.25, 60.0, hat=0.9, stab_every=1.5, stab=1.0)
        a, grid = measure(x)
        self.assertAlmostEqual(grid.bpm, 125.0, delta=0.03)
        self.assertLess(abs(grid.phase - beats[0]), 0.003)   # the kick, not the hat
        evaluated = [c['bpm'] for c in a.candidates]
        for alias in (62.5, 83.33, 250.0):
            if 60 <= alias <= 200:
                self.assertTrue(any(abs(b / alias - 1) < 0.02 for b in evaluated),
                                f'{alias} BPM was never evaluated: {evaluated}')

    def test_bare_kicks_are_not_halved(self):
        x, _ = track(150.0, 0.2, 40.0)
        _, grid = measure(x)
        self.assertAlmostEqual(grid.bpm, 150.0, delta=0.03)

    def test_sixteenth_hats_are_not_the_beat(self):
        x, beats = track(100.0, 0.31, 40.0, hat=0.6, sixteenths=0.5)
        _, grid = measure(x)
        self.assertAlmostEqual(grid.bpm, 100.0, delta=0.03)
        self.assertLess(abs(grid.phase - beats[0]), 0.003)


class NoAccumulatedDrift(unittest.TestCase):
    def test_a_non_integer_lag_stays_on_the_kick_for_the_whole_song(self):
        # 127.3 BPM is 40.6 frames a beat at hop 256: rounding the lag and
        # stepping it — what the old script did — loses 0.4 frames (4.6 ms)
        # every beat.
        bpm = 127.3
        x, beats = track(bpm, 0.37, 150.0, hat=0.5)
        a, grid = measure(x)
        p = a.params
        fps = p.sr / p.hop
        stepped = round(60.0 / bpm * fps) / fps * np.arange(len(beats))
        self.assertGreater(abs(stepped[-1] - (beats[-1] - beats[0])), 1.0)

        notes = bm.build_notes(a, grid)
        t = np.array([n['t'] for n in notes])
        on = t[np.min(np.abs(beats[:, None] - t[None, :]), axis=0) < 0.05]
        err = np.min(np.abs(beats[:, None] - on[None, :]), axis=0)
        self.assertGreater(on[-1], 145.0)                 # the end is covered
        self.assertLess(err.max(), 0.003)                 # ...and still on it
        head, tail = err[on < 20].mean(), err[on > 130].mean()
        self.assertLess(abs(tail - head), 0.0015)
        report = bm.grid_report(a, grid)
        self.assertLess(abs(report['driftMsPerMin']), 0.5)

    def test_one_grid_is_refused_for_a_real_tempo_change(self):
        # One grid cannot fit 124 -> 127 BPM. The sections each choose their
        # own and say so, which is what makes main() refuse instead of
        # writing a drifting chart — and a constant song passes the same check.
        x, _ = track(124.0, 0.3, 120.0, hat=0.5, bpm_after=127.0, change_at=60.0)
        a, grid = measure(x)
        report = bm.grid_report(a, grid)
        self.assertIsNotNone(bm.grid_misfit(report, a.params))
        local = sorted(s['localBpm'] for s in report['sections'])
        self.assertAlmostEqual(local[0], 124.0, delta=0.1)
        self.assertAlmostEqual(local[-1], 127.0, delta=0.1)

        x, _ = track(124.0, 0.3, 120.0, hat=0.5)
        a, grid = measure(x)
        report = bm.grid_report(a, grid)
        self.assertIsNone(bm.grid_misfit(report, a.params))
        for s in report['sections']:
            self.assertLess(abs(s['offsetMs']), 2.0)


class ChartContent(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.x, cls.beats = track(125.0, 0.25, 60.0, hat=0.9, stab_every=1.5, stab=1.0)

    def chart(self):
        a, grid = measure(self.x)
        notes = bm.build_notes(a, grid)
        return bm.chart_json(bm.build_chart(a, grid, notes, chart_id='synthetic', track='x/y',
                                            title='T', title_key=None, playable=60))

    def test_identical_input_gives_identical_bytes(self):
        self.assertEqual(self.chart(), self.chart())

    def test_notes_are_ordered_on_the_grid_and_playable(self):
        import json
        chart = json.loads(self.chart())
        p = bm.Params()
        t = np.array([n['t'] for n in chart['notes']])
        self.assertTrue(np.all(np.diff(t) >= p.min_gap_sec))
        self.assertEqual(chart['playableSec'], 60)
        self.assertEqual(set(chart['lanes']), set(bm.LANES))
        lanes = [n['lane'] for n in chart['notes']]
        self.assertTrue(set(lanes) <= set(bm.LANES))
        for i in range(2, len(lanes)):
            self.assertFalse(lanes[i] == lanes[i - 1] == lanes[i - 2], f'triple at {i}')
        last = {}
        for n in chart['notes']:
            if n['lane'] in last:
                self.assertGreaterEqual(n['t'] - last[n['lane']], p.min_same_lane_sec)
            last[n['lane']] = n['t']
        # Every note is a beat or a half-beat of the declared grid.
        k = (t - chart['offsetSec']) / chart['beatSec'] * 2
        self.assertLess(np.abs(k - np.round(k)).max() * chart['beatSec'] / 2, 0.0002)

    def test_an_override_is_an_input_and_says_so(self):
        a = bm.analyse_audio(self.x, bm.Params())
        grid = bm.override_grid(a, 125.0)
        self.assertEqual(grid.source, 'override')
        self.assertLess(abs(grid.phase - self.beats[0]), 0.006)
        pinned = bm.override_grid(a, 125.0, 0.25 + 4 * 0.48)
        self.assertAlmostEqual(pinned.phase, 0.25, places=9)


if __name__ == '__main__':
    unittest.main()
