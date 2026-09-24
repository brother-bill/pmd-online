import { getDish } from '../../../shared/config/recipes.config';
import { getBlueprint } from '../../../shared/config/restaurant/blueprints';
import type { DayModifierKind } from '../../../shared/config/restaurant/days.config';
import { getItemDef } from '../../../shared/config/item-registry';
import { menuIngredients } from '../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenLayout } from '../../../shared/lib/kitchen/kitchen-layout';
import { owned, validateLayout } from '../../../shared/lib/kitchen/kitchen-layout';
import type { KitchenState } from '../../../shared/lib/kitchen/kitchen-machine';
import { modOf, shortageItem } from '../../../shared/lib/kitchen/kitchen-modifiers';
import type { KitchenHostInput } from '../../../shared/lib/kitchen/kitchen-protocol';
import {
    UPGRADE_IDS,
    lostLimit,
    runDay,
    upgradeMax,
    upgradePrice,
    upgradeRow,
} from '../../../shared/lib/kitchen/kitchen-run';
import { BALANCE } from '../../../shared/config/balance.config';
import { radioTitleKey } from '../../scenes/restaurant/radio/radio-track';

/**
 * The planning screen (doc 45 §13.3, R11) as pure functions of the machine's
 * state — the six tabs' rows, and the one host input each panel action is.
 *
 * Nothing here decides anything the reducer does not decide again: a row
 * greyed out here ("the till is short", "a menu holds five") is the same
 * rule `stepKitchen` applies to the host input, read ahead of time so the
 * button can say why instead of doing nothing. That is also what keeps the
 * panel honest on a guest's screen — every row is derived from the frame
 * that just landed, so a guest's panel mirrors the host's by construction.
 */

export type PlanningTab = 'ledger' | 'tomorrow' | 'upgrades' | 'layout' | 'menu' | 'radio';

export const PLANNING_TABS: readonly PlanningTab[] = ['ledger', 'tomorrow', 'upgrades', 'layout', 'menu', 'radio'];

/** Literal keys, so `validate:story-keys` sees every tab's label. */
export const PLANNING_TAB_KEYS: Readonly<Record<PlanningTab, string>> = {
    ledger: 'story.restaurant.planning.tab.ledger',
    tomorrow: 'story.restaurant.planning.tab.tomorrow',
    upgrades: 'story.restaurant.planning.tab.upgrades',
    layout: 'story.restaurant.planning.tab.layout',
    menu: 'story.restaurant.planning.tab.menu',
    radio: 'story.restaurant.planning.tab.radio',
};

/** What the panel can ask the host to do. Each is exactly one host input. */
export type PlanningAction =
    | { kind: 'buy'; u: string }
    | { kind: 'menu'; add?: string; drop?: string }
    | { kind: 'radio'; at: number }
    | { kind: 'sign'; name: string }
    | { kind: 'layout'; layout: KitchenLayout }
    | { kind: 'open' }
    | { kind: 'retire' };

/**
 * The host input a panel action becomes. *Open the doors* carries the roster
 * that sits now — the chefs in the room (seat changes between days ride the
 * table protocol, §13.3, and land here as a different `chefs`).
 */
export function hostInputFor(action: PlanningAction, state: KitchenState): KitchenHostInput {
    switch (action.kind) {
        case 'buy':
            return { kind: 'buy', u: action.u };
        case 'menu': {
            const input: KitchenHostInput = { kind: 'menu' };
            if (action.add !== undefined) input.add = action.add;
            if (action.drop !== undefined) input.drop = action.drop;
            return input;
        }
        case 'radio':
            return { kind: 'radio', at: action.at };
        case 'sign':
            return { kind: 'sign', name: action.name };
        case 'layout':
            return { kind: 'layout', rows: [...action.layout.rows], vessels: { ...action.layout.vessels } };
        case 'open':
            return { kind: 'open', roster: state.chefs.map(chef => ({ peer: chef.peer, species: chef.species })) };
        case 'retire':
            return { kind: 'retire' };
    }
}

// ─── Ledger ───

export interface LedgerRow {
    day: number;
    titleKey: string;
    takings: number;
    served: number;
    lost: number;
    limit: number;
    stars: number;
    /** This day ended the run (0★ or the lost limit). */
    lostDay: boolean;
}

export interface LedgerView {
    rows: LedgerRow[];
    till: number;
    /** Takings over every day played. */
    total: number;
    /** The day planning is for, and how many a run has. */
    next: number;
    days: number;
}

export function ledgerView(state: KitchenState): LedgerView | null {
    const run = state.run;
    if (!run) return null;
    const rows = run.ledger.map(row => ({
        day: row.day,
        titleKey: runDay({ day: row.day, seed: run.seed, remix: run.remix }).titleKey,
        takings: row.takings,
        served: row.served,
        lost: row.lost,
        limit: row.limit,
        stars: row.stars,
        lostDay: row.stars === 0 || row.lost >= row.limit,
    }));
    return {
        rows,
        till: run.till,
        total: rows.reduce((sum, row) => sum + row.takings, 0),
        next: run.day,
        days: BALANCE.restaurant.run.days,
    };
}

// ─── Tomorrow ───

export interface TomorrowView {
    day: number;
    titleKey: string;
    ruleKey: string;
    icon: string;
    mods: DayModifierKind[];
    /** Service length, seconds. */
    seconds: number;
    /** Customers the team may lose before the day is lost, at today's roster. */
    limit: number;
    /** Upgrades that answer the day, and whether the run already owns each. */
    answers: { id: string; nameKey: string; owned: boolean }[];
    /** Short Supply names its crate a day ahead (§14 day 8) — '' on any other day. */
    shortage: string;
    /** The mop is half price because tomorrow brings puddles. */
    mopDiscount: boolean;
}

export function tomorrowView(state: KitchenState): TomorrowView | null {
    const run = state.run;
    if (!run) return null;
    const def = runDay(run);
    const blueprint = getBlueprint(state.blueprintId);
    // The machine's own rule (`openDay`), so the card says what the day will do.
    const seconds = Math.max(
        BALANCE.restaurant.serviceSecondsFloor,
        Math.min(
            BALANCE.restaurant.serviceSecondsMax,
            def.serviceSeconds ?? blueprint?.service.seconds ?? BALANCE.restaurant.serviceSeconds,
        ),
    );
    const short = modOf(def, 'shortage') ? shortageItem(run.seed, run.day, state.menu) : '';
    return {
        day: run.day,
        titleKey: def.titleKey,
        ruleKey: def.ruleKey,
        icon: def.icon,
        mods: def.mods.map(mod => mod.kind),
        seconds,
        limit: lostLimit(state.chefs.length),
        answers: (def.answers ?? []).map(id => ({
            id,
            nameKey: upgradeNameKey(id),
            owned: owned(state.appliances, id) > 0,
        })),
        shortage: short ? (getItemDef(short)?.name ?? short) : '',
        mopDiscount: !!modOf(def, 'spills'),
    };
}

// ─── Upgrades ───

export type ShopStatus = 'buy' | 'owned' | 'short' | 'locked';

export interface ShopRow {
    id: string;
    nameKey: string;
    descKey: string;
    price: number;
    /** How many the run owns, and may own. */
    owned: number;
    max: number;
    /** Café level the row unlocks at (§15.1). */
    level: number;
    status: ShopStatus;
    /** Tomorrow's card names this one as an answer. */
    suggested: boolean;
}

export function upgradeNameKey(id: string): string {
    return `story.restaurant.upgrade.${id}.name`;
}

export function upgradeDescKey(id: string): string {
    return `story.restaurant.upgrade.${id}.desc`;
}

/**
 * The shop: every upgrade the café's level has unlocked, cheapest first,
 * with the reason each one cannot be bought right now. Rows above the level
 * are listed LAST and locked, so a player can see what levelling brings.
 */
export function shopRows(state: KitchenState, cafeLevel: number): ShopRow[] {
    const run = state.run;
    if (!run) return [];
    const tomorrow = runDay(run);
    const answers = new Set(tomorrow.answers ?? []);
    const rows = UPGRADE_IDS.map((id): ShopRow => {
        const row = upgradeRow(id)!;
        const have = owned(state.appliances, id);
        const max = upgradeMax(id);
        const price = upgradePrice(id, tomorrow);
        const status: ShopStatus =
            row.level > cafeLevel ? 'locked' : have >= max ? 'owned' : run.till < price ? 'short' : 'buy';
        return {
            id,
            nameKey: upgradeNameKey(id),
            descKey: upgradeDescKey(id),
            price,
            owned: have,
            max,
            level: row.level,
            status,
            suggested: answers.has(id),
        };
    });
    const rank = (row: ShopRow) => (row.status === 'locked' ? 1 : 0);
    return rows.sort((a, b) => rank(a) - rank(b) || a.price - b.price || a.id.localeCompare(b.id));
}

// ─── Menu ───

export type MenuRefusal = 'spent' | 'full' | 'last' | 'layout' | 'locked';

/** Literal keys, so `validate:story-keys` sees every reason. */
export const MENU_REFUSAL_KEYS: Readonly<Record<MenuRefusal, string>> = {
    spent: 'story.restaurant.planning.menu.refusal.spent',
    full: 'story.restaurant.planning.menu.refusal.full',
    last: 'story.restaurant.planning.menu.refusal.last',
    layout: 'story.restaurant.planning.menu.refusal.layout',
    locked: 'story.restaurant.planning.menu.refusal.locked',
};

export interface MenuRow {
    id: string;
    nameKey: string;
    tier: number;
    /** Ingredients, for the row's second line. */
    ingredients: string[];
}

export interface MenuView {
    /** On the menu now. */
    current: MenuRow[];
    /** The café's other unlocked dishes. */
    candidates: MenuRow[];
    max: number;
    /** The one change this planning phase has been made. */
    spent: boolean;
}

export function menuView(state: KitchenState): MenuView | null {
    const run = state.run;
    if (!run) return null;
    const row = (id: string): MenuRow => {
        const dish = getDish(id);
        return {
            id,
            nameKey: dish?.nameKey ?? id,
            tier: dish?.tier ?? 0,
            ingredients: menuIngredients([id]).map(item => getItemDef(item)?.name ?? item),
        };
    };
    const pool = run.dishes.length > 0 ? run.dishes : [];
    return {
        current: state.menu.map(row),
        candidates: pool.filter(id => !state.menu.includes(id) && getDish(id)).map(row),
        max: BALANCE.restaurant.run.menuMax,
        spent: run.menuDone,
    };
}

/**
 * Why a menu change would be refused — the reducer's `changeMenu` rules, in
 * its order — or null when it would land.
 */
export function menuRefusal(state: KitchenState, add?: string, drop?: string): MenuRefusal | null {
    const run = state.run;
    if (!run || run.menuDone) return 'spent';
    let menu = [...state.menu];
    if (drop !== undefined) menu = menu.filter(id => id !== drop);
    if (add !== undefined) {
        if (!getDish(add) || (run.dishes.length > 0 && !run.dishes.includes(add))) return 'locked';
        menu.push(add);
    }
    if (menu.length < 1) return 'last';
    if (menu.length > BALANCE.restaurant.run.menuMax) return 'full';
    const blueprint = getBlueprint(state.blueprintId);
    if (!blueprint || !state.layout) return 'layout';
    return validateLayout(blueprint, state.layout, menu, state.appliances).ok ? null : 'layout';
}

// ─── Radio ───

export interface RadioRow {
    at: number;
    titleKey: string;
    /** 0 is "today's track" — the day's own song, whichever it is. */
    today: boolean;
}

export function radioRows(state: KitchenState): RadioRow[] {
    const radio = state.radio;
    if (!radio) return [];
    return [
        { at: 0, titleKey: 'story.restaurant.planning.radio.today', today: true },
        ...radio.playlist.map((track, i) => ({ at: i + 1, titleKey: radioTitleKey(track), today: false })),
    ];
}
