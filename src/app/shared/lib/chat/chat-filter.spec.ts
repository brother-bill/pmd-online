import { filterChatText as relayFilter } from '@singularity/pmd-contracts';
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

    it('is the relay’s filter, not a copy of it (audit WORLD-03)', () => {
        // The Zosma relay filters world free text with pmd-contracts' list,
        // and hashes a reported line after that filter: a second list here
        // would let the two ends disagree about what a line says.
        expect(filterChatText).toBe(relayFilter);
    });
});
