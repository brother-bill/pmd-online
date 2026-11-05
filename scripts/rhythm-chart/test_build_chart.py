"""
Tests for build_chart.py on synthetic audio of a KNOWN grid.

    ~/.venvs/pmd-rhythm/bin/python -I -m unittest discover -s scripts/rhythm-chart -p 'test_*.py'
"""
from __future__ import annotations

import importlib.util
import json
import os
import sys
import tempfile
import unittest
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('build_chart', os.path.join(HERE, 'build_chart.py'))
bc = importlib.util.module_from_spec(spec)
sys.modules['build_chart'] = bc
spec.loader.exec_module(bc)

SR = 22050


def drum_loop(bpm: float, offset: float, seconds: float, quiet_from: float | None = None) -> np.ndarray:
    """Four-on-the-floor: kick on every beat, hat on every off-beat, snare on 2 and 4."""
    rng = np.random.default_rng(3)
    y = np.zeros(int(seconds * SR), dtype=np.float32)
    period = 60 / bpm
    n = 0
    while offset + n * period < seconds - 0.3:
        for half in (0, 1):
            t = offset + n * period + half * period / 2
            i = int(round(t * SR))
            m = int(0.15 * SR)
            tt = np.arange(m) / SR
            loud = 0.25 if quiet_from is not None and t >= quiet_from else 1.0
            if half == 0:
                hit = np.sin(2 * np.pi * (50 + 80 * np.exp(-tt * 30)) * tt) * np.exp(-tt * 16)
                if n % 2 == 1:
                    hit = hit + rng.standard_normal(m) * 0.4 * np.exp(-tt * 22)
            else:
                hit = np.diff(rng.standard_normal(m + 1)) * 0.3 * np.exp(-tt * 70)
            y[i:i + m] += (hit[: len(y) - i] * 0.6 * loud).astype(np.float32)
        n += 1
    return y + rng.standard_normal(len(y)).astype(np.float32) * 0.001


def write_wav(path: str, y: np.ndarray) -> None:
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(y, -1, 1) * 32767).astype('<i2').tobytes())


class BuildChartTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.mkdtemp()
        cls.wav = os.path.join(cls.dir, 'song.wav')
        write_wav(cls.wav, drum_loop(128.0, 0.412, 60.0, quiet_from=40.0))

    def run_build(self, out_name: str = 'test-song.json') -> dict:
        out = os.path.join(self.dir, out_name)
        bc.main([self.wav, out, '--id', 'test-song', '--title', 'Test', '--credit', 'synthetic',
                 '--track', 'custom/test-song', '--playable-seconds', '30'])
        with open(out, encoding='utf-8') as f:
            return json.load(f)

    def test_grid_matches_the_synthetic_tempo_and_phase(self):
        chart = self.run_build()
        self.assertAlmostEqual(chart['timing']['bpm'], 128.0, delta=0.05)
        period_ms = 60000 / 128.0
        # The first beat is the synthetic offset, modulo one beat, within 3 ms.
        err = (chart['timing']['offsetMs'] - 412.0 + period_ms / 2) % period_ms - period_ms / 2
        self.assertLess(abs(err), 3.0)
        self.assertEqual(chart['timing']['tempoChanges'], [])

    def test_notes_sit_on_the_grid_and_obey_the_lane_rules(self):
        chart = self.run_build()
        bpm, offset = chart['timing']['bpm'], chart['timing']['offsetMs']
        period = 60000 / bpm
        for name, diff in chart['difficulties'].items():
            notes = diff['notes']
            self.assertGreater(len(notes), 10, name)
            last_by_lane = {}
            for i, (ms, lane, kind) in enumerate(notes):
                halves = (ms - offset) / (period / 2)
                self.assertLess(abs(halves - round(halves)) * period / 2, 1.0)
                self.assertEqual(kind, 'tap')
                if lane in last_by_lane:
                    self.assertGreater(ms - last_by_lane[lane], 140, (name, i))
                last_by_lane[lane] = ms
                if i >= 2:
                    self.assertFalse(notes[i - 1][1] == lane and notes[i - 2][1] == lane, (name, i))
        # Harder is denser.
        counts = [len(chart['difficulties'][d]['notes']) for d in ('easy', 'normal', 'hard')]
        self.assertLess(counts[0], counts[1])
        self.assertLessEqual(counts[1], counts[2])

    def test_byte_identical_reruns(self):
        self.run_build('test-song.json')
        a = open(os.path.join(self.dir, 'test-song.json'), 'rb').read()
        other = os.path.join(self.dir, 'again')
        os.makedirs(other, exist_ok=True)
        bc.main([self.wav, os.path.join(other, 'test-song.json'), '--id', 'test-song', '--title', 'Test',
                 '--credit', 'synthetic', '--track', 'custom/test-song', '--playable-seconds', '30'])
        b = open(os.path.join(other, 'test-song.json'), 'rb').read()
        self.assertEqual(a, b)

    def test_sections_tile_the_song(self):
        chart = self.run_build()
        secs = chart['sections']
        self.assertEqual(secs[0]['startMs'], 0)
        self.assertEqual(secs[-1]['endMs'], chart['audio']['durationMs'])
        for a, b in zip(secs, secs[1:]):
            self.assertEqual(a['endMs'], b['startMs'])

    def test_mulberry32_matches_the_game(self):
        # mulberry32(1) from @singularity/pmd-contracts, first three draws.
        rng = bc.Mulberry32(1)
        draws = [round(rng.next(), 10) for _ in range(3)]
        self.assertEqual(draws, [0.6270739406, 0.0027357212, 0.52744704])


if __name__ == '__main__':
    unittest.main()
