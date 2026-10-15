import { TestBed } from '@angular/core/testing';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection } from '../database/database.testing';
import { BALANCE } from '../../../shared/config/balance.config';

function setup(tier = 1) {
    const collections = {
        pmdHome: new FakeCollection<Record<string, unknown>>('id', [{ id: 'main', tier,
            rooms: [{ id: 'main', w: 8, h: 6, placed: [
                { instanceId: 'chair-1', furnitureId: 'chair_wood', x: 7, y: 4, rot: 0, layer: 'object' },
            ] }],
        }]),
        pmdProfile: new FakeCollection<Record<string, unknown>>('id', [{ id: 'main',
            money: 50, bankMoney: BALANCE.homeLoanTier2,
        }]),
    };
    TestBed.configureTestingModule({ providers: [
        { provide: DatabaseService, useValue: { collections: async () => collections } },
    ] });
    return { save: TestBed.inject(SaveService), collections };
}

afterEach(() => TestBed.resetTestingModule());

describe('saved base growth', () => {
    it('persists the purchase and expanded layout together and reloads it unchanged', async () => {
        const { save, collections } = setup();
        expect(await save.buyHomeDeed(2, BALANCE.homeLoanTier2)).toBe('bought');
        const home = await save.getHome();
        expect(home.rooms![0]).toMatchObject({ w: 12, h: 8, placed: [{ x: 9, y: 4 }] });
        expect(collections.pmdProfile.rows[0]).toMatchObject({ money: 50, bankMoney: 0 });
        const write = vi.spyOn(collections.pmdHome, 'upsert');
        expect(await save.getHome()).toEqual(home);
        expect(write).not.toHaveBeenCalled();
    });

    it('backfills a legacy deed whose saved dimensions were never expanded exactly once', async () => {
        const { save, collections } = setup(3);
        const write = vi.spyOn(collections.pmdHome, 'upsert');
        const home = await save.getHome();
        expect(home.rooms!.map(room => [room['id'], room['w'], room['h']]))
            .toEqual([['main', 12, 8], ['ext', 8, 6], ['yard', 9, 9]]);
        expect(await save.getHome()).toEqual(home);
        expect(write).toHaveBeenCalledOnce();
        expect(collections.pmdProfile.rows[0]['bankMoney']).toBe(BALANCE.homeLoanTier2);
    });

    it('charges once for concurrent clicks and refuses an unaffordable next tier', async () => {
        const { save, collections } = setup();
        expect(await Promise.all([
            save.buyHomeDeed(2, BALANCE.homeLoanTier2), save.buyHomeDeed(2, BALANCE.homeLoanTier2),
        ])).toEqual(['bought', 'stale']);
        expect(await save.buyHomeDeed(3, BALANCE.homeLoanTier3)).toBe('short');
        expect(collections.pmdHome.rows[0]['tier']).toBe(2);
        expect(collections.pmdProfile.rows[0]['bankMoney']).toBe(0);
    });

    it('refunds a failed layout write without replacing another bank mutation', async () => {
        const { save, collections } = setup();
        const before = structuredClone(collections.pmdHome.rows);
        vi.spyOn(collections.pmdHome, 'upsert').mockImplementationOnce(async () => {
            await save.updateProfile({ bankMoney: 100 });
            throw new Error('disk full');
        });
        await expect(save.buyHomeDeed(2, BALANCE.homeLoanTier2)).rejects.toThrow('disk full');
        expect(collections.pmdHome.rows).toEqual(before);
        expect(collections.pmdProfile.rows[0]['bankMoney']).toBe(BALANCE.homeLoanTier2 + 100);
        expect(await save.buyHomeDeed(2, BALANCE.homeLoanTier2)).toBe('bought');
    });
});

describe('captured home handoff commit ownership', () => {
    it('refuses a retired owner after the actual home document read resolves', async () => {
        const { save, collections } = setup();
        const before = structuredClone(collections.pmdHome.rows);
        const find = collections.pmdHome.findOne.bind(collections.pmdHome);
        let finish!: () => void; let started!: () => void;
        const held = new Promise<void>(resolve => { finish = resolve; });
        const entered = new Promise<void>(resolve => { started = resolve; });
        vi.spyOn(collections.pmdHome, 'findOne').mockImplementation(id => {
            const query = find(id);
            return { ...query, exec: async () => { const row = await query.exec(); started(); await held; return row; } };
        });
        let alive = true;
        const handoff = save.updateHomeIfOwned({ tier: 0 }, () => alive);
        await entered; alive = false; finish();
        expect(await handoff).toBeNull();
        expect(collections.pmdHome.rows).toEqual(before);
    });
    it('rechecks ownership after the actual home queue and retains a purchased tier at commit', async () => {
        const { save, collections } = setup(4);
        const before = structuredClone(collections.pmdHome.rows);
        let finish!: () => void;
        const held = new Promise<void>(resolve => { finish = resolve; });
        const blocker = save['queueHomeWrite'](async () => held);
        let alive = true;
        const handoff = save.updateHomeIfOwned({ tier: 0 }, () => alive);
        alive = false; finish(); await blocker;
        expect(await handoff).toBeNull();
        const retained = await save.updateHomeIfOwned({ tier: 0 }, () => true, current => current.tier === undefined);
        expect(retained?.tier).toBe(4);
        expect(collections.pmdHome.rows).toEqual(before);
    });
});

describe('read-only captured home preparation', () => {
    it('does not backfill a home while preparing, and refuses a retired read', async () => {
        const { save, collections } = setup(3);
        const before = structuredClone(collections.pmdHome.rows);
        expect((await save.getHomeIfOwned(() => true))?.rooms?.[0]).toMatchObject({ w: 8, h: 6 });
        expect(collections.pmdHome.rows).toEqual(before);
        let finish!: () => void; let started!: () => void;
        const pending = new Promise<void>(resolve => { finish = resolve; });
        const entered = new Promise<void>(resolve => { started = resolve; });
        const find = collections.pmdHome.findOne.bind(collections.pmdHome);
        vi.spyOn(collections.pmdHome, 'findOne').mockImplementation(id => {
            const query = find(id);
            return { ...query, exec: async () => { const home = await query.exec(); started(); await pending; return home; } };
        });
        let alive = true;
        const read = save.getHomeIfOwned(() => alive);
        await entered; alive = false; finish();
        expect(await read).toBeNull();
        expect(collections.pmdHome.rows).toEqual(before);
    });
});
