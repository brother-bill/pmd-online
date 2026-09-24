import { BALANCE } from '../../../../config/balance.config';
import { getItemDef } from '../../../../config/item-registry';
import { getDish, isCookedStep } from '../../../../config/recipes.config';
import type { DishComponent } from '../../../../config/recipes.config';
import { dayOf, patienceStage } from '../../../../lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState } from '../../../../lib/kitchen/kitchen-machine';
import { lostLimit } from '../../../../lib/kitchen/kitchen-run';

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
    params?: Record<string, string | number>;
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
    /** Short label — an ingredient, or the vessel it cooks in. */
    label: HudText;
    /** Something in the kitchen already is this step (§16.3's tick). */
    done: boolean;
}

export interface HudTicket {
    id: number;
    table: number;
    dish: HudText;
    steps: HudTicketStep[];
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

const sameVia = (a: readonly string[] | undefined, b: readonly string[]) =>
    (a ?? []).length === b.length && b.every((step, i) => a?.[i] === step);

/** Does some item anywhere in the kitchen already satisfy this step? */
function stepDone(state: KitchenState, step: DishComponent): boolean {
    const items = Object.values(state.items);
    if (!isCookedStep(step)) {
        return items.some(item => item.kind === 'ing' && item.itemId === step.item && sameVia(item.via, step.via));
    }
    const holds = (item: KitchenItem) => {
        const inside = (item.contents ?? []).map(id => state.items[id]).filter(Boolean);
        return step.of.every(want => inside.some(have => have.itemId === want.item));
    };
    return items.some(item => {
        if (step.vessel === 'press') return item.kind === 'bottle' && holds(item);
        return (item.kind === step.vessel || item.kind === 'mix') && item.progress > 0 && !item.burnt && holds(item);
    });
}

function stepLabel(step: DishComponent): HudText {
    if (isCookedStep(step)) return { key: `story.restaurant.hud.step.${step.vessel}` };
    const name = getItemDef(step.item)?.name ?? step.item;
    return step.via.includes('chop')
        ? { key: 'story.restaurant.hud.step.chopped', params: { item: name } }
        : { key: 'story.restaurant.hud.step.raw', params: { item: name } };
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
            return [
                {
                    id: order.id,
                    table: tables.indexOf(order.table) + 1,
                    dish: { key: dish?.nameKey ?? order.dish },
                    steps: (dish?.components ?? []).map(step => ({
                        label: stepLabel(step),
                        done: stepDone(state, step),
                    })),
                    patience: Math.round(Math.max(0, Math.min(1, left)) * 100),
                    seconds: Math.ceil(Math.max(0, group.patience) / HZ),
                    stage: patienceStage(group),
                    critic: group.critic === true,
                },
            ];
        })
        .sort((a, b) => a.id - b.id);
}

function heldText(state: KitchenState, id: number): HudText | null {
    const item = state.items[id];
    if (!item) return null;
    switch (item.kind) {
        case 'ing': {
            const name = getItemDef(item.itemId ?? '')?.name ?? item.itemId ?? '';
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
