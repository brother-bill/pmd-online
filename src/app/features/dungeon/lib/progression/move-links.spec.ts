import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    canLinkAt,
    chainForMove,
    chainFrom,
    linkAccuracyScale,
    linkBoxRequiredAt,
    linksAfterAppend,
    normalizeMoveLinks,
    toggleMoveLink,
} from './move-links';

/**
 * The link model (doc 30 §1.6). Everything here is about the two properties
 * the shape was chosen for: an illegal chain cannot be expressed, and a
 * moveset that moves underneath the flags cannot leave them pointing at
 * nothing.
 */
const MOVES = ['Ember', 'Scratch', 'Growl', 'Smokescreen'];

describe('normalizeMoveLinks', () => {
    it('has one flag per GAP, not one per move', () => {
        expect(normalizeMoveLinks(MOVES)).toHaveLength(MOVES.length - 1);
        expect(normalizeMoveLinks(['Ember'])).toEqual([]);
        expect(normalizeMoveLinks([])).toEqual([]);
    });

    it('trims flags a shrunken moveset no longer has gaps for', () => {
        // The save was written with four moves; the Pokémon has two now.
        expect(normalizeMoveLinks(['Ember', 'Scratch'], [true, true, true])).toEqual([true]);
    });

    it('fills a moveset that grew with unlinked gaps', () => {
        expect(normalizeMoveLinks(MOVES, [true])).toEqual([true, false, false]);
    });

    it('coerces anything that is not exactly true to false', () => {
        const ragged = [1, 'yes', null, undefined] as unknown as boolean[];
        expect(normalizeMoveLinks(MOVES, ragged)).toEqual([false, false, false]);
    });

    it('cuts a chain longer than the cap, keeping its head', () => {
        // Three moves is the cap, so the third gap (which would make four)
        // comes off and the chain the player built keeps its first move.
        expect(BALANCE.maxLinkedMoves).toBe(3);
        expect(normalizeMoveLinks(MOVES, [true, true, true])).toEqual([true, true, false]);
    });

    it('lets a cut chain start a fresh one after the break', () => {
        const six = ['a', 'b', 'c', 'd', 'e', 'f'];
        // Five straight links: the cap stops the first run at three moves,
        // and the run restarts from there rather than everything after the
        // cut going unlinked forever.
        expect(normalizeMoveLinks(six, [true, true, true, true, true])).toEqual([
            true, true, false, true, true,
        ]);
    });
});

describe('chainFrom / chainForMove', () => {
    it('is the slot alone when nothing is linked', () => {
        expect(chainFrom(MOVES, [false, false, false], 0)).toEqual([0]);
        expect(chainForMove(MOVES, [false, false, false], 'Ember')).toEqual(['Ember']);
    });

    it('walks forward through a run of links', () => {
        expect(chainForMove(MOVES, [true, true, false], 'Ember')).toEqual([
            'Ember',
            'Scratch',
            'Growl',
        ]);
    });

    it('fires from the MIDDLE of a chain forward, never backward', () => {
        // EoS does not reach back to a move the player has already passed.
        expect(chainForMove(MOVES, [true, true, false], 'Scratch')).toEqual([
            'Scratch',
            'Growl',
        ]);
    });

    it('never yields more moves than the cap', () => {
        const six = ['a', 'b', 'c', 'd', 'e', 'f'];
        expect(chainFrom(six, [true, true, true, true, true], 0)).toHaveLength(
            BALANCE.maxLinkedMoves,
        );
    });

    it('answers a move the Pokémon does not have with just that move', () => {
        expect(chainForMove(MOVES, [true, true, false], 'Surf')).toEqual(['Surf']);
    });

    it('answers an out-of-range slot with nothing at all', () => {
        expect(chainFrom(MOVES, [], -1)).toEqual([]);
        expect(chainFrom(MOVES, [], 9)).toEqual([]);
    });
});

describe('canLinkAt / toggleMoveLink', () => {
    it('refuses a gap that has no move after it', () => {
        expect(canLinkAt(MOVES, [false, false, false], MOVES.length - 1)).toBe(false);
        expect(canLinkAt(MOVES, [false, false, false], -1)).toBe(false);
    });

    it('refuses a link that would join two runs past the cap', () => {
        // Slots 0-1 are a chain and 2-3 are a chain; joining them is four.
        expect(canLinkAt(MOVES, [true, false, true], 1)).toBe(false);
        expect(toggleMoveLink(MOVES, [true, false, true], 1)).toEqual([true, false, true]);
    });

    it('allows a link that lands exactly ON the cap', () => {
        expect(canLinkAt(MOVES, [true, false, false], 1)).toBe(true);
        expect(toggleMoveLink(MOVES, [true, false, false], 1)).toEqual([true, true, false]);
    });

    it('always allows turning a link off, even inside a full chain', () => {
        expect(canLinkAt(MOVES, [true, true, false], 0)).toBe(true);
        expect(toggleMoveLink(MOVES, [true, true, false], 0)).toEqual([false, true, false]);
    });

    it('never mutates the array it was handed', () => {
        const links = [false, false, false];
        const next = toggleMoveLink(MOVES, links, 0);
        expect(links).toEqual([false, false, false]);
        expect(next).toEqual([true, false, false]);
    });
});

describe('linkAccuracyScale', () => {
    it('charges nothing for an ordinary single move', () => {
        expect(linkAccuracyScale(1)).toBe(1);
    });

    it('taxes every cast in a chain the same, however long it is', () => {
        expect(linkAccuracyScale(2)).toBe(BALANCE.linkedMoveAccuracyScale);
        expect(linkAccuracyScale(3)).toBe(BALANCE.linkedMoveAccuracyScale);
    });
});

describe('linksAfterAppend', () => {
    it('lands a newly learned move unlinked', () => {
        const before = ['Ember', 'Scratch'];
        const after = [...before, 'Growl'];
        expect(linksAfterAppend(after, normalizeMoveLinks(before, [true]))).toEqual([
            true,
            false,
        ]);
    });
});

describe('linkBoxRequiredAt (the Link Box, owner 2026-09-22)', () => {
    it('charges a box for a link made in a dungeon', () => {
        expect(BALANCE.linkBoxRequiredInDungeon).toBe(true);
        expect(linkBoxRequiredAt('dungeon')).toBe(true);
    });

    it('never charges one at a hub counter — Sky parity', () => {
        // The relearner station arranges nothing: it swaps a move in place and
        // PRESERVES the flags around the slot. If a counter ever grows a Link
        // Moves page, this flag is what decides whether it costs, and it
        // shipping false is the documented default.
        expect(BALANCE.linkBoxRequiredAtCounter).toBe(false);
        expect(linkBoxRequiredAt('counter')).toBe(false);
    });

    it('reads the flags rather than hard-coding the answer', () => {
        // `as const` is a compile-time assertion, not `Object.freeze`, so the
        // flags really are writable — and restored in a `finally` for the
        // reason `item-registry.spec.ts` spells out: `isolate: false` shares
        // this module object with every spec in the worker.
        const flags = BALANCE as unknown as {
            linkBoxRequiredInDungeon: boolean;
            linkBoxRequiredAtCounter: boolean;
        };
        const dungeon = flags.linkBoxRequiredInDungeon;
        const counter = flags.linkBoxRequiredAtCounter;
        try {
            flags.linkBoxRequiredInDungeon = false;
            flags.linkBoxRequiredAtCounter = true;
            expect(linkBoxRequiredAt('dungeon')).toBe(false);
            expect(linkBoxRequiredAt('counter')).toBe(true);
        } finally {
            flags.linkBoxRequiredInDungeon = dungeon;
            flags.linkBoxRequiredAtCounter = counter;
        }
    });
});
