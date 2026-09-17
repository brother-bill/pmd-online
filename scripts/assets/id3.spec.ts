import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { id3Credits, id3Size } from './id3.ts';

function tag(version: number, text: Uint8Array): Uint8Array {
    const size = text.length;
    const frameSize = version === 3 ? [0, 0, size >> 8, size & 255]
        : [0, 0, size >> 7, size & 127];
    const body = [...Buffer.from('TCOM'), ...frameSize, 0, 0, ...text];
    return new Uint8Array([...Buffer.from('ID3'), version, 0, 0, 0, 0, body.length >> 7, body.length & 127, ...body]);
}

test('preserves the shipped UTF-16 composer string without assigning individual tracks', () => {
    const bytes = tag(3, new Uint8Array([1, 255, 254, ...Buffer.from('Arata Iiyoshi/Hideki Sakamoto\0', 'utf16le')]));
    assert.deepEqual(id3Credits(bytes), { TCOM: 'Arata Iiyoshi/Hideki Sakamoto' });
    assert.equal(id3Size(bytes), bytes.length);
});

test('supports v2.4 syncsafe lengths larger than 127 and UTF-8', () => {
    const name = 'é'.repeat(100);
    assert.deepEqual(id3Credits(tag(4, new Uint8Array([3, ...Buffer.from(name)]))), { TCOM: name });
});

test('does not treat missing, truncated or unsupported metadata as verified credits', () => {
    assert.deepEqual(id3Credits(new Uint8Array([255, 251, 0])), {});
    const bytes = tag(3, new Uint8Array([0, 65]));
    assert.throws(() => id3Credits(bytes.slice(0, -1)), /Truncated/);
    bytes[5] = 128;
    assert.throws(() => id3Credits(bytes), /flags/);
});
