import { onTestFinished } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { CAFE_TIMING_MS, type WorldCafeServerFrame } from '@singularity/pmd-contracts';
import { FakeWorldSocket, fakeCafeState } from '../../../../testing/fake-world-socket';
import { BALANCE } from '../../../shared/config/balance.config';
import { WorldRoom } from '../../../features/multiplayer/lib/world-room';
import { DungeonRunService } from '../../../features/dungeon/services/dungeon-run.service';
import { PartySessionService, WORLD_ROOM } from '../../../features/multiplayer/services/party-session.service';
import { SaveService } from '../save/save.service';
import { ZosmaCafeService } from './zosma-cafe.service';

/**
 * `ZosmaCafeService` over the real `PartySessionService` and `WorldRoom`, the
 * relay played by hand on a `FakeWorldSocket` (doc 75 §6.1): the frames read
 * back are the ones that would have left the browser.
 */

const WELCOME = {
    t: 'welcome',
    self: 'w-me',
    world: { id: 'zosma', name: 'Zosma', capacity: 50 },
    resume: 'r.tok',
};

function cafeFlag(on: boolean): void {
    const flags = BALANCE as { worldCafe: boolean };
    const before = flags.worldCafe;
    flags.worldCafe = on;
    onTestFinished(() => void (flags.worldCafe = before));
}

/** The café with us as its head chef, open, with Amy waiting and an order of hers placed. */
const MINE_HELD = fakeCafeState({
    status: 'held',
    chef: { peer: 'w-me', since: 1 },
    crew: ['w-me', 'w-cook'],
    waitlist: ['w-amy'],
    settings: { name: 'Bolt Bistro', menu: ['steak', 'hotcakes', 'apple_slices'], theme: 'mint', open: 1 },
    orders: [{ id: 'o1', from: 'w-amy', dish: 'steak', st: 'placed' }],
});

/** The café held by Bea, open, with us a visitor. */
const BEAS = fakeCafeState({
    status: 'held',
    chef: { peer: 'w-bea', since: 1 },
    crew: ['w-bea'],
    settings: { name: 'Bea’s', menu: ['steak', 'hotcakes', 'apple_slices'], theme: 'check', open: 1 },
});

function harness() {
    const sockets: FakeWorldSocket[] = [];
    const openWorld = (world: string): WorldRoom =>
        new WorldRoom({
            url: 'wss://world.test',
            getTicket: () => Promise.resolve('ticket-1'),
            build: 'test-build',
            world,
            createSocket: () => {
                const socket = new FakeWorldSocket();
                sockets.push(socket);
                return socket;
            },
            random: () => 0.5,
        });
    TestBed.configureTestingModule({
        providers: [
            {
                provide: SaveService,
                useValue: {
                    profileChanges: () => NEVER,
                    getProfile: async () => ({ teamName: 'Team Me', rankPoints: 0 }),
                    getLeader: async () => ({ species: 'Eevee', shiny: false }),
                },
            },
            { provide: DungeonRunService, useValue: { describeForParty: () => null, dungeon: () => null, notePartyPresence: () => undefined } },
            { provide: WORLD_ROOM, useValue: openWorld },
        ],
    });
    const session = TestBed.inject(PartySessionService);
    const cafe = TestBed.inject(ZosmaCafeService);
    const socket = (): FakeWorldSocket => sockets.at(-1)!;
    const sentCafe = () => sockets.flatMap(s => s.framesOf('cafe'));

    /** Into the world, standing in `room`, with `state` (if any) as the relay's café snapshot. */
    async function enter(state: WorldCafeServerFrame | null, room = 'restaurant') {
        session.updateLocalStatus({ location: room as 'restaurant' });
        expect(session.joinWorld('auto')).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
        socket().open();
        socket().frame(WELCOME);
        socket().frame({ t: 'peers', room, join: [], leave: [] });
        if (state) socket().frame({ ...state, full: 1 });
        await vi.advanceTimersByTimeAsync(0);
    }

    return { session, cafe, socket, sentCafe, enter };
}

const press = (type: 'keydown' | 'pointerdown' = 'keydown') =>
    window.dispatchEvent(type === 'keydown' ? new KeyboardEvent('keydown', { key: 'a' }) : new Event('pointerdown'));

describe('ZosmaCafeService (doc 75 §6.1)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        TestBed.inject(PartySessionService).leaveWorld();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    describe('the state', () => {
        it('reads the relay’s café as signals: role, place, menu, my order', async () => {
            cafeFlag(true);
            const h = harness();
            await h.enter(MINE_HELD);
            expect(h.cafe.cafe()?.settings.name).toBe('Bolt Bistro');
            expect(h.cafe.role()).toBe('headChef');
            expect(h.cafe.isHeadChef()).toBe(true);
            expect(h.cafe.menu()).toEqual(['steak', 'hotcakes', 'apple_slices']);
            expect(h.cafe.canVolunteer()).toBe(false);

            h.socket().frame({ ...BEAS, waitlist: ['w-zed', 'w-me'], orders: [{ id: 'o9', from: 'w-me', dish: 'hotcakes', st: 'cooking' }] });
            expect(h.cafe.role()).toBe('visitor');
            expect(h.cafe.waitPlace()).toBe(2);
            expect(h.cafe.myOrder()?.id).toBe('o9');
        });

        it('carries the crew code and the idle prompt only to whom they are for', async () => {
            cafeFlag(true);
            const h = harness();
            await h.enter({ ...MINE_HELD, code: 'crew-123', prompt: { until: 50_000 } });
            expect(h.cafe.crewCode()).toBe('crew-123');
            expect(h.cafe.idlePromptUntil()).toBe(50_000);
            h.socket().frame({ ...BEAS, code: 'stale', prompt: { until: 1 } });
            expect(h.cafe.crewCode()).toBeNull();
            expect(h.cafe.idlePromptUntil()).toBeNull();
        });

        it('has no café outside its room, and forgets it on walking out', async () => {
            cafeFlag(true);
            const h = harness();
            await h.enter(BEAS);
            expect(h.cafe.cafe()).not.toBeNull();
            h.session.updateLocalStatus({ location: 'hub' });
            expect(h.cafe.cafe()).toBeNull();
            expect(h.cafe.role()).toBeNull();
            expect(h.cafe.volunteer()).toBe(false);
        });
    });

    describe('the senders', () => {
        it('sends each op the café’s rules allow, and nothing they refuse', async () => {
            cafeFlag(true);
            const h = harness();
            await h.enter(BEAS);
            expect(h.cafe.volunteer()).toBe(true);
            expect(h.cafe.withdraw()).toBe(false); // not on the waitlist until the relay says so
            expect(h.cafe.order('steak')).toBe(true);
            expect(h.cafe.order('oran_stew')).toBe(false); // not on the menu
            expect(h.cafe.requestCrew()).toBe(true);
            expect(h.cafe.reportName()).toBe(true);
            expect(h.cafe.setSettings(MINE_HELD.settings)).toBe(false); // not the head chef
            expect(h.cafe.markOrder('o1', 'cooking')).toBe(false); // not crew
            expect(h.cafe.acceptOffer()).toBe(false); // nothing offered
            expect(h.sentCafe()).toEqual([
                { t: 'cafe', op: 'volunteer' },
                { t: 'cafe', op: 'order', dish: 'steak' },
                { t: 'cafe', op: 'crew', action: 'request' },
                { t: 'cafe', op: 'report', kind: 'name' },
            ]);
        });

        it('lets the head chef set the café, mark orders and run the crew', async () => {
            cafeFlag(true);
            const h = harness();
            await h.enter(MINE_HELD);
            const settings = { ...MINE_HELD.settings, open: 0 as const };
            expect(h.cafe.setSettings(settings)).toBe(true);
            expect(h.cafe.setSettings({ ...settings, menu: ['steak'] })).toBe(false);
            expect(h.cafe.markOrder('o1', 'cooking')).toBe(true);
            expect(h.cafe.markOrder('o1', 'served')).toBe(false); // placed → served skips the kitchen
            expect(h.cafe.acceptCrew('w-amy')).toBe(true);
            expect(h.cafe.acceptCrew('w-cook')).toBe(false); // already crew
            expect(h.cafe.removeCrew('w-cook')).toBe(true);
            expect(h.cafe.removeCrew('w-me')).toBe(false);
            expect(h.cafe.leaveCrew()).toBe(false); // a head chef hands over instead
            expect(h.cafe.reportName()).toBe(false); // never one's own name
            expect(h.sentCafe()).toEqual([
                { t: 'cafe', op: 'settings', ...settings },
                { t: 'cafe', op: 'orderState', order: 'o1', st: 'cooking' },
                { t: 'cafe', op: 'crew', action: 'accept', peer: 'w-amy' },
                { t: 'cafe', op: 'crew', action: 'remove', peer: 'w-cook' },
            ]);
        });

        it('answers an offer, and cancels my order before it cooks', async () => {
            cafeFlag(true);
            const h = harness();
            await h.enter({
                ...BEAS,
                status: 'offering',
                offer: { peer: 'w-me', until: 99_000 },
                waitlist: ['w-me'],
                orders: [{ id: 'o2', from: 'w-me', dish: 'steak', st: 'placed' }],
            });
            expect(h.cafe.offerUntil()).toBe(99_000);
            expect(h.cafe.acceptOffer()).toBe(true);
            expect(h.cafe.declineOffer()).toBe(true);
            expect(h.cafe.withdraw()).toBe(true);
            expect(h.cafe.cancelOrder('o2')).toBe(true);
            expect(h.cafe.cancelOrder('o404')).toBe(false);
            expect(h.sentCafe().map(f => f['op'])).toEqual(['accept', 'decline', 'withdraw', 'cancel']);
        });

        it('lets a cook leave the crew', async () => {
            cafeFlag(true);
            const h = harness();
            await h.enter({ ...BEAS, crew: ['w-bea', 'w-me'] });
            expect(h.cafe.role()).toBe('cook');
            expect(h.cafe.leaveCrew()).toBe(true);
            expect(h.sentCafe()).toEqual([{ t: 'cafe', op: 'crew', action: 'leave' }]);
        });

        it('sends nothing without a world: signed out, or a party-only session', () => {
            cafeFlag(true);
            const h = harness();
            expect(h.cafe.cafe()).toBeNull();
            expect(h.session.sendWorldCafe({ t: 'cafe', op: 'volunteer' })).toBe(false);
            expect(h.cafe.volunteer()).toBe(false);
            expect(h.cafe.noteActivity()).toBe(false);
        });

        it('with BALANCE.worldCafe off, has no café and sends nothing at all', async () => {
            cafeFlag(false);
            const h = harness();
            await h.enter(MINE_HELD);
            expect(h.cafe.cafe()).toBeNull();
            press();
            expect(h.cafe.volunteer()).toBe(false);
            expect(h.cafe.stillCooking()).toBe(false);
            expect(h.session.sendWorldCafe({ t: 'cafe', op: 'active' })).toBe(false);
            expect(h.sentCafe()).toEqual([]);
        });
    });

    describe('the activity heartbeat (§2.2)', () => {
        it('sends active on real input, at most once every activityMinInterval, while head chef', async () => {
            cafeFlag(true);
            const h = harness();
            await h.enter(MINE_HELD);
            press('keydown');
            press('pointerdown');
            press('keydown');
            expect(h.sentCafe()).toEqual([{ t: 'cafe', op: 'active' }]);
            await vi.advanceTimersByTimeAsync(CAFE_TIMING_MS.activityMinInterval - 1);
            press();
            expect(h.sentCafe()).toHaveLength(1);
            await vi.advanceTimersByTimeAsync(1);
            press('pointerdown');
            expect(h.sentCafe()).toHaveLength(2);
        });

        it('sends nothing on a timer: no input, no active', async () => {
            cafeFlag(true);
            const h = harness();
            await h.enter(MINE_HELD);
            await vi.advanceTimersByTimeAsync(CAFE_TIMING_MS.idle + CAFE_TIMING_MS.idlePrompt);
            expect(h.sentCafe()).toEqual([]);
        });

        it('sends nothing for input while not head chef', async () => {
            cafeFlag(true);
            const h = harness();
            await h.enter({ ...BEAS, crew: ['w-bea', 'w-me'] });
            press();
            expect(h.sentCafe()).toEqual([]);
        });

        it('answers the idle prompt at once, whatever the pace', async () => {
            cafeFlag(true);
            const h = harness();
            await h.enter(MINE_HELD);
            press();
            h.socket().frame({ ...MINE_HELD, prompt: { until: 30_000 } });
            expect(h.cafe.stillCooking()).toBe(true);
            expect(h.sentCafe()).toEqual([
                { t: 'cafe', op: 'active' },
                { t: 'cafe', op: 'active' },
            ]);
        });
    });

    describe('served (§2.6)', () => {
        it('tells onServed once per order that turns served, as meal or wage', async () => {
            cafeFlag(true);
            const h = harness();
            const heard: unknown[] = [];
            h.cafe.onServed = event => heard.push(event);
            await h.enter({ ...MINE_HELD, orders: [{ id: 'o1', from: 'w-amy', dish: 'steak', st: 'served' }] });
            // The first snapshot is history, not news.
            expect(heard).toEqual([]);
            h.socket().frame({ ...MINE_HELD, orders: [{ id: 'o3', from: 'w-amy', dish: 'hotcakes', st: 'ready' }] });
            const served = { id: 'o3', from: 'w-amy', dish: 'hotcakes', st: 'served' as const };
            h.socket().frame({ ...MINE_HELD, orders: [served] });
            h.socket().frame({ ...MINE_HELD, orders: [served] });
            expect(heard).toEqual([{ order: served, mine: false, crew: true }]);
        });
    });
});
