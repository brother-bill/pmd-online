import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyLevelSync, levelSyncRow, previewLevelSync } from './level-sync';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';

/**
 * Level sync (doc 25 §5.1) — a temporary level CAP and nothing else.
 *
 * The moveset rule is the point of this file. The dojo used to re-derive an
 * over-cap copy's moves from the species learnset, which threw away the
 * build the player made; the owner's call (2026-09-12) is that the effort
 * behind a team is exactly what the mat should be measuring. These specs
 * are what stops that derivation coming back.
 *
 * The module is also why the pre-bout brief can be trusted: it and the
 * party that walks onto the mat are the same computation.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom).
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SCENE_SRC = join(nodeProcess?.cwd() ?? '', 'src/app/features/dungeon/scenes/dungeon.scene.ts');

function entry(overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'roster-1',
        species: 'Charmander',
        dexNo: 4,
        level: 10,
        xp: 120,
        moves: ['Flamethrower', 'Dragon Claw', 'Dig', 'Slash'],
        pp: [10, 5, 5, 5],
        partySlot: 0,
        isBossRecruit: false,
        recruitedAt: '2026-09-12T00:00:00.000Z',
        ...overrides,
    };
}

describe('level sync', () => {
    describe('at or under the cap', () => {
        it('keeps the real level and the real moveset', () => {
            const row = levelSyncRow(entry({ level: 15 }), 15);

            expect(row.fightLevel).toBe(15);
            expect(row.moves).toEqual(['Flamethrower', 'Dragon Claw', 'Dig', 'Slash']);
            expect(row.levelSynced).toBe(false);
        });

        it('still hands the bout a COPY, rested, never the saved entry', () => {
            const saved = entry({ level: 15 });
            const entrant = applyLevelSync(saved, 15);

            expect(entrant).not.toBe(saved);
            expect(entrant.moves).not.toBe(saved.moves);
            // PP undefined = enters rested; xp is left alone under the cap
            expect(entrant.pp).toBeUndefined();
            expect(entrant.xp).toBe(120);
            expect(saved.pp).toEqual([10, 5, 5, 5]);
        });
    });

    describe('over the cap', () => {
        it('drops the LEVEL and keeps the moves the player taught it', () => {
            const row = levelSyncRow(entry({ level: 40 }), 15);

            expect(row.ownLevel).toBe(40);
            expect(row.fightLevel).toBe(15);
            expect(row.levelSynced).toBe(true);
            // The regression this file exists for: a capped copy fights with
            // its OWN four moves, not a learnset-derived substitute.
            expect(row.moves).toEqual(['Flamethrower', 'Dragon Claw', 'Dig', 'Slash']);
        });

        it('never smuggles a banked level back in: the copy enters with no xp', () => {
            const entrant = applyLevelSync(entry({ level: 40 }), 15);

            expect(entrant.level).toBe(15);
            expect(entrant.xp).toBe(0);
            expect(entrant.pp).toBeUndefined();
            expect(entrant.moves).toEqual(['Flamethrower', 'Dragon Claw', 'Dig', 'Slash']);
        });

        it('leaves everything that is not the level alone', () => {
            const saved = entry({ level: 40, heldItem: 'oran-berry', iq: 220, shiny: true });
            const entrant = applyLevelSync(saved, 15);

            expect(entrant.heldItem).toBe('oran-berry');
            expect(entrant.iq).toBe(220);
            expect(entrant.shiny).toBe(true);
            expect(saved.level).toBe(40); // the roster entry is untouched
        });
    });

    describe('the open mat (no cap at all)', () => {
        it('changes nothing but the object identity', () => {
            const saved = entry({ level: 80 });
            const row = levelSyncRow(saved, null);
            const entrant = applyLevelSync(saved, null);

            expect(row.levelSynced).toBe(false);
            expect(row.fightLevel).toBe(80);
            expect(entrant.level).toBe(80);
            expect(entrant.xp).toBe(saved.xp); // nothing capped, nothing reset
            expect(entrant.moves).toEqual(saved.moves);
            expect(entrant).not.toBe(saved);
        });

        it('reports no member as synced', () => {
            const rows = previewLevelSync([entry({ level: 80 }), entry({ id: 'b' })], null);
            expect(rows.some(row => row.levelSynced)).toBe(false);
        });
    });

    describe('the brief and the entrant are one computation', () => {
        it('previews the whole party in party order', () => {
            const party = [
                entry({ id: 'a', level: 40, partySlot: 0 }),
                entry({ id: 'b', species: 'Pikachu', dexNo: 25, level: 12, partySlot: 1 }),
            ];

            const rows = previewLevelSync(party, 15);

            expect(rows.map(r => r.rosterId)).toEqual(['a', 'b']);
            expect(rows[0].levelSynced).toBe(true);
            expect(rows[1].levelSynced).toBe(false);
            expect(rows.some(row => row.levelSynced)).toBe(true);
        });

        it('reports a party that is entirely under the cap as unchanged', () => {
            expect(previewLevelSync([entry({ level: 9 })], 15).some(row => row.levelSynced)).toBe(false);
        });

        it('builds the entrant from exactly the row the player was shown', () => {
            const saved = entry({ level: 40 });
            const [row] = previewLevelSync([saved], 15);
            const entrant = applyLevelSync(saved, 15);

            expect(entrant.level).toBe(row.fightLevel);
            expect(entrant.moves).toEqual([...row.moves]);
        });
    });

    /**
     * Static half, for the same reason dojo-writes-nothing.spec.ts has one:
     * the guarantees above are worth nothing if the scene quietly grows a
     * second copy of the rule. A refactor that re-inlines the derivation —
     * or re-introduces a learnset lookup on this path — fails here rather
     * than silently swapping a player's moveset again.
     */
    it('the dungeon scene derives its dojo entrants from this module', () => {
        const source = readFileSync(SCENE_SRC, 'utf8');
        const dojoCopyOf = /private\s+dojoCopyOf\([\s\S]*?\n {4}\}/.exec(source)?.[0] ?? '';

        expect(dojoCopyOf).toContain('applyLevelSync');
        expect(dojoCopyOf).not.toContain('getDefaultMoveset');
    });
});
