import { CAFE_DEFAULT_SETTINGS } from '@singularity/pmd-contracts';
import { fakeCafeState } from '../../../../../testing/fake-world-socket';
import { BALANCE } from '../../../../shared/config/balance.config';
import { RECIPES } from '../../../../shared/config/cafe/recipes.config';
import { DEFAULT_BLUEPRINT_ID, getBlueprint } from '../../config/restaurant/blueprints';
import { emptyRestaurantRecord } from '../economy/restaurant-records';
import type { PmdRestaurantRecord } from '../economy/restaurant-records';
import { cafeSettingsProblem } from './zosma-cafe';
import {
    cafeChefLine,
    cafeClock,
    cafeCountdownSpoken,
    cafeIsServing,
    cafeOpenLine,
    cafeSecondsLeft,
    cafeSignName,
    cafeStatusLine,
    cafeTenureLine,
    cafeWaitLine,
    ownedZosmaThemes,
    zosmaPresetMenu,
    zosmaPresetSettings,
} from './zosma-cafe-view';

/**
 * The words of the Zosma café's UI (doc 75 §6.2), off the relay's state: the
 * sign, the hand-over line, the waitlist, the countdowns and when they are
 * spoken, and the preset a new head chef puts up.
 */

const ALIASES: Record<string, string> = { 'w-bea': 'Brave Bea #0001', 'w-amy': 'Calm Amy #0002', 'w-me': 'Quiet Me #0003' };
const aliasOf = (peer: string): string | null => ALIASES[peer] ?? null;

const NOW = 1_000_000;
const MENU = ['steak', 'hotcakes', 'apple_slices'];

const HELD = fakeCafeState({
    status: 'held',
    chef: { peer: 'w-bea', since: 1 },
    crew: ['w-bea'],
    settings: { name: 'Bea Bistro', menu: MENU, theme: 'check', open: 1 },
});

describe('the countdown (doc 75 §6.2)', () => {
    it('counts whole seconds up, never below zero', () => {
        expect(cafeSecondsLeft(NOW + 15_000, NOW)).toBe(15);
        expect(cafeSecondsLeft(NOW + 14_001, NOW)).toBe(15);
        expect(cafeSecondsLeft(NOW + 14_000, NOW)).toBe(14);
        expect(cafeSecondsLeft(NOW - 5, NOW)).toBe(0);
        expect(cafeSecondsLeft(undefined, NOW)).toBeNull();
        expect(cafeSecondsLeft(null, NOW)).toBeNull();
    });

    it('reads as m:ss', () => {
        expect(cafeClock(0)).toBe('0:00');
        expect(cafeClock(9)).toBe('0:09');
        expect(cafeClock(120)).toBe('2:00');
        expect(cafeClock(75.9)).toBe('1:15');
    });

    it('is spoken as it starts, at each minute and at 30, 10 and 5 seconds, never every second', () => {
        expect(cafeCountdownSpoken(null, 15)).toBe(true);
        const spokenAt: number[] = [];
        let prev: number | null = 15;
        for (let s = 14; s >= 0; s--) {
            if (cafeCountdownSpoken(prev, s)) spokenAt.push(s);
            prev = s;
        }
        expect(spokenAt).toEqual([10, 5]);
        // A tick that skipped a mark still says it once.
        expect(cafeCountdownSpoken(12, 9)).toBe(true);
        expect(cafeCountdownSpoken(121, 120)).toBe(true);
        expect(cafeCountdownSpoken(119, 118)).toBe(false);
        expect(cafeCountdownSpoken(31, 30)).toBe(true);
        // Time standing still, or going back (a fresh deadline), is not a mark.
        expect(cafeCountdownSpoken(10, 10)).toBe(false);
        expect(cafeCountdownSpoken(4, 15)).toBe(false);
    });
});

describe('the sign (doc 75 §2.1, §2.4)', () => {
    it("shows the head chef's name, and Spinda's own (translated) with nobody running it", () => {
        expect(cafeSignName(HELD)).toEqual({ name: 'Bea Bistro' });
        expect(cafeSignName(fakeCafeState())).toEqual({ defaultKey: 'story.restaurant.title.name' });
        expect(cafeSignName(fakeCafeState({ ...HELD, settings: { ...HELD.settings, name: CAFE_DEFAULT_SETTINGS.name } }))).toEqual({
            defaultKey: 'story.restaurant.title.name',
        });
    });

    it('says who runs it, by pseudonym, and when they are reconnecting', () => {
        expect(cafeChefLine(HELD, aliasOf)).toEqual({ key: 'story.zosma.cafe.sign.runBy', params: { name: 'Brave Bea #0001' } });
        expect(cafeChefLine({ ...HELD, status: 'grace' }, aliasOf).key).toBe('story.zosma.cafe.sign.reconnecting');
        expect(cafeChefLine(fakeCafeState(), aliasOf)).toEqual({ key: 'story.zosma.cafe.sign.vacant' });
        // A chef the roster has not named yet is never shown as a raw peer id.
        expect(cafeChefLine({ ...HELD, chef: { peer: 'w-zed', since: 1 } }, aliasOf).params).toEqual({ name: '…' });
    });

    it('is open only while held, by a chef who is here, with orders open', () => {
        expect(cafeIsServing(HELD)).toBe(true);
        expect(cafeOpenLine(HELD).key).toBe('story.zosma.cafe.sign.open');
        expect(cafeIsServing({ ...HELD, status: 'grace' })).toBe(false);
        expect(cafeIsServing({ ...HELD, settings: { ...HELD.settings, open: 0 } })).toBe(false);
        expect(cafeOpenLine(fakeCafeState()).key).toBe('story.zosma.cafe.sign.closed');
    });
});

describe('the hand-over line (doc 75 §2.2)', () => {
    it('counts the claim window down', () => {
        expect(cafeStatusLine(fakeCafeState({ status: 'claiming', claimUntil: NOW + 4_200 }), 'w-me', NOW, aliasOf)).toEqual({
            key: 'story.zosma.cafe.status.claiming',
            params: { s: 5 },
        });
    });

    it('tells the one offered that it is theirs, and everyone else whose it is', () => {
        const offering = fakeCafeState({ status: 'offering', offer: { peer: 'w-me', until: NOW + 15_000 }, waitlist: ['w-amy'] });
        expect(cafeStatusLine(offering, 'w-me', NOW, aliasOf)).toEqual({ key: 'story.zosma.cafe.status.offerYou', params: { s: 15 } });
        expect(cafeStatusLine(offering, 'w-amy', NOW, aliasOf)).toEqual({
            key: 'story.zosma.cafe.status.offering',
            params: { name: 'Quiet Me #0003', s: 15 },
        });
    });

    it('says the chef is reconnecting, and nothing while a chef simply runs it', () => {
        expect(cafeStatusLine({ ...HELD, status: 'grace' }, 'w-me', NOW, aliasOf)?.key).toBe('story.zosma.cafe.status.grace');
        expect(cafeStatusLine(HELD, 'w-me', NOW, aliasOf)).toBeNull();
        expect(cafeStatusLine(fakeCafeState(), 'w-me', NOW, aliasOf)?.key).toBe('story.zosma.cafe.status.vacant');
    });

    it('shows the tenure while someone waits, then last orders', () => {
        const tenured = {
            ...HELD,
            chef: { peer: 'w-bea', since: 1, tenureEndsAt: NOW + 300_000, lastOrdersAt: NOW + 180_000 },
        };
        expect(cafeTenureLine(tenured, NOW)).toEqual({ key: 'story.zosma.cafe.status.tenure', params: { time: '5:00' } });
        expect(cafeStatusLine(tenured, 'w-me', NOW + 200_000, aliasOf)).toEqual({
            key: 'story.zosma.cafe.status.lastOrders',
            params: { time: '1:40' },
        });
        expect(cafeTenureLine(HELD, NOW)).toBeNull();
    });

    it('puts this player in line by number', () => {
        const queue = fakeCafeState({ ...HELD, waitlist: ['w-amy', 'w-zed', 'w-me'] });
        expect(cafeWaitLine(queue, 'w-me')).toEqual({ key: 'story.zosma.cafe.wait.you', params: { n: 3, total: 3 } });
        expect(cafeWaitLine(queue, 'w-bea')).toEqual({ key: 'story.zosma.cafe.wait.count', params: { total: 3 } });
        expect(cafeWaitLine(HELD, 'w-me')).toBeNull();
    });
});

describe("a head chef's preset (doc 75 §2.4)", () => {
    const record = (patch: Partial<PmdRestaurantRecord> = {}): PmdRestaurantRecord => ({ ...emptyRestaurantRecord(), ...patch });
    const defaultName = (theme: string) => `default:${theme}`;

    it('offers the default theme always, and another only with both its pieces owned', () => {
        expect(ownedZosmaThemes(record())).toEqual(['classic']);
        expect(ownedZosmaThemes(record({ cosmetics: { owned: ['cloth_check'] } }))).toEqual(['classic', 'check']);
        expect(ownedZosmaThemes(record({ cosmetics: { owned: ['awning_mint'] } }))).toEqual(['classic']);
        expect(ownedZosmaThemes(record({ cosmetics: { owned: ['awning_mint', 'cloth_plain', 'awning_navy', 'cloth_berry'] } }))).toEqual([
            'classic',
            'mint',
            'navy',
        ]);
    });

    it('keeps a saved menu a service can still cook, else starts from the Open Kitchen', () => {
        const saved = ['oran_stew', 'dream_juice', 'steak', 'hotcakes'];
        expect(zosmaPresetMenu(record({ zosmaMenu: saved }))).toEqual(saved);
        // Wonder Parfait is tier 3: a level-0 café has it no longer.
        const fallback = zosmaPresetMenu(record({ zosmaMenu: ['steak', 'hotcakes', 'wonder_parfait'] }));
        expect(fallback).toEqual([...(getBlueprint(DEFAULT_BLUEPRINT_ID)?.defaultMenu ?? [])]);
        expect(fallback.length).toBeGreaterThanOrEqual(BALANCE.restaurantLobby.menuMin);
        expect(zosmaPresetMenu(record({ zosmaMenu: ['steak'] }))).toEqual(fallback);
    });

    it('puts up the player’s own name, menu and owned theme, keeping open as the café has it', () => {
        const settings = zosmaPresetSettings(
            record({ cafeName: 'Bolt Bistro', zosmaMenu: ['steak', 'oran_stew', 'dream_juice'], zosmaTheme: 'check', cosmetics: { owned: ['cloth_check'] } }),
            0,
            defaultName,
        );
        expect(settings).toEqual({ name: 'Bolt Bistro', menu: ['steak', 'oran_stew', 'dream_juice'], theme: 'check', open: 0 });
        expect(cafeSettingsProblem(settings)).toBeNull();
    });

    it("falls back piece by piece: a theme no longer owned, no name of one's own, a name too long for the sign", () => {
        const plain = zosmaPresetSettings(record({ zosmaTheme: 'navy' }), 1, defaultName);
        expect(plain.theme).toBe('classic');
        expect(plain.name).toBe('default:classic');
        expect(plain.open).toBe(1);
        expect(cafeSettingsProblem(plain)).toBeNull();
        const long = zosmaPresetSettings(record(), 0, () => 'x'.repeat(40));
        expect(long.name).toBe(CAFE_DEFAULT_SETTINGS.name);
        expect(cafeSettingsProblem(long)).toBeNull();
    });

    it('builds a valid preset for a café of any level', () => {
        for (const xp of BALANCE.restaurant.levelStars) {
            const settings = zosmaPresetSettings(record({ xp }), 0, defaultName);
            expect(cafeSettingsProblem(settings), `xp ${xp}`).toBeNull();
            expect(settings.menu.every(dish => RECIPES.some(row => row.id === dish))).toBe(true);
        }
    });
});
