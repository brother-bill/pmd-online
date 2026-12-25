/**
 * The loop finder on music made up here, where the right answer is known:
 * a rip that plays its loop twice and fades, one that ends just into its
 * second pass, a piece that never repeats, and one that ends in quiet.
 * Run: `pnpm run test:dir scripts/audio/music-loops-core.spec.ts` (or `test:dir scripts`).
 */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { LOOP_RATE, findLoop, findSplice, onsetLag, quietEnds } from './music-loops-core.ts';

/** A seeded stream in 0..1, so a failure is the same failure twice. */
function stream(seed: number): () => number {
    let state = seed;
    return () => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647;
}

/** `seconds` of plucked notes, four a second, each two pitches of a pentatonic scale. */
function melody(seconds: number, seed: number): Float32Array {
    const random = stream(seed);
    const out = new Float32Array(Math.round(seconds * LOOP_RATE));
    const scale = [0, 2, 4, 7, 9];
    for (let at = 0; at < out.length; at += LOOP_RATE / 4) {
        for (const octave of [0, 1]) {
            const pitch = 220 * 2 ** (octave + Math.floor(random() * 2) + scale[Math.floor(random() * 5)] / 12);
            for (let i = 0; i < LOOP_RATE / 2 && at + i < out.length; i++) {
                out[at + i] += 0.2 * Math.exp((-6 * i) / LOOP_RATE) * Math.sin((2 * Math.PI * pitch * i) / LOOP_RATE);
            }
        }
    }
    return out;
}

function join(...parts: Float32Array[]): Float32Array {
    const out = new Float32Array(parts.reduce((n, part) => n + part.length, 0));
    let at = 0;
    for (const part of parts) {
        out.set(part, at);
        at += part.length;
    }
    return out;
}

function fadeOut(x: Float32Array): Float32Array {
    return x.map((v, i) => v * 10 ** ((-30 * i) / x.length / 20));
}

const INTRO = melody(6, 11);
const LOOP = melody(24.25, 23);

test('finds the loop of a rip that plays it twice and fades out, and leaves it before the fade', () => {
    const file = join(INTRO, LOOP, LOOP, fadeOut(LOOP.slice(0, 10 * LOOP_RATE)));
    const loop = findLoop(file)!;
    assert.equal(loop.shape, 'two passes, then a fade');
    assert.ok(Math.abs(loop.lengthS - 24.25) < 0.001, `length ${loop.lengthS}`);
    assert.ok(Math.abs(loop.fromS - 6) < 1, `repeats from ${loop.fromS}`);

    const splice = findSplice(file, loop, 2, 0.12);
    assert.ok(Math.abs(splice.endS - splice.startS - 24.25) < 0.001);
    assert.ok(splice.startS >= 6, 'joins after the intro');
    assert.ok(splice.endS + 0.12 <= 6 + 2 * 24.25, 'leaves before the fade');
    assert.ok(splice.match > 0.99);
});

test('finds the loop of a rip that ends just into its second pass', () => {
    const file = join(INTRO, LOOP, LOOP.slice(0, 2.5 * LOOP_RATE));
    const loop = findLoop(file)!;
    assert.equal(loop.shape, 'one pass and its overlap');
    assert.ok(Math.abs(loop.lengthS - 24.25) < 0.001, `length ${loop.lengthS}`);

    const splice = findSplice(file, loop, 2, 0.12);
    assert.ok(splice.endS + 0.12 <= file.length / LOOP_RATE, 'the crossfade fits in the file');
    assert.ok(splice.startS >= 6 && splice.startS <= 8.5);
});

test('says so when a piece never repeats', () => {
    assert.equal(findLoop(melody(60, 5)), null);
});

test('lines two passes up by their notes, not by the nearest pitch period', () => {
    const file = join(LOOP, LOOP);
    const true_ = LOOP.length;
    // 18 ms off, as the home theme's waveform match was.
    const found = onsetLag(file, true_ + LOOP_RATE, true_ + 288, 10 * LOOP_RATE)!;
    assert.ok(Math.abs(found - true_) <= 32, `${((found - true_) / LOOP_RATE) * 1000} ms off`);
    // Wind has no notes to go by.
    const random = stream(3);
    assert.equal(onsetLag(new Float32Array(20 * LOOP_RATE).map(() => random() - 0.5), 12 * LOOP_RATE, 10 * LOOP_RATE, 6 * LOOP_RATE), null);
});

test('measures the quiet at both ends of a piece with an ending', () => {
    const file = join(new Float32Array(0.5 * LOOP_RATE), melody(20, 9), new Float32Array(3 * LOOP_RATE));
    const { headS, tailS } = quietEnds(file, LOOP_RATE);
    assert.ok(Math.abs(headS - 0.5) < 0.06, `head ${headS}`);
    assert.ok(tailS >= 3 && tailS < 3.6, `tail ${tailS}`);
});
