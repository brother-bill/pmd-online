import { CAFE_DEFAULT_SETTINGS, type CafeSettings } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DEFAULT_BLUEPRINT_ID, getBlueprint } from '../../config/restaurant/blueprints';
import { ZOSMA_CAFE_DEFAULT_THEME, ZOSMA_CAFE_THEMES, zosmaThemePieces } from '../../config/zosma-cafe.config';
import { unlockedDishes } from '../economy/restaurant-records';
import type { PmdRestaurantRecord } from '../economy/restaurant-records';
import { ownsCafeCosmetic } from '../economy/restaurant-rewards';
import { cafeSettingsProblem, cafeWaitPlace, type CafeState } from './zosma-cafe';

/**
 * What the Zosma café's UI says (#4189, doc 75 §6.2), as i18n keys with
 * their params: the sign, the status line, the waitlist line and the
 * countdowns. Pure, so the counter dialog, the offer prompt and the
 * scene's sign all read the same words off the same state, and a spec can
 * hold every line without a component.
 *
 * Times are the relay's clock (epoch ms). `now` is the caller's best
 * estimate of it (`ServerClock`), so a countdown is whole seconds and never
 * below 0.
 */

/** One line of café text: a key and what fills it. */
export interface CafeLine {
    key: string;
    params?: Record<string, string | number>;
}

/** Whole seconds until `until` (rounded up), never below 0; `null` with no deadline. */
export function cafeSecondsLeft(until: number | null | undefined, now: number): number | null {
    if (until === null || until === undefined) return null;
    return Math.max(0, Math.ceil((until - now) / 1000));
}

/** `m:ss`, for a countdown a player reads. */
export function cafeClock(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The seconds left at which a countdown is said out loud (polite, never
 * every second): each whole minute, then 30, 10 and 5.
 */
const SPOKEN_MARKS = [30, 10, 5];

/**
 * Whether a countdown that went from `prev` to `next` seconds crossed a
 * mark worth announcing (`SPOKEN_MARKS`, or a whole minute). The first read
 * (`prev` null) always is: that is the countdown starting.
 */
export function cafeCountdownSpoken(prev: number | null, next: number): boolean {
    if (prev === null) return true;
    if (next >= prev) return false;
    for (let mark = next; mark < prev; mark++) {
        if (mark > 0 && (SPOKEN_MARKS.includes(mark) || mark % 60 === 0)) return true;
    }
    return false;
}

/**
 * Who a world peer is to a reader: a party-mate's team name, anyone else's
 * pseudonym, or a stand-in when the roster has not named them yet.
 */
export type CafeAliasOf = (peer: string) => string | null;

function nameOf(peer: string, aliasOf: CafeAliasOf): string {
    return aliasOf(peer) ?? '…';
}

/**
 * The café's name as its sign shows it: the head chef's, or Spinda's own
 * (translated by the caller from `defaultKey`) when nobody runs it or the
 * name is still the contract's untranslated default.
 */
export function cafeSignName(cafe: CafeState): { name: string } | { defaultKey: string } {
    if (cafe.chef === null || cafe.settings.name === CAFE_DEFAULT_SETTINGS.name) {
        return { defaultKey: ZOSMA_CAFE_THEMES[0].nameKey };
    }
    return { name: cafe.settings.name };
}

/** Who runs the café: "Run by …", "… is reconnecting" or "No head chef". */
export function cafeChefLine(cafe: CafeState, aliasOf: CafeAliasOf): CafeLine {
    if (cafe.chef === null) return { key: 'story.zosma.cafe.sign.vacant' };
    const name = nameOf(cafe.chef.peer, aliasOf);
    return cafe.status === 'grace'
        ? { key: 'story.zosma.cafe.sign.reconnecting', params: { name } }
        : { key: 'story.zosma.cafe.sign.runBy', params: { name } };
}

/** Whether visitors may order now: open, with its head chef here (doc 75 §2.5). */
export function cafeIsServing(cafe: CafeState): boolean {
    return cafe.status === 'held' && cafe.chef !== null && cafe.settings.open === 1;
}

export function cafeOpenLine(cafe: CafeState): CafeLine {
    return { key: cafeIsServing(cafe) ? 'story.zosma.cafe.sign.open' : 'story.zosma.cafe.sign.closed' };
}

/**
 * Where the café is in its hand-over, for everyone in the room: the claim
 * window's countdown, who it is offered to, last orders. `null` while a
 * head chef simply runs it.
 */
export function cafeStatusLine(cafe: CafeState, self: string, now: number, aliasOf: CafeAliasOf): CafeLine | null {
    switch (cafe.status) {
        case 'vacant':
            return { key: 'story.zosma.cafe.status.vacant' };
        case 'claiming':
            return { key: 'story.zosma.cafe.status.claiming', params: { s: cafeSecondsLeft(cafe.claimUntil, now) ?? 0 } };
        case 'offering': {
            const offer = cafe.offer;
            if (!offer) return { key: 'story.zosma.cafe.status.vacant' };
            const s = cafeSecondsLeft(offer.until, now) ?? 0;
            return offer.peer === self
                ? { key: 'story.zosma.cafe.status.offerYou', params: { s } }
                : { key: 'story.zosma.cafe.status.offering', params: { name: nameOf(offer.peer, aliasOf), s } };
        }
        case 'grace':
            return cafe.chef
                ? { key: 'story.zosma.cafe.status.grace', params: { name: nameOf(cafe.chef.peer, aliasOf) } }
                : { key: 'story.zosma.cafe.status.vacant' };
        case 'held':
            return cafeTenureLine(cafe, now);
    }
}

/**
 * The head chef's tenure, once the relay has set one (it does only while
 * someone waits, doc 75 §2.2): "Last orders: m:ss" once `lastOrdersAt` has
 * passed, "Tenure ends in m:ss" before that. `null` with no tenure.
 */
export function cafeTenureLine(cafe: CafeState, now: number): CafeLine | null {
    const chef = cafe.chef;
    if (cafe.status !== 'held' || !chef || chef.tenureEndsAt === undefined) return null;
    const time = cafeClock(cafeSecondsLeft(chef.tenureEndsAt, now) ?? 0);
    if (chef.lastOrdersAt !== undefined && now >= chef.lastOrdersAt) {
        return { key: 'story.zosma.cafe.status.lastOrders', params: { time } };
    }
    return { key: 'story.zosma.cafe.status.tenure', params: { time } };
}

/** "You're #3 of 5 in line", or how many wait, or `null` when nobody does. */
export function cafeWaitLine(cafe: CafeState, self: string): CafeLine | null {
    const total = cafe.waitlist.length;
    const place = cafeWaitPlace(cafe, self);
    if (place !== null) return { key: 'story.zosma.cafe.wait.you', params: { n: place, total } };
    return total > 0 ? { key: 'story.zosma.cafe.wait.count', params: { total } } : null;
}

/** The theme ids this save may pick: the default, and each theme whose pieces it owns. */
export function ownedZosmaThemes(record: PmdRestaurantRecord): string[] {
    return ZOSMA_CAFE_THEMES.filter(
        theme => theme.id === ZOSMA_CAFE_DEFAULT_THEME || zosmaThemePieces(theme).every(id => ownsCafeCosmetic(record, id)),
    ).map(theme => theme.id);
}

/**
 * The menu a head chef starts from: their saved Zosma menu when a service
 * could still cook it with what they have unlocked (an unlocked dish since
 * lost drops it), else the Open Kitchen's quick-start menu topped up from
 * their unlocked dishes to a service's size (doc 75 §2.4).
 */
export function zosmaPresetMenu(record: PmdRestaurantRecord): string[] {
    const unlocked = unlockedDishes(record);
    const { menuMin, menuMax } = BALANCE.restaurantLobby;
    const saved = record.zosmaMenu ?? [];
    if (saved.length >= menuMin && saved.length <= menuMax && saved.every(dish => unlocked.includes(dish))) {
        return [...saved];
    }
    const base = (getBlueprint(DEFAULT_BLUEPRINT_ID)?.defaultMenu ?? []).filter(dish => unlocked.includes(dish));
    const menu = [...new Set([...base, ...unlocked])];
    return menu.slice(0, Math.max(menuMin, Math.min(base.length, menuMax)));
}

/**
 * The settings a player sends on taking a café (doc 75 §2.4): their own
 * name (`cafeName`, or the theme's translated default from `defaultName`),
 * their menu and an owned theme, and `open` as the café has it. Every part
 * that fails `cafeSettingsProblem` falls back to the safe default, so the
 * result is always a frame the relay takes.
 */
export function zosmaPresetSettings(
    record: PmdRestaurantRecord,
    open: 0 | 1,
    defaultName: (themeId: string) => string,
): CafeSettings {
    const owned = ownedZosmaThemes(record);
    const theme = record.zosmaTheme !== undefined && owned.includes(record.zosmaTheme) ? record.zosmaTheme : ZOSMA_CAFE_DEFAULT_THEME;
    const menu = zosmaPresetMenu(record);
    const named: CafeSettings = { name: record.cafeName ?? defaultName(theme), menu, theme, open };
    if (cafeSettingsProblem(named) !== 'name') return named;
    return { ...named, name: CAFE_DEFAULT_SETTINGS.name };
}
