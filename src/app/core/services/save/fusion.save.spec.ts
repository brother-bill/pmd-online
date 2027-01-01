import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PmdRosterEntrySchema, PmdSaveBlobSchema, type AcquisitionSlotGrant, type PmdSaveBlob } from '@singularity/pmd-contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RxStorage } from 'rxdb';
import { entryFormeSpecies } from '../../../shared/lib/pokemon-data';
import { BALANCE } from '../../../shared/config/balance.config';
import { campOwnedFlag, habitatOf } from '../../../shared/lib/camp-housing/camp-housing';
import { defaultRosterFilters } from '../../../shared/lib/roster/roster-query';
import { movesInForme } from '../../../shared/lib/pokemon-data/fusions';
import { DatabaseService, type PmdRosterEntry } from '../database/database.service';
import { saveTestStorage, uniqueDbName } from '../database/save-database.testing';
import { SyncService } from '../sync/sync.service';
import { RosterIdentityService, type RosterIdentityChange } from './roster-identity.service';
import { SaveService } from './save.service';

/**
 * The saved link of a fusion (schema v18, doc 113 §4), over a REAL RxDB: one
 * note on one entry, the partner's entry never written, and a note that is no
 * longer true taken off.
 */

const UUID = '0b6b2c1e-7f0e-4d0c-9a56-1f2f3a4b5c6d';

function entry(overrides: Partial<PmdRosterEntry> & { id: string }): PmdRosterEntry {
    return {
        species: 'Kyurem', dexNo: 646, level: 60, xp: 900, moves: ['Scary Face', 'Glaciate', 'Dragon Pulse'],
        heldItem: null, partySlot: 0, isBossRecruit: true, recruitedAt: '2026-12-01T00:00:00.000Z', ...overrides,
    };
}
const kyurem = (overrides: Partial<PmdRosterEntry> = {}) => entry({ id: 'kyurem', ...overrides });
const zekrom = (overrides: Partial<PmdRosterEntry> = {}) =>
    entry({ id: 'zekrom', species: 'Zekrom', dexNo: 644, moves: ['Fusion Bolt', 'Slash'], partySlot: -1, ...overrides });
const NOTE = { id: 'zekrom', species: 'Zekrom' };

interface Internals {
    DB_NAME: string;
    storage: RxStorage<unknown, unknown>;
    database: { close(): Promise<unknown> } | null;
    initDatabase(): Promise<boolean>;
}

let open: (() => Promise<unknown>) | null = null;

/** One page over the named save (`forme.save.spec.ts`'s boot). */
async function boot(name: string) {
    await open?.();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const db = TestBed.inject(DatabaseService);
    await vi.waitFor(() => expect(db.openFailure()).not.toBeNull());
    const internals = db as unknown as Internals;
    internals.DB_NAME = name;
    internals.storage = saveTestStorage();
    expect(await internals.initDatabase()).toBe(true);
    await db.ready;
    open = async () => { open = null; await internals.database!.close(); };
    const save = TestBed.inject(SaveService);
    const { pmdRoster } = await db.collections();
    const stored = async (id: string) => (await save.getRosterEntry(id))!;
    return { db, save, pmdRoster, stored };
}

async function withRoster(...roster: PmdRosterEntry[]) {
    const name = uniqueDbName('fusion');
    const page = await boot(name);
    for (const member of roster) await page.pmdRoster.insert(member);
    return { name, ...page };
}

beforeEach(() => {
    for (const method of ['error', 'warn', 'info', 'log'] as const) vi.spyOn(console, method).mockImplementation(() => undefined);
});

afterEach(async () => {
    await open?.();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe('fuse, save, reload, separate', () => {
    it.each<[string, Partial<PmdRosterEntry>]>([
        ['as it joined', {}],
        ['registered', { id: UUID, registered: true, registeredAt: '2026-12-02T00:00:00.000Z', acquisitionKey: UUID }],
        ['holding an item, shiny and with a nickname', { heldItem: 'power_band', heldItemSticky: true, shiny: true, nickname: 'Volt' }],
        ['with everything a Pokémon can have', {
            pp: [3, 20], moveLinks: [true], iq: 400, gender: 'M', favorite: true, statBoosts: { atk: 5, maxHp: 10 },
            iqSkillsOff: ['Gap Prober'], look: 2, origin: 'boss',
        }],
    ])('the partner is the same, byte for byte: %s', async (_how, extra) => {
        const partner = zekrom(extra);
        const first = await withRoster(kyurem(), partner);
        const before = JSON.stringify(await first.stored(partner.id));
        const alone = JSON.stringify(await first.stored('kyurem'));

        expect(await first.save.setFusedWith('kyurem', { id: partner.id, species: 'Zekrom' })).toBe(true);
        const second = await boot(first.name);
        expect(entryFormeSpecies(await second.stored('kyurem'))).toBe('Kyurem-Black');
        expect(await second.save.endFalseFusions()).toBe(0);
        expect(JSON.stringify(await second.stored(partner.id))).toBe(before);

        await second.save.setFusedWith('kyurem', null);
        const third = await boot(first.name);
        expect(JSON.stringify(await third.stored(partner.id))).toBe(before);
        expect(JSON.stringify(await third.stored('kyurem'))).toBe(alone);
    });

    it('each is one write to the one entry, so a tab closed at any moment leaves two complete Pokémon', async () => {
        const page = await withRoster(kyurem(), zekrom());
        const writes: string[] = [];
        const sub = page.pmdRoster.$.subscribe(event => writes.push(`${event.operation} ${event.documentId}`));
        // Closed before, between or after: there is no between.
        await page.save.setFusedWith('kyurem', NOTE);
        await page.save.setFusedWith('kyurem', null);
        await vi.waitFor(() => expect(writes).toEqual(['UPDATE kyurem', 'UPDATE kyurem']));
        sub.unsubscribe();
        const again = await boot(page.name);
        expect(await again.stored('kyurem')).toEqual(kyurem());
        expect(await again.stored('zekrom')).toEqual(zekrom());
    });

    it('tells the bodies on screen, and only of a change', async () => {
        const { save } = await withRoster(kyurem(), zekrom());
        const told: RosterIdentityChange[] = [];
        TestBed.inject(RosterIdentityService).changes.subscribe(change => told.push(change));
        await save.setFusedWith('kyurem', NOTE);
        await save.setFusedWith('kyurem', NOTE);
        expect(told.map(({ after }) => after.fusedWith)).toEqual([NOTE]);
        await save.setFusedWith('kyurem', null);
        expect('fusedWith' in told[1].after).toBe(false);
        expect(await save.setFusedWith('nobody', NOTE)).toBe(false);
    });

    it('a save from before the field opens with nobody fused', async () => {
        const { save, stored } = await withRoster(kyurem(), zekrom());
        expect(await save.endFalseFusions()).toBe(0);
        expect('fusedWith' in (await stored('kyurem'))).toBe(false);
    });
});

describe('the saved moves keep their plain names', () => {
    it('whatever a fused body writes back: a level-up, a new move, a reorder', async () => {
        const { save, stored } = await withRoster(kyurem({ fusedWith: NOTE }), zekrom());
        const body = movesInForme((await stored('kyurem')).moves, 'Kyurem-Black');
        expect(body).toEqual(['Fusion Bolt', 'Freeze Shock', 'Dragon Pulse']);
        await save.updateRosterEntry('kyurem', { level: 61, moves: body, pp: [1, 2, 3] });
        expect(await stored('kyurem')).toMatchObject({ level: 61, moves: kyurem().moves, pp: [1, 2, 3] });
        await save.updateRosterEntry('kyurem', { moves: ['Outrage', 'Freeze Shock', 'Fusion Bolt'] }, () => true);
        expect((await stored('kyurem')).moves).toEqual(['Outrage', 'Glaciate', 'Scary Face']);
        // Its fusion ended while the run was out.
        await save.setFusedWith('kyurem', null);
        await save.updateRosterEntry('kyurem', { moves: ['Fusion Bolt'] });
        expect((await stored('kyurem')).moves).toEqual(['Scary Face']);
    });

    it('leaves Zekrom’s own Fusion Bolt, and a patch with no moves, alone', async () => {
        const { save, stored } = await withRoster(kyurem(), zekrom());
        await save.updateRosterEntry('zekrom', { moves: ['Slash', 'Fusion Bolt'] });
        expect((await stored('zekrom')).moves).toEqual(['Slash', 'Fusion Bolt']);
        await save.updateRosterEntry('kyurem', { xp: 5 });
        expect(await stored('kyurem')).toEqual(kyurem({ xp: 5 }));
    });
});

describe('a Pokémon’s id changes when the Guild registers it (trap 1)', () => {
    const at = '2027-01-01T00:00:00.000Z';
    const grant = { acquisitionKey: UUID, shiny: false, gender: null } as unknown as AcquisitionSlotGrant;

    it('the partner gets its register id while fused, and the pair holds', async () => {
        const { save, stored } = await withRoster(kyurem({ fusedWith: NOTE }), zekrom());
        expect(await save.adoptRegisteredId('zekrom', UUID, at)).toMatchObject({ id: UUID });
        expect((await stored('kyurem')).fusedWith).toEqual({ id: UUID, species: 'Zekrom' });
        expect(await save.endFalseFusions()).toBe(0);
    });

    it('so does a granted identity, asked for twice', async () => {
        const { save, stored, pmdRoster } = await withRoster(kyurem({ fusedWith: NOTE }), zekrom());
        await save.takeGrantedIdentity('zekrom', grant);
        await save.takeGrantedIdentity('zekrom', grant);
        expect((await stored('kyurem')).fusedWith).toEqual({ id: UUID, species: 'Zekrom' });
        expect(await pmdRoster.findOne('zekrom').exec()).toBeNull();
        expect(await save.endFalseFusions()).toBe(0);
    });

    it('a page closed halfway through a granted identity finishes it on the next', async () => {
        const { save, stored, pmdRoster } = await withRoster(
            kyurem({ fusedWith: NOTE }), zekrom(), zekrom({ id: UUID, acquisitionKey: UUID }));
        await save.takeGrantedIdentity('zekrom', grant);
        expect((await stored('kyurem')).fusedWith?.id).toBe(UUID);
        expect(await pmdRoster.findOne('zekrom').exec()).toBeNull();
    });

    it('the fused one keeps its note under its own new id', async () => {
        const { save, stored } = await withRoster(kyurem({ fusedWith: NOTE }), zekrom());
        await save.adoptRegisteredId('kyurem', UUID, at);
        expect((await stored(UUID)).fusedWith).toEqual(NOTE);
    });
});

describe('a fusion that is no longer true ends by itself', () => {
    it.each<[string, readonly PmdRosterEntry[]]>([
        ['an older tab set the partner free or sent it to another game', []],
        ['an older tab put the partner in the party', [zekrom({ partySlot: 1 })]],
        ['the id is another Pokémon’s', [zekrom({ species: 'Reshiram', dexNo: 643 })]],
    ])('%s: the note goes, and nothing else', async (_how, others) => {
        const { save, stored } = await withRoster(kyurem({ fusedWith: NOTE }), ...others);
        const told: RosterIdentityChange[] = [];
        TestBed.inject(RosterIdentityService).changes.subscribe(change => told.push(change));
        expect(await save.endFalseFusions()).toBe(1);
        expect(await stored('kyurem')).toEqual(kyurem());
        for (const other of others) expect(await stored(other.id)).toEqual(other);
        expect(told).toHaveLength(1);
        expect(await save.endFalseFusions()).toBe(0);
    });
});

describe('the cloud copy', () => {
    async function blobOf(...roster: PmdRosterEntry[]): Promise<PmdSaveBlob> {
        await withRoster(...roster);
        return PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(await TestBed.inject(SyncService).buildSaveBlob())));
    }

    it('carries the note, and a restore brings both back fused (an admin restore is one such)', async () => {
        const blob = await blobOf(kyurem({ fusedWith: NOTE }), zekrom());
        expect(blob.roster.find(member => member.id === 'kyurem')?.fusedWith).toEqual(NOTE);
        const { save, stored } = await withRoster();
        expect(await save.importBlob(blob)).not.toHaveProperty('rosterFilled');
        expect(await stored('kyurem')).toEqual(kyurem({ fusedWith: NOTE }));
        expect(await stored('zekrom')).toEqual(zekrom());
    });

    it('an older tab’s whole save, or an older server’s, drops the note: both are there, apart', async () => {
        const blob = await blobOf(kyurem({ fusedWith: NOTE }), zekrom());
        const older = PmdRosterEntrySchema.omit({ fusedWith: true });
        const { save, stored } = await withRoster(kyurem({ fusedWith: NOTE }), zekrom());
        await save.importBlob({ ...blob, roster: blob.roster.map(member => older.parse(member)) }, { rosterLocal: 'device' });
        expect(await stored('kyurem')).toEqual(kyurem());
        expect(await stored('zekrom')).toEqual(zekrom());
    });

    it('a restore whose partner is in the party ends it before it is written, and says the roster differs', async () => {
        const blob = await blobOf(kyurem({ fusedWith: NOTE }), zekrom({ partySlot: 1 }));
        const { save, stored } = await withRoster();
        expect(await save.importBlob(blob)).toMatchObject({ rosterFilled: true });
        expect(await stored('kyurem')).toEqual(kyurem());
        expect(await stored('zekrom')).toEqual(zekrom({ partySlot: 1 }));
    });

    it('the save holds the contract’s note and no other', async () => {
        const { pmdRoster } = await withRoster();
        await expect(pmdRoster.insert(kyurem({ fusedWith: { id: 'zekrom' } as never }))).rejects.toThrow();
        await expect(pmdRoster.insert(kyurem({ fusedWith: { id: 'x'.repeat(65), species: 'Zekrom' } }))).rejects.toThrow();
    });
});

describe('nothing takes the partner while it is inside (doc 113 §3)', () => {
    /** A second Zekrom and a second Kyurem, both stronger, so the two that are fused are the ones a clean-up would pick. */
    const spares = () => [
        kyurem({ fusedWith: NOTE, partySlot: 1, origin: 'boss' }),
        zekrom({ heldItem: 'power_band', origin: 'boss', level: 5 }),
        entry({ id: 'hero', species: 'Pikachu', dexNo: 25, origin: 'quiz' }),
        kyurem({ id: 'kyurem-2', level: 99, partySlot: -1, origin: 'boss' }),
        zekrom({ id: 'zekrom-2', level: 99, origin: 'boss' }),
    ];

    it('no Set free, alone, together or with everyone marked', async () => {
        const { save, stored } = await withRoster(...spares());
        const before = [await stored('kyurem'), await stored('zekrom')];
        for (const ids of [['zekrom'], ['kyurem'], ['kyurem', 'zekrom']]) {
            const outcome = await save.releaseFromRoster(ids, { thanksAt: new Date('2027-01-01T12:00:00Z') });
            expect(outcome).toEqual({ freed: [], refused: ids.map(id => ({ id, reason: 'fused' })), stored: [], thanks: null });
        }
        const all = await save.releaseFromRoster(['kyurem', 'zekrom', 'kyurem-2', 'zekrom-2']);
        expect(all.freed.map(({ id }) => id)).toEqual(['kyurem-2', 'zekrom-2']);
        expect([await stored('kyurem'), await stored('zekrom')]).toEqual(before);
        // Nor is its item banked.
        expect(await save.getStorage()).toEqual([]);
    });

    it('it is no spare, nor is the fused one, and neither is counted in what a release pays', async () => {
        const { save } = await withRoster(...spares());
        // The Kyurem in the party is the one that stays, fused or not, so the other is a spare as ever.
        expect((await save.spareDuplicates(defaultRosterFilters())).map(({ id }) => id)).toEqual(['kyurem-2']);
        await save.setFusedWith('kyurem', null);
        expect((await save.spareDuplicates(defaultRosterFilters())).map(({ id }) => id).sort()).toEqual(['kyurem-2', 'zekrom']);
        await save.setFusedWith('kyurem', NOTE);
        expect(await save.previewSpareThanks(['zekrom', 'kyurem'], new Date('2027-01-01T12:00:00Z'))).toBeNull();
    });

    it('neither joins nor leads, by any door, and both work again once they are two', async () => {
        const { save, stored } = await withRoster(...spares());
        await save.mutateProfile(current => ({
            patch: { storyFlags: { ...current.storyFlags, [campOwnedFlag(habitatOf('Zekrom'))]: true } }, result: null,
        }));
        const before = await stored('zekrom');
        expect(await save.moveToParty('zekrom')).toBe(false);
        await save.setLeader('zekrom');
        expect(await stored('zekrom')).toEqual(before);
        expect((await save.getLeader())?.id).toBe('hero');
        await save.setFusedWith('kyurem', null);
        expect(await save.moveToParty('zekrom')).toBe(true);
    });

    it('is not the Town look while it is inside, and is again after', async () => {
        const { save } = await withRoster(...spares());
        expect(await save.setTownLook('zekrom')).toBe(false);
        await save.setFusedWith('kyurem', null);
        expect(await save.setTownLook('zekrom')).toBe(true);
        expect((await save.getTownLook()).look?.id).toBe('zekrom');
        await save.setFusedWith('kyurem', NOTE);
        expect((await save.getTownLook()).look?.id).toBe('hero');
        await save.setFusedWith('kyurem', null);
        expect((await save.getTownLook()).look?.id).toBe('zekrom');
    });

    it('no clean-up on the way into town, over a full roster too, writes it', async () => {
        const { save, stored, pmdRoster } = await withRoster(...spares());
        const fill = BALANCE.rosterCap - (await save.getRosterCount());
        await pmdRoster.bulkInsert(Array.from({ length: fill }, (_, i) => entry({ id: `f${i}`, species: 'Zekrom', dexNo: 644, partySlot: -1, moves: [] })));
        expect(await save.canAddToRoster()).toBe(false);
        const before = JSON.stringify(await stored('zekrom'));
        await save.endFalseFusions();
        await save.pruneFreedPokemonRecords();
        await save.ensureCampLedger();
        await save.returnExtraBoosts();
        await save.settleParkedHands();
        await save.settlePartySlots([]);
        await save.getParty();
        // At the cap the two can still be separated, and fused again: nobody is added.
        expect(await save.setFusedWith('kyurem', null)).toBe(true);
        expect(await save.setFusedWith('kyurem', NOTE)).toBe(true);
        expect(JSON.stringify(await stored('zekrom'))).toBe(before);
        expect(await save.getRosterCount()).toBe(BALANCE.rosterCap);
    });

    it('a note that would not be true is not written', async () => {
        const { save, stored } = await withRoster(...spares(), entry({ id: 'walker', species: 'Zekrom', dexNo: 644, partySlot: 2 }));
        for (const note of [NOTE, { id: 'nobody', species: 'Zekrom' }, { id: 'walker', species: 'Zekrom' }, { id: 'zekrom-2', species: 'Reshiram' }]) {
            expect(await save.setFusedWith('kyurem-2', note), note.id).toBe(false);
        }
        expect('fusedWith' in (await stored('kyurem-2'))).toBe(false);
        expect(await save.setFusedWith('kyurem-2', { id: 'zekrom-2', species: 'Zekrom' })).toBe(true);
    });

    /**
     * Every line that takes a Pokémon off the roster, and why it cannot take
     * one of a fusion. A new one fails here until it asks `fusionLinks`.
     */
    it('there is no other way off the roster', () => {
        const LEAVING: Readonly<Record<string, string>> = {
            'core/services/save/save.service.ts removeFromRoster': 'the delete itself, for the callers below',
            'core/services/save/save.service.ts releaseFromRoster': 'Set free: refuses both (`fused`)',
            'core/services/save/save.service.ts dropAwayElsewhere': 'the server says another game has it already',
            'core/services/transfer/brobot-transfer.service.ts removeFromRoster': 'sendBack refuses both before it asks',
            'core/services/transfer/minecraft-transfer.service.ts removeFromRoster': 'send refuses both before it asks (`minecraftSendBlock`)',
            'core/services/sync/sync.service.ts dropAwayElsewhere': 'the server’s answer',
            'core/services/sync/roster-rows/roster-rows.service.ts dropAwayElsewhere': 'the server’s answer',
            'features/fishing/services/fishing.service.ts releaseFromRoster': 'Set free',
            'features/dungeon/ui/dialog/team-management-dialog/team-management-dialog.component.ts releaseFromRoster': 'Set free',
        };
        const root = join(process.cwd(), 'src/app');
        const found = readdirSync(root, { recursive: true, encoding: 'utf8' })
            .filter(file => file.endsWith('.ts') && !/\.(spec|testing)\.ts$/.test(file))
            .flatMap(file => [...readFileSync(join(root, file), 'utf8').matchAll(/save\.(removeFromRoster|releaseFromRoster|dropAwayElsewhere)\(|async (removeFromRoster|releaseFromRoster|dropAwayElsewhere)\(ids|async (releaseFromRoster)\(/g)]
                .map(([, call, own, release]) => `${file.replaceAll('\\', '/')} ${call ?? own ?? release}`));
        expect([...new Set(found)].sort()).toEqual(Object.keys(LEAVING).sort());
    });
});
