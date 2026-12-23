import type { KitchenGrid } from '../../../lib/kitchen/kitchen-grid';
import type { KitchenItem, KitchenState } from '../../../lib/kitchen/kitchen-machine';
import {
    burnOffsets,
    componentKey,
    cookMenu,
    griddleDish,
    griddleTakes,
    platedBand,
    vesselBand,
    vesselDoneAt,
    vesselStage,
    vesselTimer,
} from '../../../lib/kitchen/kitchen-machine';
import { getDish } from '../../../../../shared/config/cafe/recipes.config';
import { BALANCE } from '../../../../../shared/config/balance.config';
import {
    chopFits,
    cookTicks,
    ingredientKey,
    plateFits,
    timedDishIn,
    vesselFits,
    vesselsTaking,
} from '../../../lib/kitchen/kitchen-recipes';
import { chopNotches, chopStrokes } from '../../../lib/kitchen/kitchen-work';
import type { IngredientProcess } from '../../../../../shared/config/cafe/recipes.config';
import type { WorkMode } from '../../input/work/work-mode';

/**
 * What a station's prompt SAYS (doc 45 §16.3), Phaser-free: the view draws
 * it, `prompt-model.spec.ts` pins it.
 *
 * Every station shows its state and its next input as a glyph, not a
 * sentence — and only for the one station a press would hit (the outline's
 * `facingTarget`, inside the walk-up reach), so the screen is never a wall of
 * prompts:
 *
 * | Station | State | Prompt |
 * |---|---|---|
 * | board | a raw ingredient to chop | **↑↓**, the notch count, and the *work* glyph until the knife is gripped |
 * | board | empty, something to chop in hand | the *interact* glyph and "chop here" |
 * | board | food that needs no chop, in hand or on it | **!** and "no chop needed" (and *interact* to take it back off) |
 * | board | its food chopped | **✓**, *interact* and "chopped" |
 * | stove | empty | "empty pan" / "empty pot" — what it is, so a player knows where frying happens |
 * | stove | bare, on a menu with a timed dish | "stove: bring food" — a steak cooks straight on it (#4264 item 3) |
 * | stove | a fitting ingredient in hand | the *interact* glyph and "fry" / "boil" ("cook" for a steak onto a bare stove) |
 * | stove | an ingredient only another vessel takes | **!** and "needs a pan" / "needs a pot" / "needs the press" (R23); "needs a free stove" for a steak at a pot |
 * | stove | an ingredient that is not chopped yet | **!** and "chop it first" |
 * | stove | an ingredient no vessel takes | **!** and "no cooking needed" |
 * | stove | cooking | "cooking…" — wait for the ring's green done window |
 * | stove | done / warning | **✓** / **!**, the *interact* glyph and "take off" (hands free) or "plate up" (a plate in hand) |
 * | stove | a timed dish, raw | "cooking…" — the ring's three band arcs are ahead of the fill |
 * | stove | a timed dish in a band | **✓** (**!** in the last of well done), *interact* with a plate in hand, and the BAND's word: "rare", "medium", "well done" |
 * | stove | a timed dish in a band on the bare stove, hands free | **✓** / **!**, *interact*, "take off" and the band: it lifts off as the cooked dish (#6134) |
 * | stove | a timed dish cooking on the bare stove, hands free or a plate in hand | "cooking…" |
 * | stove | burnt food on the bare stove, hands free | *interact* and "take off": it lifts as it is, for the bin |
 * | counter / pass | a lifted dish in hand over a plate it fits, or a plate in hand over such a dish | *interact* and "plate up" (#6134) |
 * | rack | a lifted dish in hand, clean plates on the rack | *interact* and "plate up": it goes onto a fresh plate (#6134) |
 * | press | a bottle ready | **✓** and *interact* |
 * | sink | dirty plates | the *work* glyph and "hold" (or "toggle") |
 * | table | a group waving to order | **!** and *interact* |
 * | crate | — | *interact* and "take" with the ingredient's name, while the hands are free (owner 2026-11-13: say what is in it) |
 *
 * The stove's ring and the board's notches are drawn on EVERY station (they
 * are state, not prompts) — `stoveArcs` and `boardNotches` below.
 */

export type PromptVerb = 'interact' | 'work';

export interface StationPrompt {
    /** The input to press, as the player's own glyph. */
    verb: PromptVerb | null;
    /** The state mark beside it. */
    mark: '↑↓' | '✓' | '!' | null;
    /** A one-word qualifier (`story.restaurant.prompt.*`), e.g. "hold". */
    word: string | null;
    /** A timed dish's band, said as its own word (`story.restaurant.doneness.<band>`) after `word`. */
    band?: string;
    /**
     * A crate's ingredient (an item id): the prompt says "take Steak", the
     * name read like the ticket's steps (`ingredientNameText`).
     */
    item?: string;
    /** A board's strokes: done of need. */
    notches?: { done: number; need: number };
}

/** The stove's three arcs as fractions of one turn (§16.2): cooking fills, then done, then warning. */
export interface StoveArcs {
    /** Where done starts (the cooking arc is 0 → this). */
    done: number;
    /** Where the warning starts; = 1 when nothing burns (the assist is off). */
    warn: number;
    /** How far the vessel has got, 0…1. */
    at: number;
}

/**
 * A timed dish's ring (owner 2026-11-06): one turn split at each band's start
 * — raw, then the dish's three bands — and, when it can burn, the last band
 * runs to the turn's end, where it burns. `bands` are fractions of the turn;
 * `at` is how far it has got, and `band` the band it is in (-1 raw).
 */
export interface StoveBands {
    dish: string;
    bands: readonly [number, number, number];
    /** The turn's end burns it; false with the burn assist off (the ring then ends a band-width past well done). */
    burns: boolean;
    at: number;
    band: number;
}

/** A pot, pan or bare stove cooking a timed dish: its band ring. Null for any other vessel, an empty one, or a burnt one. */
export function stoveBands(state: Pick<KitchenState, 'items' | 'appliances' | 'assists'>, vessel: KitchenItem): StoveBands | null {
    if (vessel.burnt) return null;
    const timer = vesselTimer(state, vessel);
    if (!timer) return null;
    const { bands, burn } = timer.ticks;
    const total = burn ?? bands[2] + (bands[2] - bands[1]);
    return {
        dish: timer.dish,
        bands: [bands[0] / total, bands[1] / total, bands[2] / total],
        burns: burn !== null,
        at: Math.min(1, vessel.progress / total),
        band: vesselBand(state, vessel) ?? -1,
    };
}

/** A pot or pan's arcs; null when it is empty or burnt (smoke is the stations view's), or not a vessel. */
export function stoveArcs(state: Pick<KitchenState, 'items' | 'appliances' | 'assists'>, vessel: KitchenItem): StoveArcs | null {
    if ((vessel.kind !== 'pot' && vessel.kind !== 'pan') || vessel.burnt || (vessel.contents ?? []).length === 0) return null;
    const cook = vesselDoneAt(vessel, state);
    const window = burnOffsets(state, vessel.kind === 'pan' ? 'pan' : 'pot');
    if (!window) return { done: 1, warn: 1, at: Math.min(1, vessel.progress / Math.max(1, cook)) };
    const total = cook + window.burn;
    return {
        done: cook / total,
        warn: (cook + window.warn) / total,
        at: Math.min(1, vessel.progress / total),
    };
}

/** A board's notches: strokes done of the strokes this ingredient takes. Null when it is not a raw chop. */
export function boardNotches(
    state: Pick<KitchenState, 'appliances' | 'menu'>,
    item: KitchenItem | undefined,
): { done: number; need: number } | null {
    if (item?.kind !== 'ing' || !chopFits(state.menu, item.itemId ?? '', item.via ?? [])) return null;
    const need = chopStrokes(item.itemId ?? '', state.appliances);
    return { done: Math.min(need, chopNotches(item.progress)), need };
}

/**
 * The prompt over `cell` for chef `self`, or null for a station with nothing
 * to say. `gripping` is the local input's own knowledge (a grip is shown the
 * frame it is pressed, not a tick later).
 */
export function stationPrompt(
    state: KitchenState,
    grid: KitchenGrid,
    cell: number,
    self: number,
    mode: WorkMode,
    gripping: boolean,
): StationPrompt | null {
    const at = grid.stationAt[cell] ?? -1;
    const chef = state.chefs[self];
    if (at < 0 || !chef || state.phase === 'countdown' || state.phase === 'ended' || state.phase === 'over') {
        return null;
    }
    const station = grid.stations[at];
    const here = state.cells[at];
    if (!here) return null;
    const handsFree = chef.held < 0;
    switch (station.kind) {
        case 'board': {
            const top = state.items[here.holds[0]];
            const notches = boardNotches(state, top);
            if (!notches) return boardPrompt(state, top, handsFree ? undefined : state.items[chef.held]);
            if (here.worker >= 0 && here.worker !== self) return null;
            const engaged = gripping || chef.work === cell;
            if (mode === 'alternate') {
                return { verb: engaged ? null : 'work', mark: '↑↓', word: null, notches };
            }
            return { verb: 'work', mark: null, word: mode, notches };
        }
        case 'stove': {
            const held = handsFree ? undefined : state.items[chef.held];
            const top = state.items[here.holds[0]];
            if (!top) return bareStovePrompt(state, held);
            return griddleDish(top) !== null ? griddlePrompt(state, top, held) : stovePrompt(state, top, held);
        }
        case 'press':
            return handsFree && here.holds.length > 0 && here.progress >= cookTicks('press', here.holds.length)
                ? { verb: 'interact', mark: '✓', word: null }
                : null;
        case 'sink':
            return here.count > 0 && chef.work !== cell
                ? { verb: 'work', mark: null, word: mode === 'toggle' ? 'toggle' : 'hold' }
                : null;
        case 'table': {
            const waving = state.customers.some(g => g.table === at && g.phase === 'waiting');
            return waving ? { verb: 'interact', mark: '!', word: null } : null;
        }
        case 'crate':
            return handsFree && station.crate !== '' ? { verb: 'interact', mark: null, word: null, item: station.crate } : null;
        case 'counter':
        case 'pass':
            return handsFree ? null : counterPrompt(state, state.items[chef.held], state.items[here.holds[0]]);
        case 'rack':
            return handsFree ? null : rackPrompt(state, state.items[chef.held], here.count);
        default:
            return null;
    }
}

/**
 * A stove's prompt (R20: "I can't fry in a pan, or don't understand how
 * to"). A stove says what it is while it waits, what the ingredient in hand
 * would do there, that it is cooking, and — in the done window — how to get
 * it off: the ring alone was the only signal, and it needed the player to
 * already know the pan was the place to go.
 */
function stovePrompt(
    state: KitchenState,
    vessel: KitchenItem | undefined,
    held: KitchenItem | undefined,
): StationPrompt | null {
    if (!vessel || (vessel.kind !== 'pan' && vessel.kind !== 'pot')) return null;
    const stage = vesselStage(state, vessel);
    if (stage === 'burnt') return null;
    if (stage === 'done' || stage === 'warning') {
        const mark = stage === 'done' ? '✓' : '!';
        // A timed dish says which band it is in: that is what the ticket asks for.
        const timed = timedBand(state, vessel);
        const band = timed ? { band: timed } : {};
        if (!held) return { verb: 'interact', mark, word: 'take', ...band };
        return held.kind === 'plate' ? { verb: 'interact', mark, word: 'plate', ...band } : null;
    }
    if (held?.kind === 'ing') {
        const itemId = held.itemId ?? '';
        const via = held.via ?? [];
        const key = ingredientKey(itemId, via);
        const keys = [...(vessel.contents ?? []).map(id => contentKey(state, id)), key];
        const menu = cookMenu(state);
        if ((vessel.contents ?? []).length < BALANCE.restaurant.vesselCapacity && vesselFits(menu, vessel.kind, keys)) {
            return { verb: 'interact', mark: null, word: vessel.kind === 'pan' ? 'fry' : 'boil' };
        }
        // A steak at a pot: it wants a free stove (or an empty pan).
        if (vessel.kind === 'pot' && griddleTakes(state, held)) return { verb: null, mark: '!', word: 'needsStove' };
        return wrongStove(menu, vessel.kind, itemId, via, key);
    }
    if (held) return null;
    if (stage === 'cooking') return { verb: null, mark: null, word: 'cooking' };
    return { verb: null, mark: null, word: vessel.kind === 'pan' ? 'emptyPan' : 'emptyPot' };
}

/**
 * A bare stove (#4264 item 3): a timed dish cooks straight on it. With raw
 * steak or batter in hand it says "cook"; with nothing in hand, on a day
 * whose menu has a timed dish, what it is for. Anything else in hand —
 * a pot or pan going back is plain — says nothing.
 */
function bareStovePrompt(state: KitchenState, held: KitchenItem | undefined): StationPrompt | null {
    if (held?.kind === 'ing') return griddleTakes(state, held) ? { verb: 'interact', mark: null, word: 'cook' } : null;
    if (held) return null;
    return cookMenu(state).some(id => getDish(id)?.doneness !== undefined) ? { verb: null, mark: null, word: 'emptyStove' } : null;
}

/**
 * Food cooking straight on a stove. In a band, free hands lift it off as the
 * cooked dish and a plate in hand plates it (#6134, the owner's "✓ E take
 * off": every prompt names the key that does it). Burnt, free hands lift it
 * as it is, for the bin; the smoke says the rest, so no mark. Cooking, it
 * says so to free hands and to a plate waiting for it.
 */
function griddlePrompt(state: KitchenState, food: KitchenItem, held: KitchenItem | undefined): StationPrompt | null {
    const stage = vesselStage(state, food);
    if (stage === 'burnt') return held ? null : { verb: 'interact', mark: null, word: 'take' };
    if (stage === 'done' || stage === 'warning') {
        const mark = stage === 'done' ? '✓' : '!';
        const timed = timedBand(state, food);
        const band = timed ? { band: timed } : {};
        if (!held) return { verb: 'interact', mark, word: 'take', ...band };
        return held.kind === 'plate' ? { verb: 'interact', mark, word: 'plate', ...band } : null;
    }
    return !held || held.kind === 'plate' ? { verb: null, mark: null, word: 'cooking' } : null;
}

/**
 * A counter or pass where a press would plate a dish lifted off the griddle
 * (#6134): the dish in hand over a plate set down, or a plate in hand over
 * the dish set down. The machine's own test (`plateFits` on today's menu),
 * so the prompt shows only where the press works.
 */
function counterPrompt(state: KitchenState, held: KitchenItem, top: KitchenItem | undefined): StationPrompt | null {
    if (!top) return null;
    const plate = held.kind === 'mix' && top.kind === 'plate' ? top : held.kind === 'plate' && top.kind === 'mix' ? held : null;
    if (!plate) return null;
    const dish = plate === top ? held : top;
    const keys = [...(plate.contents ?? []).map(id => componentKey(state, id)), componentKey(state, dish.id)];
    return plateFits(cookMenu(state), keys) ? { verb: 'interact', mark: null, word: 'plate' } : null;
}

/** The plate rack with a lifted dish in hand (#6134): a press puts it on a fresh plate, while there is a clean one. */
function rackPrompt(state: KitchenState, held: KitchenItem, plates: number): StationPrompt | null {
    if (held.kind !== 'mix' || plates <= 0) return null;
    return plateFits(cookMenu(state), [componentKey(state, held.id)]) ? { verb: 'interact', mark: null, word: 'plate' } : null;
}

/**
 * Food in hand at a stove that will not take it (R23, the owner's playtest:
 * "got the berry, but there was no pan that worked"). Say the FIRST missing
 * step: the vessel it goes in as it is now (a raw berry a pot stews AND a
 * salad chops is at a stove to cook), else the chop it still needs, else
 * that it is not cooked at all. The right vessel refusing — full, or
 * holding something it will not mix with — is not a wrong stove: nothing.
 */
function wrongStove(
    menu: readonly string[],
    vessel: 'pot' | 'pan',
    itemId: string,
    via: readonly IngredientProcess[],
    key: string,
): StationPrompt | null {
    const wants = vesselsTaking(menu, key);
    if (wants.includes(vessel)) return null;
    if (wants.includes('pan')) return { verb: null, mark: '!', word: 'needsPan' };
    if (wants.includes('pot')) return { verb: null, mark: '!', word: 'needsPot' };
    if (wants.includes('press')) return { verb: null, mark: '!', word: 'needsPress' };
    if (chopFits(menu, itemId, via)) return { verb: null, mark: '!', word: 'chopFirst' };
    return { verb: null, mark: '!', word: 'noCook' };
}

/**
 * A board with nothing left to chop on it, or an empty one (R23: "not sure
 * how to chop something"). Chopping itself — the notches — is the caller's.
 */
function boardPrompt(
    state: KitchenState,
    top: KitchenItem | undefined,
    held: KitchenItem | undefined,
): StationPrompt | null {
    if (top) {
        // Take it back with free hands: done, or never needed the knife.
        if (top.kind !== 'ing' || held) return null;
        return (top.via ?? []).includes('chop')
            ? { verb: 'interact', mark: '✓', word: 'chopDone' }
            : { verb: 'interact', mark: '!', word: 'noChop' };
    }
    if (held?.kind !== 'ing') return null;
    return chopFits(cookMenu(state), held.itemId ?? '', held.via ?? [])
        ? { verb: 'interact', mark: null, word: 'chopHere' }
        : { verb: null, mark: '!', word: 'noChop' };
}

/** The doneness word key of the band a vessel's timed dish is in now, if it is in one. */
function timedBand(state: KitchenState, vessel: KitchenItem): string | undefined {
    const timer = vesselTimer(state, vessel);
    const band = vesselBand(state, vessel);
    const words = timer ? getDish(timer.dish)?.doneness : undefined;
    return words && band !== null && band >= 0 && band <= 2 ? (words as readonly string[])[band] : undefined;
}

/** A plate holding a timed dish: its band's word key, for a held plate's label. */
export function platedBandWord(state: KitchenState, plate: KitchenItem): string | undefined {
    const band = platedBand(state, plate);
    if (band === undefined) return undefined;
    for (const id of plate.contents ?? []) {
        const mix = state.items[id];
        if (mix?.kind !== 'mix') continue;
        const keys = (mix.contents ?? []).map(inner => contentKey(state, inner));
        const words = timedDishIn(mix.vessel ?? 'pan', keys)?.doneness;
        if (words) return words[band];
    }
    return undefined;
}

/** An ingredient already in a vessel, as the recipe graph names it. */
function contentKey(state: KitchenState, id: number): string {
    const item = state.items[id];
    return ingredientKey(item?.itemId ?? '', item?.via ?? []);
}
