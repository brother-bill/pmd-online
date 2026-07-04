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

    it('rejects wrong lengths and ambiguous characters', () => {
        expect(normalizeShareCode('SHORT')).toBeNull();
        expect(normalizeShareCode('TOOLONG42')).toBeNull();
        expect(normalizeShareCode('QK0PW3')).toBeNull(); // 0 not in alphabet
        expect(normalizeShareCode('QKIPW3')).toBeNull(); // I not in alphabet
    });
});
