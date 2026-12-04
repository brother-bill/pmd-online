import { TestBed } from '@angular/core/testing';
import { PmdSaveBlobSchema, SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import { pmdRosterMigrations, pmdRosterSchema } from '../database/database.schema';

/**
 * A stuck HELD item has to survive the trip home (doc 30 §1.4).
 *
 * The bag half proved this with `pmdBag` v1 `stickyQty`; this is the same
 * proof for the other inventory, and it has one more hop to clear. A held
 * item lives on a roster row, and roster rows go to the SERVER — where
 * `z.object` strips anything the contract does not declare. An undeclared
 * `heldItemSticky` would therefore be cleansed for free by the first cloud
 * round-trip, which is a duplication bug wearing a sync bug's clothes.
 */
describe('sticky held items — persistence (doc 30 §1.4)', () => {
    function harness(seed: Parameters<typeof fakeDatabaseService>[0] = {}) {
        const db = fakeDatabaseService(seed);
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [SaveService, { provide: DatabaseService, useValue: db.service }],
        });
        return { save: TestBed.inject(SaveService), db };
    }

    function rosterRow(overrides: Record<string, unknown> = {}) {
        return {
            id: 'bulbasaur-1',
            species: 'Bulbasaur',
            dexNo: 1,
            level: 10,
            xp: 0,
            moves: ['Tackle'],
            heldItem: 'power_band',
            partySlot: 1,
            isBossRecruit: false,
            recruitedAt: '2026-09-21T00:00:00.000Z',
            ...overrides,
        };
    }

    describe('the local schema', () => {
        it('declares heldItemSticky at v7 without requiring it', () => {
            // v7 is the version that ADDED the flag, and the schema has moved
            // past it since (v8 = `moveLinks`). What has to hold is that the
            // v7 step still exists to carry a v6 save across this field — not
            // that v7 is still the head, which pinning `version` asserted by
            // accident and would break every later, unrelated addition.
            expect(pmdRosterSchema.version).toBeGreaterThanOrEqual(7);
            expect(typeof pmdRosterMigrations[7]).toBe('function');
            expect(pmdRosterSchema.properties.heldItemSticky).toEqual({ type: 'boolean' });
            expect(pmdRosterSchema.required).not.toContain('heldItemSticky');
        });

        it('passes a v6 document through unchanged — absent means clean', () => {
            const v6 = rosterRow();
            expect(pmdRosterMigrations[7](v6)).toEqual(v6);
            expect((pmdRosterMigrations[7](v6) as { heldItemSticky?: boolean }).heldItemSticky)
                .toBeUndefined();
        });
    });

    describe('the local save', () => {
        it('round-trips the flag through updateRosterEntry', async () => {
            const { save } = harness({ roster: [rosterRow()] });
            await save.updateRosterEntry('bulbasaur-1', { heldItemSticky: true });
            expect((await save.getRoster())[0].heldItemSticky).toBe(true);

            // …and the Cleanse Orb's write is the same call with false
            await save.updateRosterEntry('bulbasaur-1', { heldItemSticky: false });
            expect((await save.getRoster())[0].heldItemSticky).toBe(false);
        });

        it('reads a pre-v7 Pokémon as holding a CLEAN item', async () => {
            const { save } = harness({ roster: [rosterRow()] });
            const member = (await save.getRoster())[0];
            expect(member.heldItem).toBe('power_band');
            expect(member.heldItemSticky).toBeFalsy();
        });
    });

    describe('leaving a dungeon (owner, 2026-12-04)', () => {
        it('unstickAll frees every stuck bag count and every stuck held item, and says how many', async () => {
            const { save } = harness({
                roster: [
                    rosterRow({ heldItemSticky: true }),
                    rosterRow({ id: 'eevee-1', species: 'Eevee', dexNo: 133, heldItem: 'oran_berry', partySlot: -1, heldItemSticky: true }),
                    rosterRow({ id: 'clean-1', heldItemSticky: false }),
                ],
                bag: [
                    { itemId: 'oran_berry', qty: 5, stickyQty: 2 },
                    { itemId: 'apple_red', qty: 3 },
                ],
            });
            expect(await save.unstickAll()).toBe(4);
            expect((await save.getRoster()).map(m => m.heldItemSticky === true)).toEqual([false, false, false]);
            expect(await save.getBag()).toEqual([
                { itemId: 'oran_berry', qty: 5, stickyQty: 0 },
                { itemId: 'apple_red', qty: 3, stickyQty: 0 },
            ]);
            // The copies are spendable now: the bag's own refusal is gone.
            expect(await save.removeFromBag('oran_berry', 5)).toBe(true);
        });

        it('is a no-op on a save with nothing stuck', async () => {
            const { save } = harness({ roster: [rosterRow()], bag: [{ itemId: 'apple_red', qty: 3 }] });
            expect(await save.unstickAll()).toBe(0);
            expect(await save.getBag()).toEqual([{ itemId: 'apple_red', qty: 3, stickyQty: 0 }]);
        });

        it('writes nothing for a visit that is no longer live', async () => {
            const { save } = harness({ roster: [rosterRow({ heldItemSticky: true })] });
            expect(await save.unstickAll(() => false)).toBe(0);
            expect((await save.getRoster())[0].heldItemSticky).toBe(true);
        });
    });

    describe('the wire contract', () => {
        /** The smallest blob the server accepts, with one roster member. */
        function blob(member: Record<string, unknown>) {
            return {
                profile: {
                    id: 'main',
                    teamName: 'Team Test',
                    money: 0,
                    rankPoints: 0,
                    storyFlags: {},
                    updatedAt: '2026-09-21T00:00:00.000Z',
                },
                roster: [member],
                bag: [],
                progress: {
                    id: 'main',
                    highestUnlockedIndex: 1,
                    clearedIds: [],
                    updatedAt: '2026-09-21T00:00:00.000Z',
                },
                savedAt: '2026-09-21T00:00:00.000Z',
                schemaVersion: SAVE_SCHEMA_VERSION,
            };
        }

        it('keeps heldItemSticky instead of stripping it (doc 21 §3.6 / M-A)', () => {
            const parsed = PmdSaveBlobSchema.parse(
                blob(rosterRow({ heldItemSticky: true })),
            );
            expect(parsed.roster[0].heldItemSticky).toBe(true);
        });

        it('accepts a member without it — absent = nothing stuck', () => {
            const parsed = PmdSaveBlobSchema.parse(blob(rosterRow()));
            expect(parsed.roster[0].heldItemSticky).toBeUndefined();
        });

        it('refuses a non-boolean rather than storing a truthy string', () => {
            expect(() =>
                PmdSaveBlobSchema.parse(blob(rosterRow({ heldItemSticky: 'yes' }))),
            ).toThrow();
        });
    });
});
