import { describe, expect, it } from 'vitest';
import { filterChatText } from './chat-filter';

describe('chat word filter (doc 19 §6)', () => {
    it('replaces filtered words with glyphs', () => {
        expect(filterChatText('what the fuck')).toBe('what the ♪♪♪');
    });

    it('is case-insensitive', () => {
        expect(filterChatText('SHIT happens')).toBe('♪♪♪ happens');
    });

    it('catches digit/symbol substitutions', () => {
        expect(filterChatText('sh1t')).toBe('♪♪♪');
        expect(filterChatText('fuuuck')).toBe('♪♪♪');
        expect(filterChatText('b1tch')).toBe('♪♪♪');
    });

    it('leaves clean text alone (Scunthorpe-safe word boundaries)', () => {
        expect(filterChatText('Let’s pass through Scunthorpe quickly')).toBe(
            'Let’s pass through Scunthorpe quickly',
        );
        expect(filterChatText('grass-type assault class')).toBe(
            'grass-type assault class',
        );
    });

    it('filters every occurrence (attached symbols go with the word — they double as substitutions)', () => {
        expect(filterChatText('shit! shit!')).toBe('♪♪♪ ♪♪♪');
        expect(filterChatText('total shit, honestly')).toBe('total ♪♪♪, honestly');
    });
});
