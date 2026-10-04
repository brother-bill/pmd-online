import { SHARE_CODE_LENGTH, generateShareCode, normalizeShareCode } from './share-code';

describe('party share codes (doc 10 §2)', () => {
    it('generates 6-char codes from the unambiguous alphabet', () => {
        const code = generateShareCode(() => 0.5);
        expect(code).toHaveLength(SHARE_CODE_LENGTH);
        expect(normalizeShareCode(code)).toBe(code);
    });

    it('normalizes user input (case, spaces, dashes)', () => {
        expect(normalizeShareCode(' qk7pw3 ')).toBe('QK7PW3');
        expect(normalizeShareCode('QK-7P W3')).toBe('QK7PW3');
    });

    it('repairs what a paste or a phone keyboard adds (#1406 §5)', () => {
        expect(normalizeShareCode(' QK7PW3 ')).toBe('QK7PW3');
        expect(normalizeShareCode('QK7-PW3')).toBe('QK7PW3');
        expect(normalizeShareCode('QK7 PW3')).toBe('QK7PW3');
        // Full-width (iOS / IME) input folds to ASCII through NFKC.
        expect(normalizeShareCode('ＱＫ７ＰＷ３')).toBe('QK7PW3');
        expect(normalizeShareCode('ｑｋ７－ｐｗ３')).toBe('QK7PW3');
    });

    it('never drops a letter or digit to make a code fit', () => {
        expect(normalizeShareCode('QK7PW0')).toBeNull();
        expect(normalizeShareCode('QK7PWO')).toBeNull();
        // Outside the alphabet, so an error — not silently QK7PW3.
        expect(normalizeShareCode('QK70PW3')).toBeNull();
        expect(normalizeShareCode('QK7PW31')).toBeNull();
        expect(normalizeShareCode('QK7PWÉ3')).toBeNull();
        expect(normalizeShareCode('ＱＫ７ＰＷ０')).toBeNull();
    });

    it('rejects wrong lengths and ambiguous characters', () => {
        expect(normalizeShareCode('SHORT')).toBeNull();
        expect(normalizeShareCode('TOOLONG42')).toBeNull();
        expect(normalizeShareCode('QK0PW3')).toBeNull(); // 0 not in alphabet
        expect(normalizeShareCode('QKIPW3')).toBeNull(); // I not in alphabet
    });
});
