import type { KitchenGrid } from '../../../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenItem, KitchenState } from '../../../../../shared/lib/kitchen/kitchen-machine';
import { burnOffsets, vesselDoneAt, vesselStage } from '../../../../../shared/lib/kitchen/kitchen-machine';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { chopFits, cookTicks, ingredientKey, vesselFits } from '../../../../../shared/lib/kitchen/kitchen-recipes';
import { chopNotches, chopStrokes } from '../../../../../shared/lib/kitchen/kitchen-work';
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
 * | stove | empty | "empty pan" / "empty pot" — what it is, so a player knows where frying happens |
 * | stove | a fitting ingredient in hand | the *interact* glyph and "fry" / "boil" |
 * | stove | an ingredient that is not chopped yet | **!** and "chop it first" |
 * | stove | cooking | "cooking…" — wait for the ring's green done window |
 * | stove | done / warning | **✓** / **!**, the *interact* glyph and "take off" (hands free) or "plate up" (a plate in hand) |
 * | press | a bottle ready | **✓** and *interact* |
 * | sink | dirty plates | the *work* glyph and "hold" (or "toggle") |
 * | table | a group waving to order | **!** and *interact* |
 * | crate | — | *interact* while the hands are free (its ingredient is drawn already) |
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

/** A pot or pan's arcs; null when it is empty or burnt (smoke is the stations view's). */
export function stoveArcs(state: Pick<KitchenState, 'appliances' | 'assists'>, vessel: KitchenItem): StoveArcs | null {
    if (vessel.burnt || (vessel.contents ?? []).length === 0) return null;
    const cook = vesselDoneAt(vessel);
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
            const notches = boardNotches(state, state.items[here.holds[0]]);
            if (!notches || (here.worker >= 0 && here.worker !== self)) return null;
            const engaged = gripping || chef.work === cell;
            if (mode === 'alternate') {
                return { verb: engaged ? null : 'work', mark: '↑↓', word: null, notches };
            }
            return { verb: 'work', mark: null, word: mode, notches };
        }
        case 'stove':
            return stovePrompt(state, state.items[here.holds[0]], handsFree ? undefined : state.items[chef.held]);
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
            return handsFree && station.crate !== '' ? { verb: 'interact', mark: null, word: null } : null;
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
        if (!held) return { verb: 'interact', mark, word: 'take' };
        return held.kind === 'plate' ? { verb: 'interact', mark, word: 'plate' } : null;
    }
    if (held?.kind === 'ing') {
        const itemId = held.itemId ?? '';
        const via = held.via ?? [];
        const keys = [...(vessel.contents ?? []).map(id => contentKey(state, id)), ingredientKey(itemId, via)];
        if ((vessel.contents ?? []).length < BALANCE.restaurant.vesselCapacity && vesselFits(state.menu, vessel.kind, keys)) {
            return { verb: 'interact', mark: null, word: vessel.kind === 'pan' ? 'fry' : 'boil' };
        }
        if (chopFits(state.menu, itemId, via)) return { verb: null, mark: '!', word: 'chopFirst' };
        return null;
    }
    if (held) return null;
    if (stage === 'cooking') return { verb: null, mark: null, word: 'cooking' };
    return { verb: null, mark: null, word: vessel.kind === 'pan' ? 'emptyPan' : 'emptyPot' };
}

/** An ingredient already in a vessel, as the recipe graph names it. */
function contentKey(state: KitchenState, id: number): string {
    const item = state.items[id];
    return ingredientKey(item?.itemId ?? '', item?.via ?? []);
}
