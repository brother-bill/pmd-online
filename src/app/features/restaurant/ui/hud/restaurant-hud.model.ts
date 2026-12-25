import { BALANCE } from '../../../../shared/config/balance.config';
import { dishIngredients, dishTexture, getDish, isCookedStep, isTimedDish } from '../../../../shared/config/cafe/recipes.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { CAFE_UI_PATH } from '../../config/restaurant/cafe-furniture';
import type { DishDef, IngredientStep } from '../../../../shared/config/cafe/recipes.config';
import { dayOf, isCooked, isHeatHolder, patienceStage, vesselTimer } from '../../lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState } from '../../lib/kitchen/kitchen-machine';
import { dishKeys, groupIngredients, ingredientKey, sameMultiset, vesselKey } from '../../lib/kitchen/kitchen-recipes';
import type { IngredientParam } from '../../lib/kitchen/ingredient-text';
import { lostLimit, upgradeRow } from '../../lib/kitchen/kitchen-run';
import { DONENESS_ICONS, donenessCss } from '../../config/restaurant/doneness-look';

/**
 * What the café's HUD reads (doc 45 §4.5), derived from the machine's state
 * and nothing else — so the HUD on every client shows the same kitchen, and
 * a HUD that is wrong is a derivation that is wrong, testable without a DOM.
 *
 * Text comes back as KEYS with params, like the combat log's `LogLine`: the
 * component resolves them at render time, so a language switch mid-service
 * re-translates the rail instead of freezing it.
 */

/** What the scene hands the HUD each applied tick. */
export interface RestaurantHudFeed {
    state: KitchenState;
    /** The local chef's index in the roster, -1 for a spectator. */
    self: number;
    /** `KitchenGrid.tables` — station index → table number (index + 1). */
    tables: readonly number[];
    /** Peer id → display name; the local chef is "You" whatever this says. */
    names: Readonly<Record<string, string>>;
    /** The host's chef index (solo: 0), or -1 when the host is not seated. */
    host: number;
    /** Spinda's tutorial shift: the rail explains itself a little more. */
    tutorial?: boolean;
    /**
     * This client is only watching (doc 45 §3.6): a spectator — walked in
     * mid-service, or reloaded — or its chef parked after dropping out past
     * the grace. Either way it cooks again when the doors next open.
     */
    watching?: 'spectator' | 'parked';
    /** The solo pause is there to open (§12): the HUD shows its menu button. */
    pausable?: boolean;
    /** A party's link to the host (doc 45 §3.4) — the sync chip. Absent solo. */
    sync?: HudSyncFeed;
}

/** What the session says about the link: the chip's inputs (doc 39 §2.12). */
export interface HudSyncFeed {
    /** An intent was given up on, or a resync is in flight. */
    trouble: boolean;
    /** Hash mismatches this service (each one resynced from a snapshot). */
    desyncs: number;
    /** Median press → applied round trip, ms; null until one came back. */
    rttMs: number | null;
}

export interface HudText {
    key: string;
    params?: Record<string, string | number | IngredientParam>;
}

export interface HudClock {
    /** `m:ss` left in the service; the 3-2-1 during the countdown. */
    text: string;
    phase: 'countdown' | 'service' | 'lastOrders' | 'ended' | 'other';
    /** Under a minute — the clock reads urgent (with words, never colour alone). */
    urgent: boolean;
    /** Whole seconds left, for the accessible name. */
    seconds: number;
}

export interface HudTicketStep {
    /** An ingredient as the dish wants it: "Chopped Sitrus Berry", "2× Oran Berry". */
    label: HudText;
    /** Something in the kitchen already is this step (§16.3's tick). */
    done: boolean;
    /** The ingredient's picture (a CDN path), null for one with none; `count` of them. */
    icon: string | null;
    count: number;
    chopped: boolean;
}

/**
 * A station a dish passes through, in order (R23): crate → board → the
 * vessel → plate → the table. The names are the stations' own world labels
 * (`story.restaurant.station.tag.*`), so the card says "Pan" and so does the
 * stove the pan is on. A timed dish's cooking stage is `stove`: it cooks
 * straight on one (#4264 item 3), and the card says "Stove".
 */
export type HudStage = 'crate' | 'board' | 'pot' | 'pan' | 'stove' | 'press' | 'plate' | 'table';

export interface HudChainStep {
    stage: HudStage;
    label: HudText;
    /** Reached somewhere in the kitchen / the one to do now / after that. */
    state: 'done' | 'next' | 'todo';
}

/** A timed dish's ticket: the band the customer asked for, as a word AND an icon (owner 2026-11-06). */
export interface HudDoneness {
    /** "Rare", "Medium", "Well done" — `story.restaurant.doneness.<band>`. */
    word: HudText;
    /** 0–2: which band, for the icon's shape (`DONENESS_ICONS`). */
    band: number;
    /** The band's colour on the pan and the ring (`DONENESS_LOOKS`), as CSS. */
    colour: string;
    /** The icon's 16×16 path: a different shape per band, so it reads without its colour. */
    icon: string;
}

export interface HudTicket {
    id: number;
    table: number;
    dish: HudText;
    /** The dish's picture, a CDN path (`hudDishIcon`); null for a dish with none. */
    icon: string | null;
    /** A timed dish: the doneness ordered. Absent for any other dish. */
    done?: HudDoneness;
    /** What goes in it. */
    steps: HudTicketStep[];
    /** Where it goes, with the next undone station marked (R23). */
    chain: HudChainStep[];
    /** The `next` stage's label, for the ticket's accessible name. */
    next: HudText;
    /** 0–100, the bar's length. */
    patience: number;
    seconds: number;
    /** 0 content, 1 impatient, 2 cross — a face and a word, not a colour (§6.3). */
    stage: 0 | 1 | 2;
    critic: boolean;
}

export interface HudChefChip {
    index: number;
    name: string;
    self: boolean;
    host: boolean;
    parked: boolean;
    held: HudText | null;
    /** What they hold, as a picture (a CDN path, `hudHeldIcon`); null for empty hands. */
    heldIcon: string | null;
}

/**
 * The café HUD's pixel icons (the approved concept's `hud_icon_*`, and the
 * three the art build drew to finish the set), by the station they stand for.
 */
export const HUD_STAGE_ICONS: Readonly<Record<HudStage, string>> = {
    crate: `${CAFE_UI_PATH}/hud_icon_crate.png`,
    board: `${CAFE_UI_PATH}/hud_icon_knife.png`,
    pot: `${CAFE_UI_PATH}/hud_icon_pot.png`,
    pan: `${CAFE_UI_PATH}/hud_icon_pan.png`,
    // No stove icon was drawn; the flame is the heat the dish cooks on.
    stove: `${CAFE_UI_PATH}/hud_icon_flame.png`,
    press: `${CAFE_UI_PATH}/hud_icon_press.png`,
    plate: `${CAFE_UI_PATH}/hud_icon_plate.png`,
    table: `${CAFE_UI_PATH}/hud_icon_table.png`,
};

/** A dish's picture: its `Dish_*` item art, or for a dish the kitchen paints (steak, hotcakes) the art build's own. */
export function hudDishIcon(dish: DishDef): string {
    const texture = dishTexture(dish);
    return texture ? `item/${texture}.png` : `${CAFE_UI_PATH}/dish_${dish.id}.png`;
}

/** What a chef holds, as a picture: the ingredient's item art, a vessel or plate icon, or the dish it has become. */
export function hudHeldIcon(state: KitchenState, id: number): string | null {
    const item = state.items[id];
    if (!item) return null;
    switch (item.kind) {
        case 'ing': {
            const texture = getItemDef(item.itemId ?? '')?.texture;
            return texture ? `item/${texture}.png` : null;
        }
        case 'dirty':
            return `${CAFE_UI_PATH}/plate_dirty.png`;
        case 'plate':
            return HUD_STAGE_ICONS.plate;
        case 'pot':
            return HUD_STAGE_ICONS.pot;
        case 'pan':
            return `${CAFE_UI_PATH}/vessel_pan.png`;
        default:
            return null;
    }
}

/** Run upgrades whose effect has no room fixture, kept visible in the service chip row. */
export function hudUpgrades(state: KitchenState): HudText[] {
    return [...new Set(state.appliances)]
        .filter(id => upgradeRow(id)?.hud === true)
        .map(id => ({ key: `story.restaurant.upgrade.${id}.name` }));
}

export interface HudScore {
    takings: number;
    tips: number;
    /** `×1.3` — the multiplier the next serve earns. */
    combo: string;
    served: number;
}

/** The run's day and the lost-customer count against its limit (§13.1). */
export interface HudRun {
    day: number;
    lost: number;
    limit: number;
    /** One loss from losing the day. */
    danger: boolean;
    /** The day's title key ("The Critic"); R15's badge carries its rule. */
    title: string;
}

const HZ = BALANCE.restaurant.tickHz;

function mss(seconds: number): string {
    const s = Math.max(0, seconds);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function hudClock(state: KitchenState): HudClock {
    if (state.phase === 'countdown') {
        const seconds = Math.max(1, Math.ceil((state.clock.start - state.tick) / HZ));
        return { text: String(seconds), phase: 'countdown', urgent: false, seconds };
    }
    const seconds = Math.max(0, Math.ceil((state.clock.end - state.tick) / HZ));
    const phase = state.phase === 'service' || state.phase === 'lastOrders' || state.phase === 'ended'
        ? state.phase
        : 'other';
    return { text: mss(seconds), phase, urgent: phase !== 'ended' && seconds <= 60, seconds };
}

export function hudScore(state: KitchenState): HudScore {
    const combo = Math.max(10, state.score.combo);
    return {
        takings: state.score.takings,
        tips: state.score.tips,
        combo: `×${Math.floor(combo / 10)}.${combo % 10}`,
        served: state.score.served,
    };
}

export function hudRun(state: KitchenState): HudRun | null {
    const run = state.run;
    if (!run) return null;
    const limit = lostLimit(state.chefs.length);
    return {
        day: run.day,
        lost: state.score.lost,
        limit,
        danger: state.score.lost >= limit - 1,
        title: dayOf(state)?.titleKey ?? '',
    };
}

/** A tick for each ingredient the dish wants, grouped: two Oran Berries are one "2×" step. */
function ingredientSteps(state: KitchenState, dish: DishDef): HudTicketStep[] {
    return groupIngredients(dishIngredients(dish)).map(({ step, count }) => {
        const item: IngredientParam = count > 1 ? { ingredient: step.item, count } : { ingredient: step.item };
        const texture = getItemDef(step.item)?.texture;
        return {
            label: { key: `story.restaurant.hud.step.${step.via.includes('chop') ? 'chopped' : 'raw'}`, params: { item } },
            done: countOf(state, step.item, step.via) >= count,
            icon: texture ? `item/${texture}.png` : null,
            count,
            chopped: step.via.includes('chop'),
        };
    });
}

/** Ingredient tokens of `itemId` that have been through at least `via` — wherever they are now. */
function countOf(state: KitchenState, itemId: string, via: readonly string[]): number {
    let n = 0;
    for (const item of Object.values(state.items)) {
        if (item.kind === 'ing' && item.itemId === itemId && via.every((step, i) => item.via?.[i] === step)) n += 1;
    }
    return n;
}

/** The stations a dish passes through (§2.4's derived step graph), in order. */
export function dishChain(dish: DishDef): HudStage[] {
    const out: HudStage[] = ['crate'];
    if (dishIngredients(dish).some(step => step.via.includes('chop'))) out.push('board');
    for (const component of dish.components) {
        if (!isCookedStep(component)) continue;
        const stage: HudStage = isTimedDish(dish) ? 'stove' : component.vessel;
        if (!out.includes(stage)) out.push(stage);
    }
    if (dish.served === 'plate') out.push('plate');
    out.push('table');
    return out;
}

/**
 * Has the kitchen got this dish as far as `stage`? Like the ingredient
 * ticks, "somewhere in the kitchen" — a Sitrus already frying counts for
 * every Sizzle on the rail, which is also where the next one would come from.
 */
function stageReached(state: KitchenState, dish: DishDef, stage: HudStage): boolean {
    const wanted = dishIngredients(dish);
    const items = Object.values(state.items);
    switch (stage) {
        case 'crate':
            return wanted.every(step => countOf(state, step.item, []) >= wanted.filter(w => w.item === step.item).length);
        case 'board':
            // The chopping covers only part of a stew: its raw berries still have to be out of the crates.
            return stageReached(state, dish, 'crate') && wanted.every(
                step => !step.via.includes('chop') || countOf(state, step.item, step.via) >= wanted.filter(w => sameStep(w, step)).length,
            );
        case 'pot':
        case 'pan':
        case 'press': {
            const component = dish.components.find(c => isCookedStep(c) && c.vessel === stage);
            if (!component || !isCookedStep(component)) return false;
            const keys = component.of.map(step => ingredientKey(step.item, step.via));
            return items.some(item => {
                const done = (item.kind === stage && isCooked(item, state)) || ((item.kind === 'mix' || item.kind === 'bottle') && item.vessel === stage);
                return done && sameMultiset(contentKeys(state, item), keys);
            });
        }
        case 'stove': {
            // A timed dish: cooked into a band wherever it is cooking, or already off the heat.
            const component = dish.components.find(isCookedStep);
            if (!component || !isCookedStep(component)) return false;
            const keys = component.of.map(step => ingredientKey(step.item, step.via));
            return items.some(item =>
                item.kind === 'mix'
                    ? item.vessel === component.vessel && sameMultiset(contentKeys(state, item), keys)
                    : isHeatHolder(item) && isCooked(item, state) && vesselTimer(state, item)?.dish === dish.id,
            );
        }
        case 'plate': {
            const keys = dishKeys(dish);
            return items.some(item => item.kind === 'plate' && sameMultiset(contentKeys(state, item), keys));
        }
        case 'table':
            // Served is the end of the ticket: it leaves the rail.
            return false;
    }
}

const sameStep = (a: IngredientStep, b: IngredientStep) => ingredientKey(a.item, a.via) === ingredientKey(b.item, b.via);

/** A plate's or vessel's contents as the recipe graph names them. */
function contentKeys(state: KitchenState, item: KitchenItem): string[] {
    return (item.contents ?? []).map(id => {
        const inner = state.items[id];
        if (!inner) return '';
        if ((inner.kind === 'mix' || inner.kind === 'bottle') && inner.vessel) return vesselKey(inner.vessel, contentKeys(state, inner));
        return ingredientKey(inner.itemId ?? '', inner.via ?? []);
    });
}

/**
 * The ticket's chain (R23, the owner's playtest: "got the berry, but there
 * was no pan that worked"): every station the dish passes through, and the
 * first one past the furthest the kitchen has reached marked as NEXT. Past
 * the furthest, not the first unreached: a pan of Sitrus already frying
 * means the board is behind it, whatever happened to the board since.
 */
export function ticketChain(state: KitchenState, dish: DishDef): HudChainStep[] {
    const stages = dishChain(dish);
    let furthest = -1;
    stages.forEach((stage, i) => {
        if (stageReached(state, dish, stage)) furthest = i;
    });
    return stages.map((stage, i) => ({
        stage,
        label: stage === 'crate' ? crateLabel(state, dish) : { key: `story.restaurant.station.tag.${stage}` },
        state: i <= furthest ? 'done' : i === furthest + 1 ? 'next' : 'todo',
    }));
}

/**
 * The crate step's word (owner playtest 2026-11-13: "it would be nice if
 * with Crate text, it said what the contents were"): "Crate: Steak", naming
 * the first ingredient the kitchen still has to fetch for the dish — the
 * word on that crate's front, which glows while the order waits on it
 * (`stations/crate-calls.ts`). Plain "Crate" once everything is out.
 */
function crateLabel(state: KitchenState, dish: DishDef): HudText {
    const wanted = dishIngredients(dish);
    const missing = wanted.find(step => countOf(state, step.item, []) < wanted.filter(w => w.item === step.item).length);
    return missing
        ? { key: 'story.restaurant.station.crateOf', params: { item: { ingredient: missing.item } } }
        : { key: 'story.restaurant.station.tag.crate' };
}

/** The order rail (§4.5): every open order, oldest first. */
export function hudTickets(state: KitchenState, tables: readonly number[]): HudTicket[] {
    const groups = new Map(state.customers.map(group => [group.id, group]));
    return state.orders
        .filter(order => !order.served)
        .flatMap(order => {
            const group = groups.get(order.group);
            if (!group || group.angry || group.phase === 'leaving' || group.phase === 'eating') return [];
            const dish = getDish(order.dish);
            const left = group.patienceMax > 0 ? group.patience / group.patienceMax : 1;
            const chain = dish ? ticketChain(state, dish) : [];
            const words = dish?.doneness;
            const band = order.done;
            const done: HudDoneness | undefined =
                words && band !== undefined && words[band]
                    ? {
                          word: { key: `story.restaurant.doneness.${words[band]}` },
                          band,
                          colour: donenessCss(order.dish, band),
                          icon: DONENESS_ICONS[band],
                      }
                    : undefined;
            return [
                {
                    id: order.id,
                    table: tables.indexOf(order.table) + 1,
                    dish: { key: dish?.nameKey ?? order.dish },
                    icon: dish ? hudDishIcon(dish) : null,
                    ...(done ? { done } : {}),
                    steps: dish ? ingredientSteps(state, dish) : [],
                    chain,
                    next: chain.find(step => step.state === 'next')?.label ?? { key: 'story.restaurant.station.tag.table' },
                    patience: Math.round(Math.max(0, Math.min(1, left)) * 100),
                    seconds: Math.ceil(Math.max(0, group.patience) / HZ),
                    stage: patienceStage(group),
                    critic: group.critic === true,
                },
            ];
        })
        .sort((a, b) => a.id - b.id);
}

/** What the rail has for its slips, and what a slip of each kind takes with its gap, in design px. */
export interface RailSizes {
    readonly rail: number;
    readonly whole: number;
    readonly short: number;
}

/** Before the rail has measured itself (`restaurant-hud.component.ts`): the 1080p design box at the normal text size. */
export const RAIL_SIZES: RailSizes = { rail: 772, whole: 346, short: 102 };

/** The gap between two slips on the rail, design px. */
export const RAIL_GAP = 8;

/** The "+N" at the rail's foot with its gap, at the largest text, design px. */
const RAIL_MORE = 44;

/** What the rail draws: which orders get their whole slip, and how many of the rest have a line. */
export interface RailPlan {
    readonly whole: ReadonlySet<number>;
    /** Orders drawn, oldest first; the ones past them are the "+N" at the foot. */
    readonly shown: number;
}

/**
 * Every open order is on the rail: a third one used to fall off its end
 * unseen (2026-12-25), so past what fits, the later ones are one line each.
 * The critic's slip is whole first, then the oldest. Folded, all of them are
 * one line. Where even the lines do not all fit (a small column, the largest
 * text), "+N" at its foot counts the rest.
 */
export function railPlan(tickets: readonly HudTicket[], sizes: RailSizes, folded = false): RailPlan {
    const n = tickets.length;
    const lines = Math.max(1, Math.floor((sizes.rail + RAIL_GAP) / sizes.short));
    if (n > lines) return { whole: new Set(), shown: Math.max(1, Math.floor((sizes.rail + RAIL_GAP - RAIL_MORE) / sizes.short)) };
    if (folded) return { whole: new Set(), shown: n };
    const room = Math.floor((sizes.rail + RAIL_GAP - n * sizes.short) / Math.max(1, sizes.whole - sizes.short));
    const first = [...tickets.filter(ticket => ticket.critic), ...tickets.filter(ticket => !ticket.critic)];
    return { whole: new Set(first.slice(0, Math.max(0, room)).map(ticket => ticket.id)), shown: n };
}

function heldText(state: KitchenState, id: number): HudText | null {
    const item = state.items[id];
    if (!item) return null;
    switch (item.kind) {
        case 'ing': {
            const name: IngredientParam = { ingredient: item.itemId ?? '' };
            return item.via?.includes('chop')
                ? { key: 'story.restaurant.hud.step.chopped', params: { item: name } }
                : { key: 'story.restaurant.hud.step.raw', params: { item: name } };
        }
        case 'dirty':
            return { key: 'story.restaurant.hud.held.dirty', params: { count: item.count ?? 1 } };
        case 'plate':
        case 'pot':
        case 'pan':
            return item.burnt
                ? { key: 'story.restaurant.hud.held.burnt' }
                : { key: `story.restaurant.hud.held.${item.kind}`, params: { count: item.contents?.length ?? 0 } };
        default:
            return { key: `story.restaurant.hud.held.${item.kind}` };
    }
}

export function hudChefs(feed: RestaurantHudFeed): HudChefChip[] {
    return feed.state.chefs.map((chef, index) => ({
        index,
        name: feed.names[chef.peer] ?? `#${index + 1}`,
        self: index === feed.self,
        host: index === feed.host,
        parked: chef.parked,
        held: chef.held >= 0 ? heldText(feed.state, chef.held) : null,
        heldIcon: chef.held >= 0 ? hudHeldIcon(feed.state, chef.held) : null,
    }));
}

/**
 * The watching banner (§3.6): what this client is doing instead of cooking,
 * and when that ends — in a run, the next planning's *Open the doors*; in
 * the run's last day or a one-day service, never, so it says only what is.
 */
export function hudWatching(feed: RestaurantHudFeed): HudText | null {
    if (!feed.watching) return null;
    const run = feed.state.run;
    const later = run?.status === 'on' && run.day < BALANCE.restaurant.run.days;
    return { key: `story.restaurant.hud.watching.${feed.watching}${later ? 'Next' : ''}` };
}

/**
 * The sync chip (doc 39 §2.12, doc 45 §3.4): the round trip while the link is
 * healthy, "Resyncing" while it is not, and the desync count once there has
 * been one. Null solo — there is nobody to be out of step with.
 */
export function hudSync(feed: RestaurantHudFeed): { text: HudText; desyncs: HudText | null; trouble: boolean } | null {
    const sync = feed.sync;
    if (!sync) return null;
    const text: HudText = sync.trouble
        ? { key: 'story.restaurant.hud.syncing' }
        : sync.rttMs === null
          ? { key: 'story.restaurant.hud.synced' }
          : { key: 'story.restaurant.hud.syncRtt', params: { ms: sync.rttMs } };
    const desyncs = sync.desyncs > 0 ? { key: 'story.restaurant.hud.desyncs', params: { count: sync.desyncs } } : null;
    return { text, desyncs, trouble: sync.trouble };
}
