import { describe, expect, it } from 'vitest';
import { contractFingerprint, fnv1a32, parseSquareV5Atlas, squareV5AtlasKey } from './square-v5-atlas';

/**
 * v5's sprite atlas index (`scripts/square_v5_atlas.py` writes it): trusted
 * only when cut from the contract the client read, naming a png in its own
 * folder; anything else and every sheet loads on its own.
 */

const index = (overrides: Record<string, unknown> = {}, frames: Record<string, unknown> = { 'objects/a.png': { frame: { x: 2, y: 2, w: 5, h: 6 } } }) => ({
    frames,
    meta: { image: 'square-v5-atlas-61bc2209.png', contract: contractFingerprint('{"v":5}'), ...overrides },
});

describe('the contract fingerprint', () => {
    it('is FNV-1a 32 over UTF-8, the published vectors (square_v5_atlas_test.py pins the same three)', () => {
        const bytes = (text: string) => new TextEncoder().encode(text);
        expect(fnv1a32(bytes(''))).toBe('811c9dc5');
        expect(fnv1a32(bytes('a'))).toBe('e40c292c');
        expect(fnv1a32(bytes('foobar'))).toBe('bf9cf968');
    });

    it("reads a contract's text as its UTF-8 bytes, accents included", () => {
        expect(contractFingerprint('é')).toBe(fnv1a32(new Uint8Array([0xc3, 0xa9])));
    });
});

describe('parseSquareV5Atlas', () => {
    const fingerprint = contractFingerprint('{"v":5}');

    it('reads an index cut from this contract: its png beside the contract, its frames by sheet path', () => {
        expect(parseSquareV5Atlas(index(), fingerprint)).toEqual({
            atlas: { image: 'atlas/square-v5-atlas-61bc2209.png', frames: { 'objects/a.png': { frame: { x: 2, y: 2, w: 5, h: 6 } } } },
        });
    });

    it('refuses one cut from another contract, so a re-exported contract never draws stale sprites', () => {
        const read = parseSquareV5Atlas(index({ contract: '00000000' }), fingerprint);
        expect(read.atlas).toBeNull();
        expect(read.problem).toContain('re-run scripts/square_v5_atlas.py');
    });

    it('refuses an image outside its folder or not an atlas png', () => {
        for (const image of ['../base.png', 'https://evil.test/a.png', 'square-v5-atlas-xyz.png', 42]) {
            expect(parseSquareV5Atlas(index({ image }), fingerprint).atlas).toBeNull();
        }
    });

    it('drops a frame that is not a whole rect, and refuses an index left with none', () => {
        const frames = {
            'objects/a.png': { frame: { x: 0, y: 0, w: 4, h: 4 } },
            'objects/neg.png': { frame: { x: -1, y: 0, w: 4, h: 4 } },
            'objects/frac.png': { frame: { x: 0.5, y: 0, w: 4, h: 4 } },
            'objects/empty.png': { frame: { x: 0, y: 0, w: 0, h: 4 } },
            'objects/none.png': 'nope',
        };
        expect(Object.keys(parseSquareV5Atlas(index({}, frames), fingerprint).atlas?.frames ?? {})).toEqual(['objects/a.png']);
        expect(parseSquareV5Atlas(index({}, { 'objects/neg.png': frames['objects/neg.png'] }), fingerprint)).toEqual({ atlas: null, problem: 'no frames' });
        expect(parseSquareV5Atlas('junk', fingerprint).atlas).toBeNull();
    });

    it('keys its texture by png, so a repack in the same session is a new texture', () => {
        const a = parseSquareV5Atlas(index(), fingerprint).atlas!;
        const b = parseSquareV5Atlas(index({ image: 'square-v5-atlas-00000001.png' }), fingerprint).atlas!;
        expect(squareV5AtlasKey(a)).not.toBe(squareV5AtlasKey(b));
    });
});
