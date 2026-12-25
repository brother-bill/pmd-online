import { getItemDef, type ItemCategoryId } from '../../config/item-registry';
import { bagFace } from '../../lib/items/item-target';
import { moveRowFacts, type MoveRowFacts } from '../move-row/move-row-label';

/**
 * An item's category as a word (doc 85 §4: the item box says it under the
 * name). Spelled out key by key, so the story-key validator sees each one
 * and `tsc` fails a category added to `ItemCategoryId` without a word here.
 */
export const ITEM_CATEGORY_WORD_KEYS: Readonly<Record<ItemCategoryId, string>> = {
    food: 'story.bag.category.food',
    berry: 'story.bag.category.berry',
    seed: 'story.bag.category.seed',
    orb: 'story.bag.category.orb',
    drink: 'story.bag.category.drink',
    held: 'story.bag.category.held',
    tm: 'story.bag.category.tm',
    throwable: 'story.bag.category.throwable',
    key: 'story.bag.category.key',
    box: 'story.bag.category.box',
    furniture: 'story.bag.category.furniture',
    material: 'story.bag.category.material',
    tool: 'story.bag.category.tool',
    egg: 'story.bag.category.egg',
    exclusive: 'story.bag.category.exclusive',
};

/** The category word's key for an item id, or null for an id the registry does not know. */
export function itemCategoryWordKey(itemId: string): string | null {
    const def = getItemDef(itemId);
    return def ? ITEM_CATEGORY_WORD_KEYS[def.category] : null;
}

/** What a TM row and its box show about the move: its name, type, category and power. */
export interface BagTmFacts extends MoveRowFacts {
    /** The move the disc teaches, registry English. */
    readonly move: string;
}

/**
 * The move a disc teaches, with its type, category and power, or null for
 * anything that is not a TM. Read off the bag face (`bagFace`), so a
 * lookalike says what its counterpart says, as the target picker does.
 */
export function bagTmFacts(itemId: string): BagTmFacts | null {
    const def = getItemDef(itemId);
    if (!def) return null;
    const face = bagFace(def);
    if (face.effect.kind !== 'teach-move') return null;
    const move = face.effect.move;
    return { move, ...moveRowFacts(move) };
}

/** The keys a bag row and its box add, beside `story.bag.*`. */
export const BAG_ROW_KEYS = {
    /** The Sticky marker's word (the row's old 🔒 word). */
    sticky: 'story.bag.sticky.marker',
    /** The town Use marker's word. */
    town: 'story.bag.row.town',
    /** What the row's accessible name adds where the town marker shows. */
    townAria: 'story.bag.row.town_aria',
    /** A held item's holder, on its row and in the row's accessible name. */
    heldBy: 'story.bag.row.held_by',
} as const;

/** A screen's translate call. */
export type BagRowTranslate = (key: string, params?: Record<string, unknown>) => string;

/** What a bag row adds to its host's own accessible name. */
export interface BagRowLabelExtras {
    /** A TM's move type, registry English, said after the host's words. */
    readonly tmType?: string | null;
    /** The town Use marker shows: "usable in town" goes last. */
    readonly townUse?: boolean;
    /** How many go to a stack in the bag, in words (`bagLimitNote`), where the row draws it. */
    readonly limit?: string | null;
}

/**
 * A bag row's accessible name (doc 85 §4): the host's own words
 * (`itemAriaLabel`: "Oran Berry, 3", plus stuck and the quick slot), then
 * a TM's type, "10 a stack", then "usable in town" where the marker shows. The row's
 * button carries it as its `aria-label`, so it says in words everything the
 * sprite, the badge and the markers draw.
 */
export function bagRowAriaLabel(base: string, extras: BagRowLabelExtras, t: BagRowTranslate): string {
    const words = [base];
    if (extras.tmType) words.push(extras.tmType);
    if (extras.limit) words.push(extras.limit);
    if (extras.townUse) words.push(t(BAG_ROW_KEYS.townAria));
    return words.join(', ');
}

/** A learner line's translate call: its params are names and counts. */
export type LearnerLineTranslate = (key: string, params?: Record<string, string | number>) => string;

/** How many names a learner line spells out before it says "and N more". */
export const TM_LEARNERS_NAMED = 5;

/** Who a disc is for, by name, each list in the order the line should say it. */
export interface TmLearnerNames {
    /** Compatible, and not knowing it yet. */
    readonly can: readonly string[];
    /** Already know it. */
    readonly knows: readonly string[];
}

/**
 * The names in a learner line: the first `TM_LEARNERS_NAMED`, joined with
 * the pack's separator, then "and N more" for the rest.
 */
export function learnerNamesLine(names: readonly string[], t: LearnerLineTranslate): string {
    const shown = names.slice(0, TM_LEARNERS_NAMED);
    const joined = shown.join(t('story.shop.tm-learners.separator'));
    const more = names.length - shown.length;
    return more > 0 ? t('story.shop.tm-learners.and-more', { names: joined, more }) : joined;
}

/**
 * The line about who can learn a disc ("Can learn it: Pikachu, Eevee."),
 * with who already knows it after: the purple counter's Buy panel and the
 * item box say it in the same words. `undefined` is the learnsets still
 * being read.
 */
export function tmLearnersSentence(learners: TmLearnerNames | undefined, t: LearnerLineTranslate): string {
    if (!learners) return t('story.shop.tm-learners.checking');
    const { can, knows } = learners;
    const parts: string[] = [];
    if (can.length > 0) {
        parts.push(t('story.shop.tm-learners.can', { names: learnerNamesLine(can, t) }));
    } else {
        parts.push(t(knows.length > 0 ? 'story.shop.tm-learners.none-other' : 'story.shop.tm-learners.none'));
    }
    if (knows.length > 0) {
        parts.push(t('story.shop.tm-learners.knows', { names: learnerNamesLine(knows, t) }));
    }
    return parts.join(' ');
}
