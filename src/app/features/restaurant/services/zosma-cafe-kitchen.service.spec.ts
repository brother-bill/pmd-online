import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../shared/config/balance.config';
import type { KitchenState } from '../lib/kitchen/kitchen-machine';
import { initKitchen, stepKitchen } from '../lib/kitchen/kitchen-machine';
import type { KitchenHostInput } from '../lib/kitchen/kitchen-protocol';
import { enText } from '../../../../testing/en-pack';
import { fakeCafeState } from '../../../../testing/fake-world-socket';
import { fakeZosmaCafe, type FakeZosmaCafe } from '../../../../testing/fake-zosma-cafe';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { RestaurantLobbyService } from './restaurant-lobby.service';
import { RestaurantSessionService } from './restaurant-session.service';
import { ZosmaCafeKitchenService } from './zosma-cafe-kitchen.service';
import { ZosmaCafeService } from './zosma-cafe.service';

/**
 * The crew's kitchen on one client (doc 75 §3.2, §3.5, §3.6), over stand-ins
 * for the party, the shift and the café: joining the crew's room, following
 * it between services only, the chef's table locked to the café, and the
 * shift driven only when it is the crew's party kitchen. What the driver
 * does in a shift, over a lossy room, is `restaurant-sync.spec.ts`'s.
 */

const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];
const CREW = fakeCafeState({
    status: 'held',
    chef: { peer: 'w-bea', since: 1 },
    crew: ['w-bea', 'w-me'],
    code: 'CREW1',
    settings: { name: 'Bea Bistro', menu: MENU, theme: 'classic', open: 1 },
    orders: [{ id: 'o1', from: 'w-amy', dish: 'apple_slices', st: 'placed' }],
});

function serving(): KitchenState {
    let s = initKitchen({
        seed: 1,
        blueprintId: 'diner',
        menu: MENU,
        chefs: [
            { peer: 'me', species: 'Pikachu' },
            { peer: 'bea', species: 'Eevee' },
        ],
        countdownSeconds: 0,
    });
    s.schedule = [];
    while (s.phase !== 'service') s = stepKitchen(s, []);
    return s;
}

interface Rig {
    service: ZosmaCafeKitchenService;
    cafe: FakeZosmaCafe;
    party: {
        shareCode: ReturnType<typeof signal<string | null>>;
        joinParty: ReturnType<typeof vi.fn>;
        leaveParty: ReturnType<typeof vi.fn>;
        peers: ReturnType<typeof signal<{ peerId: string; wid: string }[]>>;
    };
    kitchen: { active: boolean; partyKitchen: boolean; state: KitchenState | null; hosted: KitchenHostInput[] };
    lobby: { setCafeCard: ReturnType<typeof vi.fn> };
    confirm: ReturnType<typeof vi.fn>;
    step: () => Promise<void>;
}

function rig(state = CREW): Rig {
    const cafe = fakeZosmaCafe(state);
    const shareCode = signal<string | null>('MINE');
    const peers = signal([{ peerId: 'bea', wid: 'w-bea' }]);
    const party = {
        selfId: 'me',
        shareCode,
        isActive: () => shareCode() !== null,
        peers,
        worldSelfId: signal('w-me'),
        isPartyPeer: (peer: string) => peers().some(entry => entry.peerId === peer),
        worldPeerSpecies: () => 'Mr. Mime',
        joinParty: vi.fn(async (code: string) => {
            shareCode.set(code);
            return true;
        }),
        leaveParty: vi.fn(async () => shareCode.set(null)),
    };
    const kitchen = { active: false, partyKitchen: false, state: null as KitchenState | null, hosted: [] as KitchenHostInput[] };
    const seat = {
        get isHost() {
            return true;
        },
        selfId: 'me',
        current: () => kitchen.state,
        host: (input: KitchenHostInput) => {
            kitchen.hosted.push(input);
            return true;
        },
    };
    const kitchenSvc = {
        get active() {
            return kitchen.active;
        },
        get partyKitchen() {
            return kitchen.partyKitchen;
        },
        current: () => kitchen.state,
        seat: () => (kitchen.active ? seat : null),
    };
    const lobby = { setCafeCard: vi.fn() };
    const confirm = vi.fn(async () => true);
    TestBed.configureTestingModule({
        providers: [
            { provide: ZosmaCafeService, useValue: cafe },
            { provide: PartySessionService, useValue: party },
            { provide: RestaurantSessionService, useValue: kitchenSvc },
            { provide: RestaurantLobbyService, useValue: lobby },
            { provide: DialogService, useValue: { confirm } },
            { provide: TranslationService, useValue: { instant: (key: string) => enText(key) } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    const service = TestBed.inject(ZosmaCafeKitchenService);
    const step = async () => {
        vi.advanceTimersByTime(BALANCE.worldCafeKitchen.stepMs);
        await Promise.resolve();
        await Promise.resolve();
        TestBed.tick();
    };
    return { service, cafe, party, kitchen, lobby, confirm, step };
}

describe('ZosmaCafeKitchenService (doc 75 §3)', () => {
    const flags = BALANCE as { worldCafe: boolean };
    let before: boolean;
    beforeEach(() => {
        before = flags.worldCafe;
        flags.worldCafe = true;
        vi.useFakeTimers();
    });
    afterEach(() => {
        flags.worldCafe = before;
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it("joins the crew's room after \"You'll leave your party\", and is in the crew's kitchen", async () => {
        const r = rig();
        expect(r.service.canJoinCrew()).toBe(true);
        expect(r.service.inCrewKitchen()).toBe(false);
        expect(await r.service.joinCrew()).toBe(true);
        expect(r.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Join the crew's kitchen?", defaultTo: 'cancel' }));
        expect(r.party.joinParty).toHaveBeenCalledWith('CREW1');
        expect(r.service.inCrewKitchen()).toBe(true);
        expect(r.service.canJoinCrew()).toBe(false);
    });

    it('asks nothing when there is no party to leave, and joins nothing when the player stays', async () => {
        const alone = rig();
        alone.party.peers.set([]);
        expect(await alone.service.joinCrew()).toBe(true);
        expect(alone.confirm).not.toHaveBeenCalled();
        TestBed.resetTestingModule();

        const stays = rig();
        stays.confirm.mockResolvedValueOnce(false);
        expect(await stays.service.joinCrew()).toBe(false);
        expect(stays.party.joinParty).not.toHaveBeenCalled();
    });

    it('locks the chef\'s table to the café while in its room, seating only the crew, and lifts it outside', async () => {
        const r = rig();
        TestBed.tick();
        expect(r.lobby.setCafeCard).toHaveBeenLastCalledWith(null, expect.any(Function));
        await r.service.joinCrew();
        TestBed.tick();
        const [card, maySit] = r.lobby.setCafeCard.mock.lastCall!;
        expect(card).toEqual({ menu: MENU });
        expect(maySit('me')).toBe(true);
        expect(maySit('bea')).toBe(true);
        r.party.peers.set([...r.party.peers(), { peerId: 'zed', wid: 'w-zed' }]);
        expect(maySit('zed')).toBe(false);
        r.party.shareCode.set('ELSEWHERE');
        TestBed.tick();
        expect(r.lobby.setCafeCard).toHaveBeenLastCalledWith(null, expect.any(Function));
    });

    it("names the café's head chef by their party id in the crew's kitchen, and nobody outside it", async () => {
        const r = rig();
        expect(r.service.headChefPeer()).toBeNull();
        await r.service.joinCrew();
        expect(r.service.headChefPeer()).toBe('bea');
        r.cafe.set({ ...CREW, chef: { peer: 'w-me', since: 2 } });
        expect(r.service.headChefPeer()).toBe('me');
        // Their link is not up yet, or they left the kitchen: nobody here is the head chef.
        r.cafe.set({ ...CREW, chef: { peer: 'w-zed', since: 3 } });
        expect(r.service.headChefPeer()).toBeNull();
    });

    it("drives a party kitchen in the crew's room, and never a solo shift or one outside it", async () => {
        const r = rig();
        r.kitchen.active = true;
        r.kitchen.state = serving();
        r.kitchen.partyKitchen = true;
        await r.step();
        expect(r.kitchen.hosted).toEqual([]);
        await r.service.joinCrew();
        r.kitchen.partyKitchen = false;
        await r.step();
        expect(r.kitchen.hosted).toEqual([]);
        r.kitchen.partyKitchen = true;
        await r.step();
        expect(r.kitchen.hosted).toEqual([{ kind: 'guest', o: 'o1', dish: 'apple_slices', sp: 'Mr. Mime' }]);
    });

    it('follows a new head chef\'s code only once the shift has ended, and leaves once off the crew', async () => {
        const r = rig();
        await r.service.joinCrew();
        r.party.joinParty.mockClear();
        r.kitchen.active = true;
        r.kitchen.state = serving();
        r.cafe.set({ ...CREW, code: 'CREW2' });
        await r.step();
        expect(r.party.joinParty).not.toHaveBeenCalled();
        r.kitchen.state = { ...r.kitchen.state, phase: 'ended' };
        await r.step();
        expect(r.party.joinParty).toHaveBeenCalledWith('CREW2');
        await r.step();
        expect(r.service.inCrewKitchen()).toBe(true);

        // Taken off the crew: nothing mid-service, the room left once it ends.
        r.kitchen.state = serving();
        r.cafe.set({ ...CREW, crew: ['w-bea'], code: undefined });
        await r.step();
        expect(r.party.leaveParty).not.toHaveBeenCalled();
        r.kitchen.state = { ...r.kitchen.state, phase: 'ended' };
        await r.step();
        expect(r.party.leaveParty).toHaveBeenCalled();
        expect(r.service.inCrewKitchen()).toBe(false);
    });

    it('does nothing at all with the café switched off', async () => {
        flags.worldCafe = false;
        const r = rig();
        await r.service.joinCrew();
        r.party.joinParty.mockClear();
        r.cafe.set({ ...CREW, code: 'CREW2' });
        await r.step();
        expect(r.party.joinParty).not.toHaveBeenCalled();
    });
});
