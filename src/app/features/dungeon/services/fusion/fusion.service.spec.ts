import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { RxStorage } from 'rxdb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DatabaseService, type PmdRosterEntry, type PmdRunState } from '../../../../core/services/database/database.service';
import { saveTestStorage, uniqueDbName } from '../../../../core/services/database/save-database.testing';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { RegistryService } from '../../../../core/services/registry/registry.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import { entryFormeSpecies } from '../../../../shared/lib/pokemon-data';
import { enText } from '../../../../../testing/en-pack';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { FusionService, type FusionOutcome } from './fusion.service';

/**
 * Fuse and Separate over a REAL RxDB and the real SaveService (doc 113 §3,
 * §8): what the player does, a page reload between each step, and the
 * partner's entry compared byte for byte.
 */

const UUID = '0b6b2c1e-7f0e-4d0c-9a56-1f2f3a4b5c6d';
const SPLICERS = 'dna_splicers';

const entry = (overrides: Partial<PmdRosterEntry> & { id: string }): PmdRosterEntry => ({
    species: 'Kyurem', dexNo: 646, level: 60, xp: 900, moves: ['Scary Face', 'Glaciate', 'Dragon Pulse'],
    heldItem: null, partySlot: 0, isBossRecruit: true, recruitedAt: '2026-12-01T00:00:00.000Z', ...overrides,
});
const kyurem = (overrides: Partial<PmdRosterEntry> = {}) => entry({ id: 'kyurem', ...overrides });
const zekrom = (overrides: Partial<PmdRosterEntry> = {}) =>
    entry({ id: 'zekrom', species: 'Zekrom', dexNo: 644, moves: ['Fusion Bolt', 'Slash'], partySlot: -1, ...overrides });

interface Internals {
    DB_NAME: string;
    storage: RxStorage<unknown, unknown>;
    database: { close(): Promise<unknown> } | null;
    initDatabase(): Promise<boolean>;
}

const confirm = vi.fn<(question: { title: string; body: string; defaultTo: string }) => Promise<boolean>>();
const markDirty = vi.fn();
const reannounceIdentity = vi.fn(async () => undefined);
const auth = { accountVersion: 1, isSignedIn: () => false, accountId: () => null };
let waiting: string[] = [];
let runs: Partial<PmdRunState>[] = [];
let open: (() => Promise<unknown>) | null = null;

const words = (key: string, params?: Record<string, unknown>) => enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name]));

/** One page over the named save. */
async function boot(name: string) {
    await open?.();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DialogService, useValue: { confirm } },
            { provide: PmdAuthService, useValue: auth },
            { provide: PartySessionService, useValue: { reannounceIdentity } },
            { provide: RegistryService, useValue: { waitingToRegister: async () => new Set(waiting) } },
            { provide: SyncService, useValue: { markDirty } },
            { provide: TranslationService, useValue: { instant: words } },
        ],
    });
    const db = TestBed.inject(DatabaseService);
    await vi.waitFor(() => expect(db.openFailure()).not.toBeNull());
    const internals = db as unknown as Internals;
    internals.DB_NAME = name;
    internals.storage = saveTestStorage();
    expect(await internals.initDatabase()).toBe(true);
    await db.ready;
    open = async () => { open = null; await internals.database!.close(); };
    vi.spyOn(db, 'listRunStates').mockImplementation(async () => runs as PmdRunState[]);
    const save = TestBed.inject(SaveService);
    const text = async (id: string) => JSON.stringify(await save.getRosterEntry(id));
    return { db, save, fusion: TestBed.inject(FusionService), text, pmdRoster: (await db.collections()).pmdRoster };
}

async function page(roster: PmdRosterEntry[], { from = 'bag' as 'bag' | 'storage' | null } = {}) {
    const name = uniqueDbName('fusion-use');
    const first = await boot(name);
    for (const member of roster) await first.pmdRoster.insert(member);
    if (from === 'bag') await first.save.addToBag(SPLICERS, 1);
    if (from === 'storage') await first.save.bankToStorage(SPLICERS, 1);
    return { name, ...first };
}

const refusal = (outcome: FusionOutcome) => {
    expect(outcome.kind).toBe('fusion-refused');
    const { key, params } = (outcome as { why: LogLine }).why;
    return words(key, params);
};

beforeEach(() => {
    for (const method of ['error', 'warn', 'info', 'log'] as const) vi.spyOn(console, method).mockImplementation(() => undefined);
    for (const mock of [confirm, markDirty, reannounceIdentity]) mock.mockClear();
    confirm.mockReset().mockResolvedValue(true);
    [waiting, runs] = [[], []];
    auth.accountVersion = 1;
});

afterEach(async () => {
    await open?.();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe('fuse, save, reload, separate (doc 113 §8)', () => {
    it.each<[string, Partial<PmdRosterEntry>]>([
        ['as it joined', {}],
        ['registered', { id: UUID, registered: true, registeredAt: '2026-12-02T00:00:00.000Z', acquisitionKey: UUID }],
        ['holding an item', { heldItem: 'power_band' }],
        ['holding an item that is stuck', { heldItem: 'power_band', heldItemSticky: true }],
        ['shiny, with a nickname', { shiny: true, nickname: 'Volt' }],
        ['registered, holding, shiny, named, and with everything a Pokémon can have', {
            id: UUID, registered: true, registeredAt: '2026-12-02T00:00:00.000Z', acquisitionKey: UUID, heldItem: 'power_band', shiny: true,
            nickname: 'Volt', pp: [3, 20], moveLinks: [true], iq: 400, gender: 'M', favorite: true, statBoosts: { atk: 5, maxHp: 10 },
            iqSkillsOff: ['Gap Prober'], look: 2, origin: 'boss',
        }],
    ])('gives the partner back byte for byte: %s', async (_how, extra) => {
        const partner = zekrom(extra);
        const first = await page([kyurem(), partner]);
        const before = await first.text(partner.id);
        const alone = await first.text('kyurem');
        expect(await first.fusion.fuse(SPLICERS, 'bag', 'kyurem', partner.id)).toEqual(
            { kind: 'fused', name: 'Kyurem', partner: extra.nickname ?? 'Zekrom', form: 'Black Kyurem' });

        const second = await boot(first.name);
        expect(entryFormeSpecies((await second.save.getRosterEntry('kyurem'))!)).toBe('Kyurem-Black');
        expect(await second.save.endFalseFusions()).toBe(0);
        expect(await second.text(partner.id)).toBe(before);
        // The item is where it was: never used up.
        expect(await second.save.getBag()).toMatchObject([{ itemId: SPLICERS, qty: 1 }]);
        expect(await second.fusion.separate('kyurem')).toMatchObject({ kind: 'separated', name: 'Kyurem' });

        const third = await boot(first.name);
        expect(await third.text(partner.id)).toBe(before);
        expect(await third.text('kyurem')).toBe(alone);
        expect(await third.save.getBag()).toMatchObject([{ itemId: SPLICERS, qty: 1 }]);
    });

    it('fuses from storage too, and back and forth as often as the player likes', async () => {
        const { fusion, save, text } = await page([kyurem(), zekrom(), entry({ id: 'reshiram', species: 'Reshiram', dexNo: 643, partySlot: -1 })], { from: 'storage' });
        const before = [await text('zekrom'), await text('reshiram')];
        for (const partner of ['zekrom', 'reshiram', 'zekrom']) {
            expect(await fusion.fuse(SPLICERS, 'storage', 'kyurem', partner)).toMatchObject({ kind: 'fused' });
            // Either one of the two names the pair.
            expect(await fusion.separate(partner)).toMatchObject({ kind: 'separated' });
        }
        expect([await text('zekrom'), await text('reshiram')]).toEqual(before);
        expect(await save.getStorage()).toMatchObject([{ itemId: SPLICERS, qty: 1 }]);
    });

    it('asks one question that names both, and a no changes nothing', async () => {
        const { fusion, text } = await page([kyurem({ nickname: 'Frost' }), zekrom()]);
        const before = await text('kyurem');
        confirm.mockResolvedValue(false);
        expect(await fusion.fuse(SPLICERS, 'bag', 'kyurem', 'zekrom')).toEqual({ kind: 'declined' });
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(confirm.mock.calls[0][0]).toMatchObject({
            title: 'Fuse Frost with Zekrom?',
            body: 'They become Black Kyurem. Zekrom keeps everything it has and stays in the box, but can\'t join the party or leave your team until you separate them. You can do that in town whenever you like.',
            defaultTo: 'cancel',
        });
        expect(await text('kyurem')).toBe(before);
        expect(markDirty).not.toHaveBeenCalled();
    });

    it('saves and shows the change to the party', async () => {
        const { fusion } = await page([kyurem(), zekrom()]);
        await fusion.fuse(SPLICERS, 'bag', 'kyurem', 'zekrom');
        await fusion.separate('kyurem');
        expect([markDirty.mock.calls.length, reannounceIdentity.mock.calls.length]).toEqual([2, 2]);
    });
});

describe('Separate always works', () => {
    it('with the item lost and the switch off', async () => {
        expect(BALANCE.fusions.dropsEnabled).toBe(false);
        const { fusion, save, text } = await page([kyurem({ fusedWith: { id: 'zekrom', species: 'Zekrom' } }), zekrom()], { from: null });
        expect(await save.getBag()).toEqual([]);
        expect(await fusion.separate('kyurem')).toEqual({ kind: 'separated', name: 'Kyurem', partner: 'Zekrom' });
        expect(JSON.parse(await text('kyurem'))).toEqual(kyurem());
    });

    it('while either one waits for the Guild, in the party or the box, and for a pair this build does not know', async () => {
        waiting = ['kyurem', 'zekrom', 'calyrex'];
        const { fusion } = await page([
            kyurem({ partySlot: -1, fusedWith: { id: 'zekrom', species: 'Zekrom' } }), zekrom(),
            entry({ id: 'calyrex', species: 'Calyrex', partySlot: 1, fusedWith: { id: 'g', species: 'Glastrier' } }),
            entry({ id: 'g', species: 'Glastrier', partySlot: -1 }),
        ], { from: null });
        expect(await fusion.separate('zekrom')).toMatchObject({ kind: 'separated' });
        expect(await fusion.separate('calyrex')).toMatchObject({ kind: 'separated', partner: 'Glastrier' });
    });

    it('with the partner gone, whose note names it', async () => {
        const { fusion, text } = await page([kyurem({ fusedWith: { id: 'zekrom', species: 'Zekrom' } })], { from: null });
        expect(await fusion.separate('kyurem')).toMatchObject({ kind: 'separated', partner: 'Zekrom' });
        expect(JSON.parse(await text('kyurem'))).toEqual(kyurem());
    });

    it('but never in a dungeon: one out on a saved run comes back first', async () => {
        const { fusion, text } = await page([kyurem({ fusedWith: { id: 'zekrom', species: 'Zekrom' } }), zekrom()]);
        const before = await text('kyurem');
        runs = [{ party: [{ rosterId: 'kyurem' }] } as never];
        expect(refusal(await fusion.separate('kyurem'))).toBe('it\'s out on a saved run, so finish that run first');
        expect(confirm).not.toHaveBeenCalled();
        expect(await text('kyurem')).toBe(before);
        // The partner was in the party of an older run: it is the base that is out or not.
        runs = [{ party: [{ rosterId: 'zekrom' }] } as never];
        expect(await fusion.separate('kyurem')).toMatchObject({ kind: 'separated' });
    });

    it('asks first, and says why when one of the two wants to leave', async () => {
        const { fusion, save } = await page([kyurem({ fusedWith: { id: 'zekrom', species: 'Zekrom' } }), zekrom()]);
        confirm.mockResolvedValue(false);
        expect(await fusion.separate('zekrom', { leaving: true })).toEqual({ kind: 'declined' });
        expect(confirm.mock.calls[0][0]).toMatchObject({
            title: 'Separate Kyurem and Zekrom?',
            body: 'While they are fused, neither can leave your team. They become two Pokémon again, each with everything it has.',
        });
        expect((await save.getRosterEntry('kyurem'))?.fusedWith).toBeDefined();
        expect(await fusion.separate('nobody')).toEqual({ kind: 'refused', reason: 'no-member' });
    });
});

describe('a fuse that cannot be writes nothing', () => {
    it.each<[string, PmdRosterEntry[], () => void, string]>([
        ['the partner is in the party', [kyurem(), zekrom({ partySlot: 1 })], () => undefined, 'it\'s in your party, so send it to rest at Chansey\'s desk first'],
        ['Kyurem is out on a saved run', [kyurem(), zekrom()], () => { runs = [{ party: [{ rosterId: 'kyurem' }] } as never]; }, 'it\'s out on a saved run, so finish that run first'],
        ['the partner waits for the Guild', [kyurem(), zekrom()], () => { waiting = ['zekrom']; }, 'its registration with the Guild is still waiting'],
        ['another Kyurem has it', [kyurem(), entry({ id: 'a', partySlot: -1, fusedWith: { id: 'zekrom', species: 'Zekrom' } }), zekrom()], () => undefined, 'it is already fused with Kyurem'],
    ])('%s, asking nothing', async (_why, roster, arrange, line) => {
        const { fusion, text } = await page(roster);
        const before = [await text('kyurem'), await text('zekrom')];
        arrange();
        expect(refusal(await fusion.fuse(SPLICERS, 'bag', 'kyurem', 'zekrom'))).toBe(line);
        expect(confirm).not.toHaveBeenCalled();
        expect([await text('kyurem'), await text('zekrom')]).toEqual(before);
    });

    it('a fused one is separated before it fuses again', async () => {
        const { fusion, save } = await page([
            kyurem({ fusedWith: { id: 'zekrom', species: 'Zekrom' } }), zekrom(), entry({ id: 'reshiram', species: 'Reshiram', partySlot: -1 })]);
        expect((await fusion.fuse(SPLICERS, 'bag', 'kyurem', 'reshiram')).kind).toBe('fusion-refused');
        expect((await save.getRosterEntry('kyurem'))?.fusedWith?.id).toBe('zekrom');
    });

    it('the item is not where it was opened from', async () => {
        const { fusion } = await page([kyurem(), zekrom()], { from: null });
        expect(await fusion.fuse(SPLICERS, 'bag', 'kyurem', 'zekrom')).toEqual({ kind: 'refused', reason: 'missing' });
        expect(await fusion.fuse('n_solarizer', 'bag', 'kyurem', 'zekrom')).toEqual({ kind: 'refused', reason: 'no-member' });
    });

    it.each<[string, (page: Awaited<ReturnType<typeof boot>>) => unknown]>([
        ['the partner joined the party', ({ save }) => save.moveToParty('zekrom')],
        ['the partner was set free', ({ save }) => save.releaseFromRoster(['zekrom'])],
        ['the item went', ({ save }) => save.removeFromBag(SPLICERS, 1)],
        ['another account signed in', () => { auth.accountVersion = 2; }],
    ])('%s while the question stood', async (_what, meanwhile) => {
        const here = await page([kyurem(), zekrom({ origin: 'quiz' })]);
        confirm.mockImplementation(async () => { await meanwhile(here); return true; });
        expect(['refused', 'fusion-refused']).toContain((await here.fusion.fuse(SPLICERS, 'bag', 'kyurem', 'zekrom')).kind);
        expect('fusedWith' in JSON.parse(await here.text('kyurem'))).toBe(false);
    });

    it('the Guild’s id reaching the partner while the question stood is its name in the note', async () => {
        const here = await page([kyurem(), zekrom()]);
        confirm.mockImplementation(async () => { await here.save.adoptRegisteredId('zekrom', UUID, '2027-01-01T00:00:00.000Z'); return true; });
        // Looked for under the id it had: the player is asked to pick it again.
        expect(await here.fusion.fuse(SPLICERS, 'bag', 'kyurem', 'zekrom')).toEqual({ kind: 'refused', reason: 'no-member' });
        confirm.mockResolvedValue(true);
        expect(await here.fusion.fuse(SPLICERS, 'bag', 'kyurem', UUID)).toMatchObject({ kind: 'fused' });
        expect((await here.save.getRosterEntry('kyurem'))?.fusedWith?.id).toBe(UUID);
    });
});
