import { describe, expect, it, vi } from 'vitest';
import type { PmdPitPartyMember, PmdRosterEntry } from '../../../../core/services/database/database.service';
import { PIT_ENTRY_LEVEL } from '../../../../shared/config/pit-config';
import { applyLevelSync } from '../dojo/level-sync';
import { firstClearEntrant } from './first-clear-cap';
import { toggleMoveLink } from './move-links';
import { pitCopyOf, runCopyMoveLinks } from './run-copy';

/**
 * Move links on run copies (doc 30 §1.6; owner 2026-12-04): a copy whose
 * moveset was rebuilt carries none of the roster's links, a copy that keeps
 * the player's moves keeps them, and nothing a copy links reaches the
 * roster.
 */

/** A level-40 Charmander whose first three moves the player chained. */
function rosterEntry(overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'charmander-1',
        dexNo: 4,
        species: 'Charmander',
        level: 40,
        xp: 50_000,
        moves: ['Flamethrower', 'Slash', 'Dragon Rage', 'Scary Face'],
        moveLinks: [true, true, false],
        heldItem: null,
        partySlot: 0,
        ...overrides,
    } as PmdRosterEntry;
}

/** The species default at the Pit's entry level: not the roster's moves. */
const LEVEL_5_MOVES = ['Scratch', 'Growl', 'Ember'];
const levelFiveMoveset = vi.fn(async (_species: string, _level: number) => [...LEVEL_5_MOVES]);

describe('runCopyMoveLinks', () => {
    it('gives a rebuilt moveset no links at all', () => {
        expect(runCopyMoveLinks(rosterEntry(), LEVEL_5_MOVES)).toEqual([false, false]);
    });

    it('keeps the roster links when the copy fights with the same moves', () => {
        const entry = rosterEntry();
        expect(runCopyMoveLinks(entry, [...entry.moves])).toEqual([true, true, false]);
    });

    it('treats the same moves in other slots as a different moveset', () => {
        // The flags belong to gaps between SLOTS: reordered, they would chain
        // different pairs, so they do not carry.
        const entry = rosterEntry();
        const reordered = ['Scary Face', 'Dragon Rage', 'Slash', 'Flamethrower'];
        expect(runCopyMoveLinks(entry, reordered)).toEqual([false, false, false]);
    });

    it('drops the roster links for a promoted leader whose copy moves differ', () => {
        // A Pit leader switch hands the scene the REAL roster entry, and the
        // promoted ally's carry holds the copy's moves without links.
        const promoted = rosterEntry({ id: 'squirtle-1', moves: ['Hydro Pump', 'Bite'], moveLinks: [true] });
        expect(runCopyMoveLinks(promoted, ['Tackle', 'Tail Whip'])).toEqual([false]);
    });
});

describe('pitCopyOf', () => {
    it('starts a fresh Pit copy at the entry level with no links', async () => {
        const copy = await pitCopyOf(rosterEntry(), undefined, levelFiveMoveset);

        expect(levelFiveMoveset).toHaveBeenCalledWith('Charmander', PIT_ENTRY_LEVEL);
        expect(copy.level).toBe(PIT_ENTRY_LEVEL);
        expect(copy.moves).toEqual(LEVEL_5_MOVES);
        expect(copy.moveLinks).toEqual([false, false]);
    });

    it('keeps the links when the level-5 default IS the roster moveset', async () => {
        // A Pokémon that never learned past its starting moves: the flags
        // are the player's own links on these very moves.
        const entry = rosterEntry({ level: 5, moves: [...LEVEL_5_MOVES], moveLinks: [true, false] });
        const copy = await pitCopyOf(entry, undefined, levelFiveMoveset);
        expect(copy.moveLinks).toEqual([true, false]);
    });

    it('resumes a parked copy with the links it made in the run, not the roster ones', async () => {
        const parked: PmdPitPartyMember = {
            rosterId: 'charmander-1',
            species: 'Charmander',
            dexNo: 4,
            level: 9,
            xp: 300,
            moves: ['Scratch', 'Growl', 'Ember', 'Smokescreen'],
            moveLinks: [false, false, true],
        };
        const copy = await pitCopyOf(rosterEntry(), parked, levelFiveMoveset);

        expect(copy.level).toBe(9);
        expect(copy.moves).toEqual(parked.moves);
        expect(copy.moveLinks).toEqual([false, false, true]);
    });

    it('resumes a snapshot parked before links were saved with no links', async () => {
        const parked: PmdPitPartyMember = {
            rosterId: 'charmander-1',
            species: 'Charmander',
            dexNo: 4,
            level: 7,
            xp: 120,
            // The roster's own moves, by coincidence: still no roster links,
            // because a parked copy only ever resumes ITS run's links.
            moves: ['Flamethrower', 'Slash', 'Dragon Rage', 'Scary Face'],
        };
        const copy = await pitCopyOf(rosterEntry(), parked, levelFiveMoveset);
        expect(copy.moveLinks).toEqual([false, false, false]);
    });

    it('never touches the roster entry, so its links are what they were after the run', async () => {
        const entry = rosterEntry();
        const before = structuredClone(entry);

        const copy = await pitCopyOf(entry, undefined, levelFiveMoveset);
        // A Link Box in the Pit links the COPY's first two moves.
        copy.moveLinks = toggleMoveLink(copy.moves, copy.moveLinks ?? [], 0);

        expect(copy.moveLinks).toEqual([true, false]);
        expect(entry).toEqual(before);
        expect(entry.moveLinks).toEqual([true, true, false]);
    });
});

describe('copies that keep the player moves keep the links', () => {
    it('the dojo level sync keeps them', () => {
        const entry = rosterEntry();
        const synced = applyLevelSync(entry, 20);

        expect(synced.level).toBe(20);
        expect(synced.moves).toEqual(entry.moves);
        expect(synced.moveLinks).toEqual([true, true, false]);
        expect(runCopyMoveLinks(entry, synced.moves)).toEqual([true, true, false]);
    });

    it('the first-clear cap keeps them', () => {
        const entry = rosterEntry({ level: 80, xp: 600_000 });
        const capped = firstClearEntrant(entry, 70);

        expect(capped.level).toBe(70);
        expect(capped.moveLinks).toEqual([true, true, false]);
        expect(runCopyMoveLinks(entry, capped.moves)).toEqual([true, true, false]);
    });
});
