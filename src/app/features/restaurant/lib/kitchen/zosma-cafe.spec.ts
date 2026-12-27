import { CAFE_LIMITS, type CafeOrder, type CafeSettings } from '@singularity/pmd-contracts';
import { fakeCafeState } from '../../../../../testing/fake-world-socket';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    cafeCanCancel,
    cafeCanceledOrder,
    cafeCrewNews,
    cafeCanMarkOrder,
    cafeCanOrder,
    cafeCanRequestCrew,
    cafeCanVolunteer,
    cafeCanWithdraw,
    cafeCrewRole,
    cafeMenu,
    cafeMyOrder,
    cafeOfferUntil,
    cafeServedEvents,
    cafeSettingsProblem,
    cafeWaitPlace,
} from './zosma-cafe';

/** The café held by `chef` with `cook` on the crew, open, and the fixture's menu. */
const held = (orders: CafeOrder[] = []) =>
    fakeCafeState({
        status: 'held',
        chef: { peer: 'chef', since: 1_000 },
        crew: ['chef', 'cook'],
        settings: { name: 'Bolt Bistro', menu: ['steak', 'hotcakes', 'apple_slices'], theme: 'mint', open: 1 },
        orders,
    });

const order = (id: string, from: string, st: CafeOrder['st'], dish = 'steak'): CafeOrder => ({ id, from, dish, st });

describe('zosma-cafe (doc 75 §2)', () => {
    describe('who I am in it', () => {
        it('reads head chef, cook and visitor, and the waitlist place and offer beside them', () => {
            const cafe = fakeCafeState({
                status: 'offering',
                chef: { peer: 'chef', since: 1 },
                crew: ['chef', 'cook'],
                waitlist: ['amy', 'cook', 'bea'],
                offer: { peer: 'amy', until: 9_000 },
            });
            expect(cafeCrewRole(cafe, 'chef')).toBe('headChef');
            expect(cafeCrewRole(cafe, 'cook')).toBe('cook');
            expect(cafeCrewRole(cafe, 'bea')).toBe('visitor');
            expect(cafeWaitPlace(cafe, 'cook')).toBe(2);
            expect(cafeWaitPlace(cafe, 'zed')).toBeNull();
            expect(cafeOfferUntil(cafe, 'amy')).toBe(9_000);
            expect(cafeOfferUntil(cafe, 'bea')).toBeNull();
        });

        it('reads no offer outside the offering status, whatever a stale field says', () => {
            const cafe = fakeCafeState({ status: 'held', chef: { peer: 'chef', since: 1 }, offer: { peer: 'amy', until: 9 } });
            expect(cafeOfferUntil(cafe, 'amy')).toBeNull();
        });
    });

    describe('news', () => {
        it('tells the crew each new order, and nobody else', () => {
            const before = held([order('o1', 'amy', 'cooking')]);
            const after = held([order('o1', 'amy', 'ready'), order('o2', 'bea', 'placed')]);
            const news = [{ kind: 'order', order: after.orders[1] }];
            expect(cafeCrewNews(before, after, 'chef')).toEqual(news);
            expect(cafeCrewNews(before, after, 'cook')).toEqual(news);
            expect(cafeCrewNews(before, after, 'bea')).toEqual([]);
            expect(cafeCrewNews(null, after, 'chef')).toEqual([]);
        });

        it('tells the head chef who newly asks to cook, and a visitor who was taken on', () => {
            const before = { ...held(), requests: ['amy'] };
            expect(cafeCrewNews(before, { ...held(), requests: ['amy', 'bea'] }, 'chef')).toEqual([{ kind: 'request', peer: 'bea' }]);
            expect(cafeCrewNews(held(), { ...held(), crew: ['chef', 'cook', 'amy'] }, 'amy')).toEqual([{ kind: 'takenOn' }]);
            expect(cafeCrewNews(held(), held(), 'cook')).toEqual([]);
        });

        it('an order of ours that is gone unserved was canceled; one served, or somebody else’s, was not', () => {
            const mine = held([order('o1', 'amy', 'cooking'), order('o2', 'bea', 'placed')]);
            expect(cafeCanceledOrder(mine, held([order('o2', 'bea', 'placed')]), 'amy')).toBe('o1');
            expect(cafeCanceledOrder(mine, held([order('o1', 'amy', 'served')]), 'amy')).toBeNull();
            expect(cafeCanceledOrder(held([order('o1', 'amy', 'served')]), held(), 'amy')).toBeNull();
            expect(cafeCanceledOrder(mine, held([order('o1', 'amy', 'ready')]), 'bea')).toBe('o2');
        });
    });

    describe('the menu', () => {
        it('drops a dish this build has no recipe for, keeping the head chef’s order', () => {
            const cafe = held();
            cafe.settings.menu = ['hotcakes', 'moon_pie', 'steak'];
            expect(cafeMenu(cafe)).toEqual(['hotcakes', 'steak']);
        });

        it('reads a menu longer than a service’s as none (§5.1)', () => {
            const cafe = held();
            cafe.settings.menu = ['steak', 'hotcakes', 'apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice'];
            expect(cafe.settings.menu.length).toBeGreaterThan(BALANCE.restaurantLobby.menuMax);
            expect(cafe.settings.menu.length).toBeLessThanOrEqual(CAFE_LIMITS.menuMax);
            expect(cafeMenu(cafe)).toEqual([]);
        });
    });

    describe('volunteering', () => {
        it('is for anyone not already chef, offered or waiting, onto a waitlist with room', () => {
            const cafe = fakeCafeState({
                status: 'offering',
                chef: { peer: 'chef', since: 1 },
                waitlist: ['amy', 'bea'],
                offer: { peer: 'amy', until: 9 },
            });
            expect(cafeCanVolunteer(cafe, 'zed')).toBe(true);
            expect(cafeCanVolunteer(cafe, 'chef')).toBe(false);
            expect(cafeCanVolunteer(cafe, 'amy')).toBe(false);
            expect(cafeCanVolunteer(cafe, 'bea')).toBe(false);
            expect(cafeCanWithdraw(cafe, 'bea')).toBe(true);
            expect(cafeCanWithdraw(cafe, 'zed')).toBe(false);

            const full = fakeCafeState({ waitlist: Array.from({ length: CAFE_LIMITS.waitlistMax }, (_, i) => `w${i}`) });
            expect(cafeCanVolunteer(full, 'zed')).toBe(false);
        });
    });

    describe('ordering (§2.5)', () => {
        it('lets a visitor order a menu dish from an open, held café', () => {
            expect(cafeCanOrder(held(), 'amy', 'steak')).toBe(true);
            expect(cafeCanOrder(held(), 'amy', 'oran_stew')).toBe(false);
        });

        it('refuses the crew, a closed café, a reconnecting chef and no chef', () => {
            expect(cafeCanOrder(held(), 'cook', 'steak')).toBe(false);
            expect(cafeCanOrder(held(), 'chef', 'steak')).toBe(false);
            const closed = held();
            closed.settings.open = 0;
            expect(cafeCanOrder(closed, 'amy', 'steak')).toBe(false);
            expect(cafeCanOrder({ ...held(), status: 'grace' }, 'amy', 'steak')).toBe(false);
            expect(cafeCanOrder({ ...held(), status: 'vacant', chef: null }, 'amy', 'steak')).toBe(false);
        });

        it('allows one open order a visitor and a bounded book', () => {
            expect(cafeCanOrder(held([order('o1', 'amy', 'cooking')]), 'amy', 'steak')).toBe(false);
            // A served order is no longer open.
            expect(cafeCanOrder(held([order('o1', 'amy', 'served')]), 'amy', 'steak')).toBe(true);
            const book = Array.from({ length: CAFE_LIMITS.ordersMax }, (_, i) => order(`o${i}`, `v${i}`, 'placed'));
            expect(cafeCanOrder(held(book), 'amy', 'steak')).toBe(false);
        });

        it('reads my open order before an old served one', () => {
            const cafe = held([order('o1', 'amy', 'served'), order('o2', 'bea', 'placed'), order('o3', 'amy', 'placed')]);
            expect(cafeMyOrder(cafe, 'amy')?.id).toBe('o3');
            expect(cafeMyOrder(held([order('o1', 'amy', 'served')]), 'amy')?.id).toBe('o1');
            expect(cafeMyOrder(cafe, 'zed')).toBeNull();
        });

        it('cancels only my own order, and only before it cooks', () => {
            const cafe = held([order('o1', 'amy', 'placed'), order('o2', 'bea', 'cooking')]);
            expect(cafeCanCancel(cafe, 'amy', 'o1')).toBe(true);
            expect(cafeCanCancel(cafe, 'bea', 'o1')).toBe(false);
            expect(cafeCanCancel(cafe, 'bea', 'o2')).toBe(false);
        });

        it('lets the crew move an order forward only', () => {
            const cafe = held([order('o1', 'amy', 'placed'), order('o2', 'bea', 'cooking'), order('o3', 'cy', 'served')]);
            expect(cafeCanMarkOrder(cafe, 'cook', 'o1', 'cooking')).toBe(true);
            expect(cafeCanMarkOrder(cafe, 'chef', 'o2', 'ready')).toBe(true);
            expect(cafeCanMarkOrder(cafe, 'chef', 'o2', 'served')).toBe(true);
            expect(cafeCanMarkOrder(cafe, 'chef', 'o1', 'served')).toBe(false);
            expect(cafeCanMarkOrder(cafe, 'chef', 'o3', 'ready')).toBe(false);
            expect(cafeCanMarkOrder(cafe, 'amy', 'o1', 'cooking')).toBe(false);
            expect(cafeCanMarkOrder(cafe, 'chef', 'nope', 'cooking')).toBe(false);
        });
    });

    describe('the crew (§2.3)', () => {
        it('takes asks from visitors while there is a chef and a free seat', () => {
            expect(cafeCanRequestCrew(held(), 'amy')).toBe(true);
            expect(cafeCanRequestCrew(held(), 'cook')).toBe(false);
            expect(cafeCanRequestCrew(fakeCafeState(), 'amy')).toBe(false);
            const full = { ...held(), crew: ['chef', 'a', 'b', 'c'] };
            expect(full.crew).toHaveLength(CAFE_LIMITS.crewMax);
            expect(cafeCanRequestCrew(full, 'amy')).toBe(false);
        });
    });

    describe('settings (§2.4)', () => {
        const good: CafeSettings = { name: 'Bolt Bistro', menu: ['steak', 'hotcakes', 'apple_slices'], theme: 'mint', open: 1 };

        it('accepts a sign name, a service’s menu and a theme id', () => {
            expect(cafeSettingsProblem(good)).toBeNull();
        });

        it('refuses a name a sign would not hang as typed, or none', () => {
            expect(cafeSettingsProblem({ ...good, name: '' })).toBe('name');
            expect(cafeSettingsProblem({ ...good, name: '  Bolt  ' })).toBe('name');
            expect(cafeSettingsProblem({ ...good, name: 'x'.repeat(BALANCE.restaurant.run.signMaxChars + 1) })).toBe('name');
            expect(cafeSettingsProblem({ ...good, name: 'Bolt\u202EBistro' })).toBe('name');
            // The sign and the wire both count an emoji as one character.
            expect(cafeSettingsProblem({ ...good, name: '\u{1F370}'.repeat(24) })).toBeNull();
            expect(cafeSettingsProblem({ ...good, name: '\u{1F370}'.repeat(25) })).toBe('name');
        });

        it('refuses a menu a service could not cook', () => {
            expect(cafeSettingsProblem({ ...good, menu: ['steak', 'hotcakes'] })).toBe('menu');
            expect(cafeSettingsProblem({ ...good, menu: ['steak', 'steak', 'hotcakes'] })).toBe('menu');
            expect(cafeSettingsProblem({ ...good, menu: ['steak', 'hotcakes', 'moon_pie'] })).toBe('menu');
            expect(
                cafeSettingsProblem({
                    ...good,
                    menu: ['steak', 'hotcakes', 'apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice'],
                }),
            ).toBe('menu');
        });

        it('refuses a theme id the contract would not carry', () => {
            expect(cafeSettingsProblem({ ...good, theme: 'Navy Blue' })).toBe('theme');
        });
    });

    describe('served transitions (§2.6)', () => {
        it('fires once for each order that turns served, mine or the crew’s', () => {
            const before = held([order('o1', 'amy', 'ready'), order('o2', 'bea', 'cooking')]);
            const after = held([order('o1', 'amy', 'served'), order('o2', 'bea', 'cooking')]);
            expect(cafeServedEvents(before, after, 'amy')).toEqual([
                { order: order('o1', 'amy', 'served'), mine: true, crew: false },
            ]);
            expect(cafeServedEvents(before, after, 'cook')).toEqual([
                { order: order('o1', 'amy', 'served'), mine: false, crew: true },
            ]);
            // The next frame repeats the served order: nothing new.
            expect(cafeServedEvents(after, after, 'amy')).toEqual([]);
        });

        it('fires nothing on a first snapshot, or for an order that left unserved', () => {
            expect(cafeServedEvents(null, held([order('o1', 'amy', 'served')]), 'amy')).toEqual([]);
            expect(cafeServedEvents(held([order('o1', 'amy', 'placed')]), held(), 'amy')).toEqual([]);
        });
    });
});
