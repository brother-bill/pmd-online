/**
 * The encode script's own checks, offline: reading the gapless info out of
 * a Xing/LAME header, and finding the lag between a sound and its encode.
 * Run: `pnpm run test:dir scripts/audio/encode-mp3.spec.ts` (or `test:dir scripts`).
 */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { bestLag, lameGapless } from './encode-mp3.ts';

/** An MPEG-1 Layer III frame's first bytes carrying a Xing tag and a LAME extension. */
function xingFrame(tag: 'Xing' | 'Info', delay: number, padding: number, id3 = 0): Uint8Array {
    const bytes = new Uint8Array(id3 + 400);
    if (id3) bytes.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, id3 - 10]);
    bytes.set([0xff, 0xfb, 0x90, 0x64], id3);
    const xing = id3 + 4 + 32;
    bytes.set(new TextEncoder().encode(tag), xing);
    const lame = xing + 120;
    bytes.set(new TextEncoder().encode('LAME3.100'), lame);
    bytes.set([delay >> 4, ((delay & 0x0f) << 4) | (padding >> 8), padding & 0xff], lame + 21);
    return bytes;
}

test('reads the encoder delay and padding from a Xing or Info header, after an ID3 tag too', () => {
    // Select.mp3 on the CDN: delay 576, padding 1177 (read on 2026-12-02).
    assert.deepEqual(lameGapless(xingFrame('Xing', 576, 1177)), { delay: 576, padding: 1177 });
    assert.deepEqual(lameGapless(xingFrame('Info', 576, 4095)), { delay: 576, padding: 4095 });
    assert.deepEqual(lameGapless(xingFrame('Xing', 576, 1039, 64)), { delay: 576, padding: 1039 });
});

test('an MP3 with no Xing/LAME header has no gapless info', () => {
    const bare = new Uint8Array(400);
    bare.set([0xff, 0xfb, 0x90, 0x64]);
    assert.equal(lameGapless(bare), null);
});

test('finds the lag between a sound and a copy of it shifted by the encoder delay', () => {
    const source = new Float32Array(8000);
    for (let i = 300; i < 2000; i++) source[i] = Math.sin(i / 7) * Math.exp(-(i - 300) / 600);
    assert.equal(bestLag(source, source), 0);
    // Untrimmed, a LAME encode starts 1,105 samples late.
    const late = new Float32Array(source.length + 1105);
    late.set(source, 1105);
    assert.equal(bestLag(source, late), 1105);
});
