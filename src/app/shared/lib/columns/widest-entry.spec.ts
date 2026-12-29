import { describe, expect, it } from 'vitest';
import { widestEntry } from './widest-entry';

describe('widestEntry', () => {
    it('puts each entry on a line of one CSS string, once', () => {
        expect(widestEntry(['Swords Dance', 'Double-Edge', 'Swords Dance'])).toBe('"Swords Dance\\a Double-Edge"');
    });

    it('is no content at all for a column nobody fills', () => {
        expect(widestEntry([])).toBe('none');
        expect(widestEntry(['', ''])).toBe('none');
    });

    it('leaves out entries too short to be the widest, and counts a kana as two', () => {
        expect(widestEntry(['Thunder Wave', 'Ember', 'Scratch'])).toBe('"Thunder Wave\\a Scratch"');
        expect(widestEntry(['ちょくせん', 'Front of'])).toBe('"ちょくせん\\a Front of"');
    });

    it('cannot be ended early by an entry', () => {
        expect(widestEntry(['a"b\\c\nd'])).toBe('"a\\"b\\\\c d"');
    });
});
