import {
    ACCESSORY_FIT_RULES,
    ACCESSORY_FIT_SLOTS,
    DEFAULT_ACCESSORY_SLOT_FIT,
    isDefaultAccessorySlotFit,
    normalizeAccessorySlotFit,
    type AccessoryFit,
    type AccessoryFitLayer,
    type AccessoryFitSlot,
    type AccessorySlotFit,
} from '@singularity/pmd-contracts';
import { selectAccessories } from '../../config/accessories.config';

/**
 * The wardrobe's Adjust controls as pure steps over a DRAFT nudge (parent
 * #7316): one pixel a press, one rotation step a press, the next layer, the
 * words for a slot's nudge, and what choosing a piece does to the draft.
 *
 * Every limit and step is read from `ACCESSORY_FIT_RULES` (pmd-contracts
 * `accessory-fit.ts`), never copied: the owner changes them there. A step
 * past a limit is refused (`changed: false`), so the dialog can say so
 * instead of moving nothing in silence.
 *
 * `x` is as seen from the front (the `down` facing draws it as stored), so
 * "right" is +x and "up" is -y (positive y is down).
 */

/** One press on the nudge pad. */
export type NudgeDirection = 'up' | 'down' | 'left' | 'right';

/** A step's result: the slot's nudge after it, and whether the press moved anything. */
export interface FitStep {
    readonly fit: AccessorySlotFit;
    readonly changed: boolean;
}

/** The nudge `slot` has in `draft`: the default when the draft has none. */
export function slotFitOf(draft: AccessoryFit, slot: AccessoryFitSlot): AccessorySlotFit {
    return draft[slot] ?? DEFAULT_ACCESSORY_SLOT_FIT;
}

/** `draft` with `slot` set to `fit` (normalized); a default nudge leaves the slot out. */
export function withSlotFit(draft: AccessoryFit, slot: AccessoryFitSlot, fit: Partial<AccessorySlotFit>): AccessoryFit {
    const next: AccessoryFit = { ...draft };
    const normalized = normalizeAccessorySlotFit(fit);
    if (isDefaultAccessorySlotFit(normalized)) delete next[slot];
    else next[slot] = normalized;
    return next;
}

function sameFit(a: AccessorySlotFit, b: AccessorySlotFit): boolean {
    return a.x === b.x && a.y === b.y && a.rotation === b.rotation && a.layer === b.layer;
}

function step(from: AccessorySlotFit, to: Partial<AccessorySlotFit>): FitStep {
    const fit = normalizeAccessorySlotFit({ ...from, ...to });
    return { fit, changed: !sameFit(fit, normalizeAccessorySlotFit(from)) };
}

/** One pad press: a step of `ACCESSORY_FIT_RULES.x` / `.y`, clamped to its range. */
export function nudgeStep(fit: AccessorySlotFit, direction: NudgeDirection): FitStep {
    const { x, y } = ACCESSORY_FIT_RULES;
    switch (direction) {
        case 'left':
            return step(fit, { x: fit.x - x.step });
        case 'right':
            return step(fit, { x: fit.x + x.step });
        case 'up':
            return step(fit, { y: fit.y - y.step });
        case 'down':
            return step(fit, { y: fit.y + y.step });
    }
}

/** One rotate press: clockwise (1) or counter-clockwise (-1) by `ACCESSORY_FIT_RULES.rotation.step`, clamped. */
export function rotateStep(fit: AccessorySlotFit, turn: 1 | -1): FitStep {
    return step(fit, { rotation: fit.rotation + turn * ACCESSORY_FIT_RULES.rotation.step });
}

/** The layer after `layer` in `ACCESSORY_FIT_RULES.layers`, wrapping (`-1`: the one before). */
export function nextLayer(layer: AccessoryFitLayer, by: 1 | -1 = 1): AccessoryFitLayer {
    const layers = ACCESSORY_FIT_RULES.layers;
    const at = Math.max(0, layers.indexOf(layer));
    return layers[(at + by + layers.length) % layers.length];
}

/** The fit slots something is worn in, in the wardrobe's order (`ACCESSORY_FIT_RULES.slots`). */
export function wornFitSlots(ids: readonly string[]): AccessoryFitSlot[] {
    const worn = new Set<string>(selectAccessories(ids).map(def => def.slot));
    return ACCESSORY_FIT_SLOTS.filter(slot => worn.has(slot));
}

/**
 * The draft after a piece is chosen in `slot` (`id` '' is the slot's "none"
 * row). A swap to another piece keeps the slot's nudge; emptying the slot
 * clears it, so the next piece worn there starts on its own seat. The same
 * rule `formatAccessoryLook` applies on save.
 */
export function fitAfterChoice(draft: AccessoryFit, slot: string, id: string): AccessoryFit {
    if (id) return draft;
    if (!(ACCESSORY_FIT_SLOTS as readonly string[]).includes(slot)) return draft;
    const next: AccessoryFit = { ...draft };
    delete next[slot as AccessoryFitSlot];
    return next;
}

/** Where a held layer puts the piece, in a nudge's words. */
const LAYER_PLACE_KEYS: Readonly<Record<Exclude<AccessoryFitLayer, 'auto'>, string>> = {
    front: 'story.wardrobe.adjust.layer_front',
    behind: 'story.wardrobe.adjust.layer_behind',
};

/** Translate a key with params (the dialog's `TranslationService.instant`). */
export type FitTranslate = (key: string, params?: Record<string, unknown>) => string;

/**
 * A slot's nudge in words, never by position alone: "2 px right, 1 px up,
 * turned 10° right, in front", or "On its usual seat" for no nudge. Keys under
 * `story.wardrobe.adjust.*`; the parts join with that pack's own separator.
 */
export function describeSlotFit(fit: AccessorySlotFit, t: FitTranslate): string {
    const n = normalizeAccessorySlotFit(fit);
    const parts: string[] = [];
    if (n.x !== 0) parts.push(t(n.x > 0 ? 'story.wardrobe.adjust.x_right' : 'story.wardrobe.adjust.x_left', { n: Math.abs(n.x) }));
    if (n.y !== 0) parts.push(t(n.y > 0 ? 'story.wardrobe.adjust.y_down' : 'story.wardrobe.adjust.y_up', { n: Math.abs(n.y) }));
    if (n.rotation !== 0) {
        parts.push(t(n.rotation > 0 ? 'story.wardrobe.adjust.turn_right' : 'story.wardrobe.adjust.turn_left', { n: Math.abs(n.rotation) }));
    }
    if (n.layer !== 'auto') parts.push(t(LAYER_PLACE_KEYS[n.layer]));
    if (parts.length === 0) return t('story.wardrobe.adjust.default');
    return parts.reduce((first, second) => t('story.wardrobe.adjust.join', { first, second }));
}
