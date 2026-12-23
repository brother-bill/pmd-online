import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { normalizeMoveLinks, toggleMoveLink } from '../lib/progression/move-links';
import { writePitMovePick } from '../lib/progression/pit-move-picks';
import { PIT_ENTRY_LEVEL } from '../../../shared/config/pit-config';
import type { PmdPitPartyMember, PmdRosterEntry } from '../../../core/services/database/database.service';

/**
 * The Pit's copies and the roster's move links, through the scene's own
 * methods (owner 2026-12-04): a rebuilt Pit copy starts unlinked, a link made in the
 * Pit is parked with the run and resumed from it, and none of it is ever
 * written to the roster, so the roster's links are there again after the run.
 */

const ROSTER_MOVES = ['Flamethrower', 'Slash', 'Dragon Rage', 'Scary Face'];

function rosterLeader(): PmdRosterEntry {
    return {
        id: 'charmander-1',
        dexNo: 4,
        species: 'Charmander',
        level: 40,
        xp: 50_000,
        moves: [...ROSTER_MOVES],
        moveLinks: [true, true, false],
        heldItem: null,
        partySlot: 0,
        isBossRecruit: false,
        recruitedAt: '2026-12-04T00:00:00.000Z',
    };
}

/** The scene's own methods, called on a bare object holding what they read. */
const pitCopyOf = DungeonScene.prototype['pitCopyOf'];
const snapshotPitParty = DungeonScene.prototype['snapshotPitParty'];
const persistLeader = DungeonScene.prototype['persistLeader'];

describe('the Pit and the roster move links', () => {
    it('enters the Pit with a copy that carries none of the roster links', async () => {
        const roster = rosterLeader();
        const copy = await pitCopyOf.call({ pitResumeParty: null } as unknown as DungeonScene, roster);

        expect(copy.level).toBe(PIT_ENTRY_LEVEL);
        expect(copy.moves).not.toEqual(ROSTER_MOVES);
        expect(copy.moveLinks?.every(linked => !linked)).toBe(true);
    });

    it('keeps the player moves and their links when all are learnable by the entry level', async () => {
        // Owner 2026-12-19: Scratch, Growl and Ember are Charmander's by
        // level 4, so the copy fights with the player's own pick, in its
        // slots, rather than the level's last four rows.
        const roster: PmdRosterEntry = { ...rosterLeader(), moves: ['Ember', 'Scratch', 'Growl'], moveLinks: [true, false] };
        const copy = await pitCopyOf.call({ pitResumeParty: null } as unknown as DungeonScene, roster);

        expect(copy.level).toBe(PIT_ENTRY_LEVEL);
        expect(copy.moves).toEqual(['Ember', 'Scratch', 'Growl']);
        expect(copy.moveLinks).toEqual([true, false]);
    });

    it('parks the links made in the Pit with the run, and resumes them from there', async () => {
        const roster = rosterLeader();
        const copy = await pitCopyOf.call({ pitResumeParty: null } as unknown as DungeonScene, roster);
        // A Link Box on the floor: the copy's first two moves are chained.
        const runLinks = toggleMoveLink(copy.moves, copy.moveLinks ?? [], 0);
        expect(runLinks[0]).toBe(true);

        const snapshot = snapshotPitParty.call({
            leaderEntry: copy,
            playerAdapter: {
                stats: createEntityStats('Charmander', PIT_ENTRY_LEVEL),
                moves: [...copy.moves],
                heldItem: null,
            },
            turnEngine: { getMoveLinks: () => [...runLinks] },
            entityGrid: { getAllAllies: () => [] },
            allyRoster: new Map(),
        } as unknown as DungeonScene) as PmdPitPartyMember[];
        expect(snapshot[0].moveLinks).toEqual(runLinks);

        // Rest, then Resume: the copy comes back from the snapshot with the
        // run's links, over a roster entry that still holds its own.
        const resumed = await pitCopyOf.call(
            { pitResumeParty: snapshot } as unknown as DungeonScene,
            rosterLeader(),
        );
        expect(resumed.moves).toEqual(copy.moves);
        expect(resumed.moveLinks).toEqual(normalizeMoveLinks(copy.moves, runLinks));
    });

    it('enters with the moves picked on this device, and a resumed run keeps them after the pick changes', async () => {
        const roster = rosterLeader();
        const before = structuredClone(roster);
        writePitMovePick(roster.id, ['Ember', 'Scratch'], [roster.id]);
        const copy = await pitCopyOf.call({ pitResumeParty: null } as unknown as DungeonScene, roster);
        expect(copy.moves).toEqual(['Ember', 'Scratch']);
        expect(copy.moveLinks).toEqual([false]);

        const snapshot = snapshotPitParty.call({
            leaderEntry: copy,
            playerAdapter: {
                stats: createEntityStats('Charmander', PIT_ENTRY_LEVEL),
                moves: [...copy.moves],
                heldItem: null,
            },
            turnEngine: { getMoveLinks: () => [false] },
            entityGrid: { getAllAllies: () => [] },
            allyRoster: new Map(),
        } as unknown as DungeonScene) as PmdPitPartyMember[];

        writePitMovePick(roster.id, ['Growl'], [roster.id]);
        const resumed = await pitCopyOf.call({ pitResumeParty: snapshot } as unknown as DungeonScene, roster);
        expect(resumed.moves).toEqual(['Ember', 'Scratch']);
        // A fresh run takes the new pick; the roster never changed.
        const fresh = await pitCopyOf.call({ pitResumeParty: null } as unknown as DungeonScene, roster);
        expect(fresh.moves).toEqual(['Growl']);
        expect(roster).toEqual(before);
    });

    it('never writes a Pit link to the roster, so the roster links are back after the run', async () => {
        const roster = rosterLeader();
        const before = structuredClone(roster);
        const copy = await pitCopyOf.call({ pitResumeParty: null } as unknown as DungeonScene, roster);
        const runLinks = toggleMoveLink(copy.moves, copy.moveLinks ?? [], 0);
        const updateRosterEntry = vi.fn(async () => undefined);

        await persistLeader.call({
            run: { isPit: () => true, isDojo: () => false },
            leaderEntry: copy,
            playerAdapter: { id: 'player', stats: createEntityStats('Charmander', PIT_ENTRY_LEVEL), moves: copy.moves },
            turnEngine: { getMoveLinks: () => runLinks, getPpSnapshot: () => [] },
            entityGrid: { getAllAllies: () => [] },
            allyRoster: new Map(),
            saveService: { updateRosterEntry },
        } as unknown as DungeonScene);

        expect(updateRosterEntry).not.toHaveBeenCalled();
        expect(roster).toEqual(before);
        expect(roster.moveLinks).toEqual([true, true, false]);
    });
});
