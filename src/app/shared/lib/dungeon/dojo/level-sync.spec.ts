import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    anySynced,
    applyLevelSync,
    levelSyncRow,
    previewLevelSync,
} from './level-sync';
import { getDefaultMoveset } from '../turn-system/entity-stats-factory';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';

/**
 * Level sync (doc 25 §5.1), and the reason it is a module rather than a
 * private scene method: the pre-bout brief and the party that actually
 * walks onto the mat must be the SAME computation. A player who reads
 * "Flamethrower, Slash…" at the door and then opens a move menu holding
 * something else has been told a lie by the UI, which is a worse bug than
 * the silence it replaced (playtest, 2026-09-12).
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom).
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SCENE_SRC = join(nodeProcess?.cwd() ?? '', 'src/app/core/scenes/dungeon/dungeon.scene.ts');

function entry(overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'roster-1',
        species: 'Charmander',
        dexNo: 4,
        level: 10,
        xp: 120,
        moves: ['Ember', 'Metronome', 'Dig', 'Slash'],
        pp: [10, 5, 5, 5],
        partySlot: 0,
        isBossRecruit: false,
        recruitedAt: '2026-09-12T00:00:00.000Z',
        ...overrides,
    };
}

describe('level sync', () => {
    describe('at or under the cap', () => {
        it('keeps the real level and the real moveset', async () => {
            const row = await levelSyncRow(entry({ level: 15 }), 15);

            expect(row.fightLevel).toBe(15);
            expect(row.fightMoves).toEqual(['Ember', 'Metronome', 'Dig', 'Slash']);
            expect(row.levelSynced).toBe(false);
            expect(row.movesDerived).toBe(false);
        });

        it('still hands the bout a COPY, rested, never the saved entry', async () => {
            const saved = entry({ level: 15 });
            const entrant = await applyLevelSync(saved, 15);

            expect(entrant).not.toBe(saved);
            expect(entrant.moves).not.toBe(saved.moves);
            // PP undefined = enters rested; xp is left alone under the cap
            expect(entrant.pp).toBeUndefined();
            expect(entrant.xp).toBe(120);
            expect(saved.pp).toEqual([10, 5, 5, 5]);
        });
    });

    describe('over the cap', () => {
        it('drops to the cap and derives the moveset from the learnset', async () => {
            const row = await levelSyncRow(entry({ level: 40 }), 15);

            expect(row.ownLevel).toBe(40);
            expect(row.fightLevel).toBe(15);
            expect(row.levelSynced).toBe(true);
            expect(row.movesDerived).toBe(true);
            // The row must report the player's OWN set too — the brief prints
            // both, because "your moves changed" is only legible next to what
            // they changed from.
            expect(row.ownMoves).toEqual(['Ember', 'Metronome', 'Dig', 'Slash']);
            expect(row.fightMoves).toEqual(await getDefaultMoveset('Charmander', 15));
        });

        it('never smuggles a banked level back in: the copy enters with no xp', async () => {
            const entrant = await applyLevelSync(entry({ level: 40 }), 15);

            expect(entrant.level).toBe(15);
            expect(entrant.xp).toBe(0);
            expect(entrant.pp).toBeUndefined();
        });

        it('leaves everything that is not level or moves alone', async () => {
            const saved = entry({ level: 40, heldItem: 'oran-berry', iq: 220, shiny: true });
            const entrant = await applyLevelSync(saved, 15);

            expect(entrant.heldItem).toBe('oran-berry');
            expect(entrant.iq).toBe(220);
            expect(entrant.shiny).toBe(true);
            expect(saved.level).toBe(40); // the roster entry is untouched
        });
    });

    describe('the brief and the entrant are one computation', () => {
        it('previews the whole party in party order', async () => {
            const party = [
                entry({ id: 'a', level: 40, partySlot: 0 }),
                entry({ id: 'b', species: 'Pikachu', dexNo: 25, level: 12, partySlot: 1 }),
            ];

            const rows = await previewLevelSync(party, 15);

            expect(rows.map(r => r.rosterId)).toEqual(['a', 'b']);
            expect(rows[0].levelSynced).toBe(true);
            expect(rows[1].levelSynced).toBe(false);
            expect(anySynced(rows)).toBe(true);
        });

        it('reports a party that is entirely under the cap as unchanged', async () => {
            const rows = await previewLevelSync([entry({ level: 9 })], 15);
            expect(anySynced(rows)).toBe(false);
        });

        it('builds the entrant from exactly the row the player was shown', async () => {
            const saved = entry({ level: 40 });
            const [row] = await previewLevelSync([saved], 15);
            const entrant = await applyLevelSync(saved, 15);

            expect(entrant.level).toBe(row.fightLevel);
            expect(entrant.moves).toEqual([...row.fightMoves]);
        });
    });

    /**
     * Static half, for the same reason dojo-writes-nothing.spec.ts has one:
     * the guarantee above is worth nothing if the scene quietly grows a
     * second copy of the rule. A refactor that re-inlines the derivation
     * fails here rather than silently un-briefing the player.
     */
    it('the dungeon scene derives its dojo entrants from this module', () => {
        const source = readFileSync(SCENE_SRC, 'utf8');
        const dojoCopyOf = /private\s+dojoCopyOf\([\s\S]*?\n {4}\}/.exec(source)?.[0] ?? '';

        expect(dojoCopyOf).toContain('applyLevelSync');
        expect(dojoCopyOf).not.toContain('getDefaultMoveset');
    });
});
