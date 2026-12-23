import { getDish } from '../../../../shared/config/cafe/recipes.config';
import { dayDishes } from '../../config/restaurant/days.config';
import { dayOf } from '../../lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import type { IngredientParam } from '../../lib/kitchen/ingredient-text';

/**
 * The day card and the HUD badge (doc 45 §13.2, §16.5), derived from the
 * machine's state — the day, its rule and what the team bought — so every
 * client shows the same card and the badge can never disagree with it.
 *
 * Text comes back as keys with params, like the HUD's: resolved at render
 * time, so a language switch re-translates an open card.
 */

export interface DayCardText {
    key: string;
    params?: Record<string, string | number | IngredientParam>;
}

export interface DayCardView {
    day: number;
    /** `story.restaurant.day.<n>.title` — "The Critic". */
    titleKey: string;
    /** One line of rule. */
    ruleKey: string;
    /** The badge's icon id (`DayDef.icon`) and the glyph it draws as. */
    icon: string;
    glyph: string;
    /**
     * The upgrade that answers today, when the team bought none of the ones
     * that do (§13.2) — null on a day nothing answers, or already answered.
     */
    tip: DayCardText | null;
    /** Extra facts the day fixes at its opening: the rationed ingredient, the off-menu dish. */
    notes: DayCardText[];
}

/**
 * The glyph each day's icon id draws as. Plain text rather than art, so the
 * badge is crisp at every size — and every one is paired with the day's name
 * in words, so the glyph is never the only signal (1.1.1).
 */
export const DAY_ICON_GLYPHS: Readonly<Record<string, string>> = {
    'day-open': '☀',
    'day-picky': '?',
    'day-outage': '⚡',
    'day-critic': '✎',
    'day-courses': '②',
    'day-rush': '»',
    'day-spills': '☂',
    'day-shortage': '▣',
    'day-off-menu': '✦',
    'day-grand': '★',
};

export function dayGlyph(icon: string): string {
    return DAY_ICON_GLYPHS[icon] ?? '★';
}

/** The card for the day the state is playing (or about to), or null outside a run. */
export function dayCardOf(state: KitchenState): DayCardView | null {
    const def = dayOf(state);
    const run = state.run;
    if (!def || !run) return null;
    const answers = def.answers ?? [];
    const bought = answers.some(id => state.appliances.includes(id));
    const tip: DayCardText | null =
        answers.length > 0 && !bought
            ? { key: 'story.restaurant.day.tip', params: { upgrade: `story.restaurant.upgrade.${answers[0]}.name` } }
            : null;
    const notes: DayCardText[] = [];
    // An early day orders from part of the menu only, or its own timed dishes:
    // say which dishes (`DayDef.orders`, `DayDef.dishes`).
    const ordered = dayDishes(def, state.menu);
    const sameAsMenu = ordered.length === state.menu.length && ordered.every(id => state.menu.includes(id));
    if (ordered.length > 0 && !sameAsMenu) {
        // One key per count (`orders1`…`orders4`), so each language joins the list its own way.
        const names = ordered.slice(0, ORDER_NOTE_PARAMS.length).map(id => getDish(id)?.nameKey ?? id);
        const params: Record<string, string> = {};
        names.forEach((name, i) => (params[ORDER_NOTE_PARAMS[i]] = name));
        notes.push({ key: `story.restaurant.daycard.orders${names.length}`, params });
    }
    const today = run.today;
    if (today?.short) {
        notes.push({ key: 'story.restaurant.day.shortage', params: { item: { ingredient: today.short } } });
    }
    if (today?.request) {
        notes.push({ key: 'story.restaurant.daycard.request', params: { dish: getDish(today.request)?.nameKey ?? today.request } });
    }
    return {
        day: run.day,
        titleKey: def.titleKey,
        ruleKey: def.ruleKey,
        icon: def.icon,
        glyph: dayGlyph(def.icon),
        tip,
        notes,
    };
}

/**
 * Params whose VALUE is itself a key (the upgrade's name, the dish's) —
 * resolved first, then handed to the line, so both halves re-translate.
 */
export const NESTED_PARAMS: readonly string[] = ['upgrade', 'dish', 'dish2', 'dish3', 'dish4'];

/** The params of the "today's orders" note, in order: a day caps its orders at four dishes at most. */
const ORDER_NOTE_PARAMS = ['dish', 'dish2', 'dish3', 'dish4'] as const;
