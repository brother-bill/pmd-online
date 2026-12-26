import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { ACQUISITION_CATALOG_VERSION, REGISTRATION_CONFIG } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import type { RecruitJoin } from '../../../shared/lib/registry/waiting-receipts';
import { fakeReceiptRegister } from '../../../../testing/fake-receipt-register';
import { answerPmdApiAsSent } from '../../../../testing/pmd-api-testing';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { provideGameClock } from '../clock/game-clock';
import { DatabaseService } from '../database/database.service';
import { StoryDevStateService } from '../dev-state/story-dev-state.service';
import { SaveService } from '../save/save.service';
import { FakeCollection, FakeDatabaseService } from '../sync/restore-db.testing';
import { SyncService } from '../sync/sync.service';
import { AcquisitionCatalogMismatchService } from './acquisition-catalog-mismatch';
import { DEVICE_KEY_BACKEND, MemoryDeviceKeyBackend } from './device-key.store';
import { KeptRecruitsStore } from './kept-recruits.store';
import { RecruitReceiptsService, type ReceiptWanted } from './recruit-receipts.service';
import { REGISTRY_ATTESTATION_PUBLIC_KEY, RegistryService } from './registry.service';

/**
 * Receipts waiting and asked for (doc 28 §3.1.16): the real services over an
 * in-memory save, and a register that answers as the contract says.
 * `recruit-yes-reload.spec.ts` drives the same from the dungeon, across
 * reloads.
 */

const JOIN: RecruitJoin = { species: 'Whismur', level: 4, moves: ['Pound'], origin: 'wild' };
const WILD_ASK: ReceiptWanted['ask'] = { kind: 'wild', floor: 2, species: 'Whismur', gender: null };
const MINUTE = 60_000;
/** A key the register gave earlier. */
const KNOWN = crypto.randomUUID();

function setup(account: number | null = 42) {
    const register = fakeReceiptRegister();
    const db = new FakeDatabaseService();
    db.extras['pmdTownRecords'] = new FakeCollection('id');
    const user = signal<{ id: number } | null>(account === null ? null : { id: account });
    const sessionStarted$ = new Subject<void>();
    const auth = {
        user, sessionStarted$, accountVersion: 0,
        accountId: () => user()?.id ?? null,
        isSignedIn: () => user() !== null,
        renewSession: async () => false,
    };
    const dev = { active: signal(false) };
    const noticed = vi.fn(async () => undefined);
    TestBed.configureTestingModule({ providers: [
        provideGameClock(),
        { provide: REGISTRY_ATTESTATION_PUBLIC_KEY, useValue: '' },
        { provide: DEVICE_KEY_BACKEND, useValue: new MemoryDeviceKeyBackend() },
        { provide: DatabaseService, useValue: db },
        { provide: PmdAuthService, useValue: auth },
        { provide: StoryDevStateService, useValue: dev },
        { provide: AcquisitionCatalogMismatchService, useValue: { noticed } },
        { provide: SyncService, useValue: { pushSnapshot: async () => true } },
        answerPmdApiAsSent(request => register.reply(request)),
    ] });
    const receipts = TestBed.inject(RecruitReceiptsService);
    const kept = TestBed.inject(KeptRecruitsStore);
    const save = TestBed.inject(SaveService);
    /** A yes on `entry` (a dungeon entry's Idempotency-Key), settled as far as it goes. */
    const yes = async (id: string, entry = 'entry-1', over: Partial<ReceiptWanted['run']> = {}, ask: ReceiptWanted['ask'] = WILD_ASK) => {
        const joined = await receipts.join({ id, join: JOIN }, {
            run: { dungeonId: 'tiny-woods', requestKey: entry, ...over },
            ask,
        });
        await receipts.send();
        return joined;
    };
    return {
        register, receipts, kept, save, db, user, auth, dev, noticed, sessionStarted$, yes,
        registry: TestBed.inject(RegistryService),
        waiting: async () => (await kept.rows()).map(row => (row.kind === 'run' ? `run:${row.run}` : row.kind === 'pick' ? `pick:${row.receipt.entryId}` : row.id)),
    };
}

useRecruitReceipts(true);
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('a yes gets its receipt', () => {
    it('opens the run under the entry\'s own key, asks once for the Pokémon as it joined, and nothing waits on', async () => {
        const s = setup();
        const entry = await s.yes('whismur-1', 'entry-1', { numberKey: KNOWN, loadout: [] });
        expect(entry).toMatchObject({ id: 'whismur-1', species: 'Whismur', level: 4, moves: ['Pound'], origin: 'wild' });
        const [run] = s.register.asked('runs');
        expect(run).toEqual({ path: 'runs', key: 'entry-1', body: {
            protocolVersion: 1, catalogVersion: ACQUISITION_CATALOG_VERSION, dungeonId: 'tiny-woods',
            numberKey: KNOWN,
        } });
        const [[item], ...more] = s.register.items();
        expect(more).toEqual([]);
        expect(item).toMatchObject({ kind: 'wild', entryId: 'whismur-1', floor: 2, species: 'Whismur' });
        // The gender the player has is the one asked about
        expect(item.gender).toBe((entry as { gender?: string }).gender);
        expect(['M', 'F']).toContain(item.gender);
        expect(await s.waiting()).toEqual([]);
        expect(s.registry.failure()).toBeNull();
        expect(s.registry.syncStatus().pending).toBe(0);
    });

    it('does not open a run again that this page opened, or that its entry did', async () => {
        const s = setup();
        await s.yes('a');
        await s.yes('b');
        expect(s.register.asked('runs')).toHaveLength(1);
        s.receipts.runOpened('entry-2', KNOWN);
        await s.yes('c', 'entry-2');
        expect(s.register.asked('runs')).toHaveLength(1);
        expect(s.register.items().at(-1)![0].runKey).toBe(KNOWN);
    });

    it('takes a request\'s worth at a time', async () => {
        const s = setup();
        s.register.state.online = false;
        const count = REGISTRATION_CONFIG.receiptsPerRequest + 3;
        for (let i = 0; i < count; i++) await s.yes(`r${i}`);
        s.register.state.online = true;
        await s.receipts.send();
        expect(s.register.items().map(items => items.length)).toEqual([REGISTRATION_CONFIG.receiptsPerRequest, 3]);
        expect(s.register.receipts.size).toBe(count);
        expect(await s.waiting()).toEqual([]);
    });

    it('an answer lost on its way back is asked for again, and is the same receipt', async () => {
        const s = setup();
        s.register.state.loseNextAnswer = true;
        await s.yes('a');
        await s.receipts.send();
        expect(s.register.items()).toHaveLength(2);
        expect(s.register.receipts.size).toBe(1);
        expect(await s.waiting()).toEqual([]);
    });
});

describe('with no connection', () => {
    it('the yes waits in the save with its run, and goes out by itself when the browser is back online', async () => {
        const s = setup();
        s.register.state.online = false;
        expect(await s.yes('a')).toMatchObject({ id: 'a' });
        expect(await s.waiting()).toEqual(['run:entry-1', 'a']);
        s.register.state.online = true;
        window.dispatchEvent(new Event('online'));
        await vi.waitFor(async () => expect(await s.waiting()).toEqual([]));
        expect(s.register.receipts.size).toBe(1);
    });

    it('the run is asked for as often as it takes, always as it was first asked', async () => {
        const s = setup();
        s.register.state.online = false;
        await s.yes('a');
        for (let i = 0; i < 6; i++) await s.receipts.send();
        s.register.state.online = true;
        await s.receipts.send();
        expect(s.register.asked('runs').map(call => call.key)).toEqual(['entry-1']);
        expect(s.register.receipts.size).toBe(1);
    });
});

describe('what the register answers', () => {
    it.each(['acquisition.not-eligible', 'acquisition.run-unknown'])('%s is final: it stops waiting, and the Pokémon stays', async code => {
        const s = setup();
        s.register.state.refuse = () => code;
        await s.yes('a');
        expect(await s.waiting()).toEqual([]);
        expect(await s.save.getRoster()).toHaveLength(1);
        expect(s.registry.failure()).toBeNull();
    });

    it.each([['acquisition.try-later'], ['acquisition.a-code-from-next-year']])('%s keeps it, asked for again after a while and not before', async code => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T10:00:00Z') });
        const s = setup();
        s.register.state.refuse = item => (item.entryId === 'a' ? code : null);
        await s.yes('a');
        await s.yes('b');
        // Another one's answer is not held up by it
        expect([...s.register.receipts.keys()]).toEqual(['b']);
        expect(await s.waiting()).toEqual(['a']);
        await s.receipts.send();
        expect(s.register.items().flat().filter(item => item.entryId === 'a')).toHaveLength(1);
        s.register.state.refuse = () => null;
        vi.setSystemTime(Date.now() + BALANCE.receiptRetryMs + 1);
        await s.receipts.send();
        expect(await s.waiting()).toEqual([]);
    });

    it.each([500, 404, 403, 400])('a %i keeps it', async status => {
        const s = setup();
        s.register.state.receiptStatus = status;
        await s.yes('a');
        expect(await s.waiting()).toEqual(['a']);
        expect(s.registry.failure()).toBeNull();
    });

    it('a 429 stops asking, for everything', async () => {
        const s = setup();
        s.register.state.receiptStatus = 429;
        await s.yes('a');
        await s.receipts.send();
        expect(s.register.asked('receipts')).toHaveLength(1);
        expect(await s.waiting()).toEqual(['a']);
    });

    it.each([
        ['a list it has not got yet', { message: 'acquisition.catalog-mismatch', pending: true }, ['run:entry-1', 'a']],
        ['no more runs today', { message: 'acquisition.run-day-cap' }, ['run:entry-1', 'a']],
        ['a list it no longer takes', { message: 'acquisition.catalog-mismatch' }, []],
        ['a dungeon it does not know', { message: 'acquisition.dungeon-unknown' }, []],
    ])('a run refused for %s', async (_why, refusal, left) => {
        const s = setup();
        s.register.state.runRefusal = refusal;
        await s.yes('a');
        expect(await s.waiting()).toEqual(left);
        expect(await s.save.getRoster()).toHaveLength(1);
        // About a run of some earlier build perhaps, so no word on this one
        expect(s.noticed).not.toHaveBeenCalled();
    });
});

describe('a kind a server may not know yet', () => {
    const mini = (s: ReturnType<typeof setup>, id: string, entry?: string) =>
        s.yes(id, entry, { dungeonId: 'the-pit', entryKind: 'pit', numberKey: KNOWN }, { kind: 'pit-mini', floor: 10, species: 'Whismur', shiny: false, gender: null });

    it('goes in a request of its own, after the others', async () => {
        const s = setup();
        s.register.state.online = false;
        await s.yes('a');
        await mini(s, 'mini-1', 'entry-pit');
        await s.yes('b');
        await mini(s, 'mini-2', 'entry-pit');
        s.register.state.online = true;
        await s.receipts.send();
        expect(s.register.items().map(items => items.map(item => item.entryId))).toEqual([['a', 'b'], ['mini-1', 'mini-2']]);
        expect(await s.waiting()).toEqual([]);
    });

    it('refused by an older server it costs no other its receipt, and is not asked for again on this page', async () => {
        const s = setup();
        s.register.state.unknownKinds = ['pit-mini'];
        await mini(s, 'mini-1', 'entry-pit');
        await s.yes('a');
        await mini(s, 'mini-2', 'entry-pit-2');
        window.dispatchEvent(new Event('online'));
        await s.receipts.send();
        await s.yes('b');
        expect([...s.register.receipts.keys()]).toEqual(['a', 'b']);
        expect(s.register.items().flat().filter(({ kind }) => kind === 'pit-mini')).toHaveLength(1);
        // Kept, with the run the second one waits for, for a page that finds a newer server
        expect(await s.waiting()).toEqual(['mini-1', 'run:entry-pit-2', 'mini-2']);
        expect(s.register.asked('runs').map(({ key }) => key)).not.toContain('entry-pit-2');
        expect(s.registry.failure()).toBeNull();
    });
});

describe('whose receipts they are', () => {
    it('with no account none waits, also not after signing in', async () => {
        const s = setup(null);
        expect(await s.yes('a')).toMatchObject({ id: 'a' });
        expect(await s.waiting()).toEqual([]);
        s.user.set({ id: 42 });
        s.sessionStarted$.next();
        await s.receipts.send();
        expect(s.register.calls).toEqual([]);
        // …and one that joins afterwards has its own
        await s.yes('b');
        expect([...s.register.receipts.keys()]).toEqual(['b']);
    });

    it('another account signed in asks for none of them, and they wait for their own', async () => {
        const s = setup();
        s.register.state.online = false;
        await s.yes('a');
        s.register.state.online = true;
        s.user.set({ id: 7 });
        s.auth.accountVersion++;
        await s.receipts.send();
        expect(s.register.calls).toEqual([]);
        s.user.set({ id: 42 });
        s.auth.accountVersion++;
        s.sessionStarted$.next();
        await vi.waitFor(async () => expect(await s.waiting()).toEqual([]));
        expect(s.register.receipts.size).toBe(1);
    });

    it('the story browser\'s own save asks for nothing', async () => {
        const s = setup();
        s.dev.active.set(true);
        await s.yes('a');
        expect(s.register.calls).toEqual([]);
    });
});

describe('a Pokémon kept and not yet written', () => {
    it('is written by the next town visit, once, with no connection and no account', async () => {
        const s = setup(null);
        await s.kept.keep({ id: 'a', join: JOIN });
        expect(await s.save.getRoster()).toEqual([]);
        await s.registry.syncPending();
        await s.registry.syncPending();
        expect(await s.save.getRoster()).toMatchObject([{ id: 'a', species: 'Whismur', level: 4 }]);
        expect(await s.waiting()).toEqual([]);
    });

    it('is written even with the switch turned off again', async () => {
        const s = setup(null);
        await s.kept.keep({ id: 'a', join: JOIN });
        (BALANCE as { recruitReceipts: boolean }).recruitReceipts = false;
        await s.registry.settleReplacedRecruits();
        expect(await s.save.getRoster()).toHaveLength(1);
    });

    it('one that joined and was set free before the list said so does not come back', async () => {
        const s = setup();
        vi.spyOn(s.kept, 'change').mockRejectedValueOnce(new Error('the page closed'));
        s.register.state.online = false;
        await s.receipts.join({ id: 'a', join: JOIN });
        expect(await s.save.getRoster()).toHaveLength(1);
        await s.save.removeFromRoster(['a']);
        await s.kept.settle();
        expect(await s.save.getRoster()).toEqual([]);
        expect(await s.waiting()).toEqual([]);
    });

    it('one that cannot be written holds up no other, and stays for the next time', async () => {
        const s = setup(null);
        await s.kept.keep({ id: 'a', join: JOIN });
        await s.kept.keep({ id: 'b', join: JOIN });
        vi.spyOn(s.save, 'addToRoster').mockRejectedValueOnce(new Error('the disk is full'));
        await s.kept.settle();
        expect((await s.save.getRoster()).map(entry => entry.id)).toEqual(['b']);
        await s.kept.settle();
        expect((await s.save.getRoster()).map(entry => entry.id).sort()).toEqual(['a', 'b']);
    });

    it('keeps the day it was said yes to, not a clock of its own', async () => {
        const s = setup();
        s.register.state.online = false;
        await s.yes('a');
        const [row] = (await s.kept.rows()).filter(each => each.kind === 'recruit');
        expect(Math.abs(Date.parse(row.at) - Date.now())).toBeLessThan(MINUTE);
    });
});

describe('switched off', () => {
    useRecruitReceipts(false);

    it('ships off, and asks for nothing', async () => {
        const s = setup();
        expect(BALANCE.recruitReceipts).toBe(false);
        await s.receipts.send();
        s.receipts.nudge();
        expect(s.register.calls).toEqual([]);
    });
});
