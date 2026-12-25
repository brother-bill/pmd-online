import type { RecruitReceipt } from '@singularity/pmd-contracts';
import { registerListWorld } from '../../../../testing/register-list-services';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import type { OpenReceiptsService } from './open-receipts.service';

/**
 * The list of who can be registered, and registering them (doc 28 §3.1.17):
 * the real services over an in-memory save and a register that answers as the
 * contract says. A new `page()` is a reload.
 */
useRecruitReceipts(true);
afterEach(() => vi.restoreAllMocks());

const ids = (open: OpenReceiptsService) => open.choices().map(({ receipt }) => receipt.entryId);
const receiptOf = (open: OpenReceiptsService, id: string): RecruitReceipt => open.rows().find(row => row.receipt.entryId === id)!.receipt;

describe('the list', () => {
    it('is the server\'s open receipts, newest first, each beside its Pokémon, with today\'s places', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.joins('a', 'b', 'c');
        expect(await s.open.refresh()).toBe(true);
        expect(ids(s.open)).toEqual(['c', 'b', 'a']);
        expect(s.open.rows()[0].entry).toMatchObject({ id: 'c', species: 'Whismur', level: 4 });
        expect(s.open.places()).toEqual({ left: 8, ordinaryBossesLeft: 2 });
        expect(s.open.state()).toBe('read');
    });

    it('reads every page', async () => {
        const world = registerListWorld();
        world.register.state.pageSize = 2;
        const s = world.page();
        await s.joins('a', 'b', 'c', 'd', 'e');
        await s.open.refresh();
        expect(ids(s.open)).toEqual(['e', 'd', 'c', 'b', 'a']);
    });

    it('keeps one this save does not have on the list, and off the choices', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.joins('a', 'b');
        await s.save.releaseFromRoster(['a']);
        await s.open.refresh();
        expect(s.open.rows().map(row => [row.receipt.entryId, row.entry !== null])).toEqual([['b', true], ['a', false]]);
        expect(ids(s.open)).toEqual(['b']);
    });

    it('is empty for another account, and says so when the register cannot be heard', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.joins('a');
        await s.open.refresh();
        s.user.set({ id: 7 });
        expect(s.open.rows()).toEqual([]);
        expect(s.open.state()).toBe('unread');
        world.register.state.online = false;
        expect(await s.open.refresh()).toBe(false);
        expect(s.open.state()).toBe('unheard');
    });

    it('is read again only when a receipt came since, or the day turned', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.joins('a');
        const reads = () => world.register.calls.filter(call => call.path === 'receipts' && !call.body['items']).length;
        await s.open.refreshIfStale();
        await s.open.refreshIfStale();
        expect(reads()).toBe(1);
        await s.joins('b');
        await s.open.refreshIfStale();
        expect(reads()).toBe(2);
        vi.setSystemTime(Date.now() + 26 * 60 * 60 * 1000);
        try {
            await s.open.refreshIfStale();
            expect(reads()).toBe(3);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('registering', () => {
    it('seals the ones picked under the register\'s id, takes a place each, and leaves the rest', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.joins('a', 'b', 'c');
        await s.open.refresh();
        const outcomes = await s.open.register([receiptOf(s.open, 'a'), receiptOf(s.open, 'c')]);
        expect([...outcomes.values()]).toEqual(['registered', 'registered']);
        const roster = await s.save.getRoster();
        const sealed = roster.filter(entry => entry.registered === true).map(entry => entry.id);
        expect(sealed.sort()).toEqual([...world.register.rows.values()].map(row => row['id'] as string).sort());
        expect(roster.find(entry => entry.id === 'b')?.registered).toBeUndefined();
        expect(ids(s.open)).toEqual(['b']);
        expect(s.open.places()?.left).toBe(6);
        expect(await s.kept.rows()).toEqual([]);
    });

    it('registers one that has evolved since it joined', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.joins('a');
        await s.save.applyEvolution('a', 'Loudred', 294);
        await s.open.refresh();
        expect([...(await s.open.register([receiptOf(s.open, 'a')])).values()]).toEqual(['registered']);
        expect((await s.save.getRoster()).filter(entry => entry.registered)).toMatchObject([{ species: 'Loudred' }]);
    });

    it('keeps a pick whose answer was lost, and the next page finishes it with one place', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.joins('a');
        await s.open.refresh();
        world.register.state.loseNextAnswer = true;
        expect([...(await s.open.register([receiptOf(s.open, 'a')])).values()]).toEqual(['waiting']);
        expect(s.open.rows()[0]).toMatchObject({ picked: true });
        expect(ids(s.open)).toEqual([]);
        expect((await s.save.getRoster()).some(entry => entry.registered)).toBe(false);

        const next = world.page();
        await next.receipts.send();
        expect((await next.save.getRoster()).filter(entry => entry.registered)).toHaveLength(1);
        expect(world.register.state.places).toBe(7);
        expect(await next.kept.rows()).toEqual([]);
    });

    it('sends a pick made offline once the register is heard again, for the account that made it only', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.joins('a');
        await s.open.refresh();
        world.register.state.online = false;
        await s.open.register([receiptOf(s.open, 'a')]);
        world.register.state.online = true;
        world.account.id = 7;
        await world.page().receipts.send();
        expect(world.register.rows.size).toBe(0);
        world.account.id = 42;
        await world.page().receipts.send();
        expect(world.register.rows.size).toBe(1);
    });

    it.each([
        ['acquisition.day-cap', 'no-places', true],
        ['acquisition.roster-cap', 'roster-full', true],
        ['acquisition.receipt-expired', 'expired', false],
    ] as const)('a refusal %s ends the pick as %s', async (code, outcome, stays) => {
        const world = registerListWorld();
        world.register.state.refuseRegister = () => code;
        const s = world.page();
        await s.joins('a');
        await s.open.refresh();
        expect([...(await s.open.register([receiptOf(s.open, 'a')])).values()]).toEqual([outcome]);
        expect(ids(s.open)).toEqual(stays ? ['a'] : []);
        expect(await s.kept.rows()).toEqual([]);
    });

    it('keeps a pick put off, a code this build does not know included', async () => {
        const world = registerListWorld();
        world.register.state.refuseRegister = () => 'acquisition.something-new';
        const s = world.page();
        await s.joins('a');
        await s.open.refresh();
        expect([...(await s.open.register([receiptOf(s.open, 'a')])).values()]).toEqual(['waiting']);
        expect(await s.kept.rows()).toHaveLength(1);
    });

    it('an account on hold is told so, and keeps its list', async () => {
        const world = registerListWorld();
        world.register.state.registerRefusal = { status: 403, body: { statusCode: 403, code: 'frozen', message: 'x' } };
        const s = world.page();
        await s.joins('a');
        await s.open.refresh();
        expect([...(await s.open.register([receiptOf(s.open, 'a')])).values()]).toEqual(['account-frozen']);
        expect(ids(s.open)).toEqual(['a']);
    });

    it('asks for no place for one that has left the roster', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.joins('a');
        await s.open.refresh();
        const receipt = receiptOf(s.open, 'a');
        await s.save.releaseFromRoster(['a']);
        expect([...(await s.open.register([receipt])).values()]).toEqual(['missing']);
        expect(world.register.asked('register')).toEqual([]);
        expect(await s.kept.rows()).toEqual([]);
    });
});

describe('does it open by itself', () => {
    it('for one the player has not seen the list with, and not again once it was closed', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.joins('a');
        await s.open.refresh();
        expect(await s.open.hasNew()).toBe(true);
        s.open.noteOpened();
        await s.open.noteAnswered();
        expect(await s.open.hasNew()).toBe(false);
        await new Promise(resolve => setTimeout(resolve, 5));
        await s.joins('b');
        await s.open.refresh();
        expect(await s.open.hasNew()).toBe(true);
    });

    it('closed after everybody was registered is an answer too', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.joins('a');
        await s.open.refresh();
        const seen = receiptOf(s.open, 'a').issuedAt;
        s.open.noteOpened();
        await s.open.register([receiptOf(s.open, 'a')]);
        await s.open.noteAnswered();
        expect((await s.save.getProfile()).settings?.['registerListAnswered']).toBe(seen);
    });

    it('not on a day with no place left', async () => {
        const world = registerListWorld();
        world.register.state.places = 0;
        const s = world.page();
        await s.joins('a');
        await s.open.refresh();
        expect(await s.open.hasNew()).toBe(false);
    });
});

describe('bosses and Pit prizes', () => {
    it('registers a boss, a shiny one and a prize like any other, under the register\'s id', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.bosses({ id: 'plain' }, { id: 'bright', shiny: true });
        await s.prize('prize', 400);
        const arena = getDungeonById('mt-thunder')!.floors + 1;
        await s.open.refresh();
        expect(s.open.choices().map(({ receipt }) => [receipt.kind, receipt.floor, receipt.shiny])).toEqual([
            ['pit', 400, true], ['boss', arena, true], ['boss', arena, false],
        ]);
        const outcomes = await s.open.register(s.open.choices().map(({ receipt }) => receipt));
        expect([...outcomes.values()]).toEqual(['registered', 'registered', 'registered']);
        expect((await s.save.getRoster()).filter(entry => entry.registered && entry.isBossRecruit)).toHaveLength(3);
        expect(s.open.places()).toEqual({ left: 5, ordinaryBossesLeft: 1 });
    });

    it('with no place left for an ordinary boss says so, and still takes a shiny one', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.bosses({ id: 'plain' }, { id: 'bright', shiny: true });
        await s.open.refresh();
        world.register.state.bossPlaces = 0;
        const outcomes = await s.open.register([receiptOf(s.open, 'plain'), receiptOf(s.open, 'bright')]);
        expect([...outcomes.values()]).toEqual(['no-boss-places', 'registered']);
        expect(ids(s.open)).toEqual(['plain']);
        expect(s.open.places()).toEqual({ left: 7, ordinaryBossesLeft: 0 });
        // Nothing here can be picked today, so the list does not open by itself for it
        expect(await s.open.hasNew()).toBe(false);
        await s.joins('a');
        await s.open.refresh();
        expect(await s.open.hasNew()).toBe(true);
    });

    it('sends the save when the register wants to see it first, then the pick again', async () => {
        const world = registerListWorld();
        const s = world.page();
        await s.bosses({ id: 'plain' });
        await s.open.refresh();
        let saved = false;
        world.register.state.refuseRegister = () => (saved ? null : 'acquisition.save-first');
        world.cloud.pushSnapshot.mockImplementation(async () => (saved = true));
        expect([...(await s.open.register([receiptOf(s.open, 'plain')])).values()]).toEqual(['registered']);
        expect(world.cloud.pushSnapshot).toHaveBeenCalledOnce();
        expect(world.register.asked('register')).toHaveLength(2);
    });

    it.each([
        ['the save did not get there', false, () => Promise.resolve(false), 1, 1],
        ['it did, and changed nothing', false, () => Promise.resolve(true), 1, 2],
        ['a run is being played, whose end sends the save', true, () => Promise.resolve(true), 0, 1],
    ])('keeps the pick when %s, and does not ask in a loop', async (_why, inPlay, push, pushes, asks) => {
        const world = registerListWorld();
        const s = world.page();
        await s.bosses({ id: 'plain' });
        await s.open.refresh();
        world.cloud.inPlay = inPlay;
        world.cloud.pushSnapshot.mockImplementation(push);
        world.register.state.refuseRegister = () => 'acquisition.save-first';
        expect([...(await s.open.register([receiptOf(s.open, 'plain')])).values()]).toEqual(['waiting']);
        await s.receipts.send();
        expect(world.cloud.pushSnapshot).toHaveBeenCalledTimes(pushes);
        expect(world.register.asked('register')).toHaveLength(asks);
        expect(s.open.rows()[0]).toMatchObject({ picked: true });
    });

    it('a prize the roster had no room for is on the list as held, and once claimed it is the one its receipt names', async () => {
        const cap = BALANCE.rosterCap;
        const balance = BALANCE as { rosterCap: number };
        try {
            balance.rosterCap = 1;
            const s = registerListWorld().page();
            await s.prize('prize', 600);
            await s.open.refresh();
            expect(s.open.rows()).toMatchObject([{ held: true, entry: null }]);
            expect(s.open.choices()).toEqual([]);
            balance.rosterCap = cap;
            expect(await s.registry.claimPrize('prize')).toMatchObject({ id: 'prize', shiny: true, gender: receiptOf(s.open, 'prize').gender });
            await s.open.refreshIfStale();
            expect(s.open.rows()).toMatchObject([{ held: false }]);
            expect([...(await s.open.register([receiptOf(s.open, 'prize')])).values()]).toEqual(['registered']);
            expect((await s.save.getRoster()).filter(entry => entry.registered)).toHaveLength(1);
        } finally {
            balance.rosterCap = cap;
        }
    });
});
