import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DatabaseService, type PmdRosterEntry } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { OpenReceiptsService } from '../../../../core/services/registry/open-receipts.service';
import { RegistryService } from '../../../../core/services/registry/registry.service';
import { RosterIdentityService } from '../../../../core/services/save/roster-identity.service';
import { SAVE_OWNER_KEY } from '../../../../core/services/sync/save-owner';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { MIRROR_RIBBON_ID } from '../../../../shared/config/item-registry';
import type { GenderChange } from '../../../../shared/lib/registry/gender-change';
import { enText } from '../../../../../testing/en-pack';
import { GenderItemService, type AskGender } from './gender-item.service';

/**
 * The Mirror Ribbon over the REAL SaveService on an in-memory save (doc 111
 * §4). For every refusal: the gender stays, the ribbon stays, and the register
 * is not asked for what the game can tell by itself.
 */
type Row = Record<string, unknown>;

const member = (extra: Partial<PmdRosterEntry> = {}): Row => ({
    id: 'bee', species: 'Combee', dexNo: 415, level: 21, xp: 9, moves: ['Gust'], nickname: 'Honey', partySlot: 0,
    gender: 'M', isBossRecruit: false, origin: 'quiz', recruitedAt: '2026-12-29T00:00:00.000Z', ...extra,
});
const sealed = { registered: true, registeredAt: '2026-12-29T00:00:00.000Z' } as const;

function setup(opts: {
    roster?: Row[]; bag?: Row[]; storage?: Row[]; runs?: unknown[]; waiting?: string[];
    account?: number | null; answer?: GenderChange; receipts?: string[] | 'unheard'; confirms?: boolean[];
} = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        roster: opts.roster ?? [member()],
        bag: opts.bag ?? [{ itemId: MIRROR_RIBBON_ID, qty: 2, stickyQty: 0 }],
        storage: opts.storage ?? [],
        townRecords: [{ id: 'main' }],
    });
    Object.assign(fake.service, { listRunStates: async () => opts.runs ?? [] });
    const account = signal(opts.account === undefined ? 7 : opts.account);
    const auth = { accountVersion: 1, accountId: account, isSignedIn: () => account() !== null };
    /** What the save held at the moment the register was asked. */
    const seen: unknown[] = [];
    const row = () => fake.collections.pmdRoster.rows[0] as unknown as PmdRosterEntry;
    const changeGender = vi.fn(async (_id: string, _gender: 'M' | 'F'): Promise<GenderChange> => {
        seen.push([row()?.gender, ribbons()]);
        return opts.answer ?? { kind: 'changed' };
    });
    const refreshIfStale = vi.fn(async () => opts.receipts !== 'unheard');
    const receipts = Array.isArray(opts.receipts) ? opts.receipts : [];
    const confirms = [...(opts.confirms ?? [true])];
    const confirm = vi.fn(async (_data: { title: string; body: string }) => confirms.shift() ?? false);
    const markDirty = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: PmdAuthService, useValue: auth },
            { provide: RegistryService, useValue: { changeGender, waitingToRegister: async () => new Set(opts.waiting ?? []) } },
            { provide: OpenReceiptsService, useValue: { refreshIfStale, rows: () => receipts.map(entryId => ({ receipt: { entryId } })) } },
            { provide: SyncService, useValue: { markDirty } },
            { provide: DialogService, useValue: { confirm } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            {
                provide: TranslationService,
                useValue: { instant: (key: string, params?: Row) => enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name])) },
            },
        ],
    });
    const gender = TestBed.inject(GenderItemService);
    function ribbons(from: 'pmdBag' | 'pmdStorage' = 'pmdBag', field = 'qty'): number {
        return (fake.collections[from].rows.find(r => r['itemId'] === MIRROR_RIBBON_ID)?.[field] as number | undefined) ?? 0;
    }
    return {
        gender, fake, auth, account, row, ribbons, seen, changeGender, refreshIfStale, confirm, markDirty,
        use: (ask?: AskGender, from: 'bag' | 'storage' | 'storageLocked' = 'bag') => gender.use(MIRROR_RIBBON_ID, from, 'bee', ask),
    };
}

beforeEach(() => localStorage.clear());
afterEach(() => TestBed.resetTestingModule());

describe('GenderItemService: a use', () => {
    it('changes the gender and nothing else, and spends one ribbon', async () => {
        const h = setup();
        const before = { ...h.row() };
        expect(await h.use()).toEqual({ kind: 'gender-changed', name: 'Honey', gender: 'F' });
        expect(h.row()).toEqual({ ...before, gender: 'F' });
        expect(h.ribbons()).toBe(1);
        expect(h.markDirty).toHaveBeenCalled();
        // Not registered: the register has nothing to change.
        expect(h.changeGender).not.toHaveBeenCalled();
    });

    it('changes back with another one', async () => {
        const h = setup({ confirms: [true, true] });
        await h.use();
        expect(await h.use()).toMatchObject({ gender: 'M' });
        expect(h.row().gender).toBe('M');
        expect(h.ribbons()).toBe(0);
    });

    it.each([['storage', 'qty'], ['storageLocked', 'lockedQty']] as const)('spends the copy it was opened from: %s', async (from, field) => {
        const h = setup({ storage: [{ itemId: MIRROR_RIBBON_ID, qty: 1, lockedQty: 1 }] });
        expect(await h.use(undefined, from)).toMatchObject({ kind: 'gender-changed' });
        expect([h.ribbons('pmdStorage', 'qty'), h.ribbons('pmdStorage', 'lockedQty')]).toEqual(field === 'qty' ? [0, 1] : [1, 0]);
        expect(h.ribbons()).toBe(2);
    });

    it('tells the walker and the party, whose picture of it may be another now', async () => {
        const h = setup();
        const told: unknown[] = [];
        TestBed.inject(RosterIdentityService).changes.subscribe(({ before, after }) => told.push([before.gender, after.gender]));
        await h.use();
        expect(told).toEqual([['M', 'F']]);
    });

    it('asks first, and a no leaves everything as it is', async () => {
        const h = setup({ roster: [member(sealed)], confirms: [false] });
        expect(await h.use()).toEqual({ kind: 'declined' });
        expect(h.confirm).toHaveBeenCalledTimes(1);
        expect(h.confirm.mock.calls[0][0]).toMatchObject({
            title: 'Make Honey female?',
            body: 'It is male now. Nothing else about it changes. The Mirror Ribbon is used up.',
            defaultTo: 'cancel',
        });
        expect([h.row().gender, h.ribbons()]).toEqual(['M', 2]);
        expect(h.changeGender).not.toHaveBeenCalled();
    });

    it('lets the player choose for one whose gender was never recorded', async () => {
        const h = setup({ roster: [member({ gender: undefined })], confirms: [false, true] });
        expect(await h.use()).toMatchObject({ kind: 'gender-changed', gender: 'M' });
        expect(h.confirm.mock.calls.map(([{ title }]) => title)).toEqual(['Make Honey female?', 'Make Honey male?']);
        expect(h.row().gender).toBe('M');
    });
});

describe('GenderItemService: a registered Pokémon', () => {
    it('is changed at the register first, by the gender it wants, then here in one write', async () => {
        const h = setup({ roster: [member(sealed)] });
        expect(await h.use()).toMatchObject({ kind: 'gender-changed', gender: 'F' });
        expect(h.changeGender.mock.calls).toEqual([['bee', 'F']]);
        expect(h.seen).toEqual([['M', 2]]);
        expect([h.row().gender, h.ribbons()]).toEqual(['F', 1]);
        expect(h.gender.asking()).toBe(false);
    });

    it.each<[GenderChange, string]>([
        [{ kind: 'unreachable' }, 'offline'],
        [{ kind: 'signed-out' }, 'signed-out'],
        [{ kind: 'refused', why: 'not-on-team' }, 'not-on-team'],
        [{ kind: 'refused', why: 'travelled' }, 'travelled'],
        [{ kind: 'refused', why: 'one-gender' }, 'not-accepted'],
        [{ kind: 'refused', why: 'unknown' }, 'not-accepted'],
    ])('with the answer %j is refused as %s, and nothing is spent', async (answer, why) => {
        const h = setup({ roster: [member(sealed)], answer });
        expect(await h.use()).toEqual({ kind: 'gender-refused', name: 'Honey', why });
        expect([h.row().gender, h.ribbons()]).toEqual(['M', 2]);
        expect(h.gender.asking()).toBe(false);
    });

    it('asks for the same gender again after a lost answer, so the second try is harmless', async () => {
        const h = setup({ roster: [member(sealed)], confirms: [true, true] });
        h.changeGender.mockResolvedValueOnce({ kind: 'unreachable' });
        await h.use();
        // The register may have changed it: the next save hears.
        expect(h.markDirty).toHaveBeenCalled();
        expect(await h.use()).toMatchObject({ kind: 'gender-changed' });
        expect(h.changeGender.mock.calls).toEqual([['bee', 'F'], ['bee', 'F']]);
        expect(h.ribbons()).toBe(1);
    });

    it('writes nothing into another save that came in while the register was asked', async () => {
        const h = setup({ roster: [member(sealed)] });
        h.changeGender.mockImplementationOnce(async () => {
            h.auth.accountVersion++;
            return { kind: 'changed' };
        });
        expect(await h.use()).toMatchObject({ why: 'changed' });
        expect([h.row().gender, h.ribbons()]).toEqual(['M', 2]);
    });
});

describe('GenderItemService: refused before anything is asked', () => {
    const run = { party: [{ rosterId: 'bee', hp: 1, maxHp: 1, pp: [] }] };

    it.each<[string, Parameters<typeof setup>[0]]>([
        ['no-gender', { roster: [member({ species: 'Magnemite', gender: undefined })] }],
        ['male-only', { roster: [member({ species: 'Gallade' })] }],
        ['female-only', { roster: [member({ species: 'Vespiquen', gender: 'F' })] }],
        ['away', { runs: [run] }],
        ['waiting', { waiting: ['bee'] }],
        ['travelled', { roster: [member({ origin: 'minecraft', ...sealed })] }],
        ['travelled', { roster: [member({ origin: 'brobot', ...sealed })] }],
        ['signed-out', { roster: [member(sealed)], account: null }],
        ['can-register', { roster: [member({ origin: 'wild' })], receipts: ['bee'] }],
        ['offline', { roster: [member({ origin: 'boss' })], receipts: 'unheard' }],
    ])('%s: %j', async (why, opts) => {
        const h = setup(opts);
        const gender = h.row().gender;
        expect(await h.use()).toEqual({ kind: 'gender-refused', name: 'Honey', why });
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.changeGender).not.toHaveBeenCalled();
        expect([h.row().gender, h.ribbons()]).toEqual([gender, 2]);
    });

    it.each([[{ bag: [] }], [{ bag: [{ itemId: MIRROR_RIBBON_ID, qty: 1, stickyQty: 1 }] }]])('no ribbon to spend: %j', async opts => {
        const h = setup({ ...opts, roster: [member(sealed)] });
        expect(await h.use()).toEqual({ kind: 'refused', reason: 'missing' });
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.changeGender).not.toHaveBeenCalled();
    });

    it('nobody by that id on the team', async () => {
        const h = setup({ roster: [] });
        expect(await h.use()).toEqual({ kind: 'refused', reason: 'no-member' });
        expect(h.ribbons()).toBe(2);
    });

    it('a wild recruit the player can no longer register changes, and so does a guest’s', async () => {
        const settled = setup({ roster: [member({ origin: 'wild' })], receipts: ['another'] });
        expect(await settled.use()).toMatchObject({ kind: 'gender-changed' });
        TestBed.resetTestingModule();
        const guest = setup({ roster: [member({ origin: 'wild' })], account: null });
        expect(await guest.use()).toMatchObject({ kind: 'gender-changed' });
        expect(guest.refreshIfStale).not.toHaveBeenCalled();
    });

    it('but an account’s save whose sign-in has ended is not a guest’s', async () => {
        localStorage.setItem(SAVE_OWNER_KEY, JSON.stringify({ userId: 7 }));
        const h = setup({ roster: [member({ origin: 'wild' })], account: null });
        expect(await h.use()).toMatchObject({ why: 'signed-out' });
        expect(h.ribbons()).toBe(2);
    });
});

describe('GenderItemService: what changed while the question stood', () => {
    it.each<[string, (h: ReturnType<typeof setup>) => unknown, unknown]>([
        ['it evolved', h => Object.assign(h.row(), { species: 'Vespiquen' }), { kind: 'gender-refused', name: 'Honey', why: 'changed' }],
        ['it was registered', h => Object.assign(h.row(), sealed), { kind: 'gender-refused', name: 'Honey', why: 'changed' }],
        ['another tab changed it', h => Object.assign(h.row(), { gender: 'F' }), { kind: 'gender-refused', name: 'Honey', why: 'changed' }],
        ['the account changed', h => h.auth.accountVersion++, { kind: 'gender-refused', name: 'Honey', why: 'changed' }],
        ['the ribbons went', h => h.fake.collections.pmdBag.rows.splice(0), { kind: 'refused', reason: 'missing' }],
    ])('%s: nothing is asked of the register and nothing spent', async (_what, change, outcome) => {
        const h = setup();
        const answer = await h.use(async () => {
            change(h);
            return 'F';
        });
        expect(answer).toEqual(outcome);
        expect(h.changeGender).not.toHaveBeenCalled();
        expect([0, 2]).toContain(h.ribbons());
    });
});
