import {
    ACCESSORY_FIT_FACINGS,
    ACCESSORY_FIT_REACH,
    ACCESSORY_FIT_RULES,
    ACCESSORY_FIT_SLOTS,
    DEFAULT_ACCESSORY_SLOT_FIT,
    accessoryFitForFacing,
    isDefaultAccessorySlotFit,
    normalizeAccessorySlotFit,
    type AccessoryFit,
    type AccessoryFitFacing,
    type AccessoryFitLayer,
    type AccessoryFitReach,
    type AccessoryFitSlot,
    type AccessoryNudge,
    type AccessorySlotFit,
} from '@singularity/pmd-contracts';
import { selectAccessories } from '../../config/accessories.config';
import { BALANCE } from '../../config/balance.config';
import { clamp, clamp01 } from '../util/clamp';

/**
 * The wardrobe's Adjust controls as pure steps over a DRAFT nudge (parent
 * #7316): one pixel a press, one rotation step a press, the next layer, the
 * words for a slot's nudge, and what choosing a piece does to the draft.
 *
 * How far a piece may go is the sprite's own frame (`accessoryReach`), handed
 * in by the dialog. Every step, and the turn's limit, is read from
 * `ACCESSORY_FIT_RULES` (pmd-contracts `accessory-fit.ts`), never copied: the
 * owner changes them there. A step past a limit is refused (`changed:
 * false`), so the dialog can say so instead of moving nothing in silence.
 *
 * A step works on ONE nudge: the slot's "all directions" one or one
 * facing's own (`FitTarget`, `nudgeAt`, `withNudgeAt`). Of an "all
 * directions" nudge `x` is as seen from the front (the `down` facing draws it
 * as stored); of a facing's own it is as drawn there. Either way, on the
 * picture the player is looking at, "right" is +x and "up" is -y (positive y
 * is down).
 */

/** One press on the nudge pad. */
export type NudgeDirection = 'up' | 'down' | 'left' | 'right';

/** A step's result: the slot's nudge after it, and whether the press moved anything. */
export interface FitStep {
    readonly fit: AccessoryNudge;
    readonly changed: boolean;
}

/** What an adjustment acts on: every direction with no nudge of its own, or one direction. */
export type FitTarget = 'all' | AccessoryFitFacing;

/** How far `slot`'s piece may go in one facing; undefined until the sprite's frame is known. */
export type ReachOf = (slot: AccessoryFitSlot, facing: AccessoryFitFacing) => AccessoryFitReach | undefined;

/** The facing whose frame limits `target`: All directions is stored, and shown, as seen from the front. */
export function facingOf(target: FitTarget): AccessoryFitFacing {
    return target === 'all' ? 'down' : target;
}

/**
 * The limit an edit of `nudge` works to: `known`, or ±6 and ±8 before the
 * sprite's frame is. Those then stretch to where the nudge already is, so a
 * saved nudge further out is never pulled in by a frame that is not there.
 */
export function reachAround(known: AccessoryFitReach | undefined, nudge: AccessoryNudge): AccessoryFitReach {
    if (known) return known;
    const { x, y } = ACCESSORY_FIT_RULES;
    return {
        x: { ...x, min: Math.min(x.min, nudge.x), max: Math.max(x.max, nudge.x) },
        y: { ...y, min: Math.min(y.min, nudge.y), max: Math.max(y.max, nudge.y) },
    };
}

/** `nudge` where its sprite draws it: inside `reach`, or as it is while that is unknown. */
export function nudgeWithin(nudge: AccessoryNudge, reach: AccessoryFitReach | undefined): AccessoryNudge {
    const { x, y, rotation, layer } = normalizeAccessorySlotFit(nudge, reach ?? ACCESSORY_FIT_REACH);
    return { x, y, rotation, layer };
}

/** `fit` as it is saved: every nudge inside its own facing's frame, one whose frame is unknown left alone. */
export function fitWithin(fit: AccessoryFit, reachOf: ReachOf): AccessoryFit {
    const kept: AccessoryFit = {};
    for (const slot of ACCESSORY_FIT_SLOTS) {
        const slotFit = fit[slot];
        if (!slotFit) continue;
        const facings: Partial<Record<AccessoryFitFacing, AccessoryNudge>> = {};
        for (const facing of ACCESSORY_FIT_FACINGS) {
            const own = slotFit.facings?.[facing];
            if (own) facings[facing] = nudgeWithin(own, reachOf(slot, facing));
        }
        kept[slot] = {
            ...nudgeWithin(slotFit, reachOf(slot, facingOf('all'))),
            ...(slotFit.facings ? { facings } : {}),
        };
    }
    return kept;
}

/** Each side-facing direction's mirror image. Front and back have none. */
export const FACING_TWIN: Readonly<Partial<Record<AccessoryFitFacing, AccessoryFitFacing>>> = {
    'down-right': 'down-left',
    'right': 'left',
    'up-right': 'up-left',
    'down-left': 'down-right',
    'left': 'right',
    'up-left': 'up-right',
};

/** The nudge `target` draws now: the "all directions" one as stored, or the facing's (its own, or the one it follows). */
export function nudgeAt(fit: AccessorySlotFit, target: FitTarget): AccessoryNudge {
    if (target !== 'all') return accessoryFitForFacing(fit, target);
    const { x, y, rotation, layer } = fit;
    return { x, y, rotation, layer };
}

/** Whether `facing` has a nudge of its own rather than following "all directions". */
export function hasOwnNudge(fit: AccessorySlotFit, facing: AccessoryFitFacing): boolean {
    return !!fit.facings?.[facing];
}

/** A nudge as the other side draws it: moved and turned the other way. */
export function mirrorNudge(nudge: AccessoryNudge): AccessoryNudge {
    // `0 - n`, not `-n`: 0 mirrors to 0, never -0.
    return { ...nudge, x: 0 - nudge.x, rotation: 0 - nudge.rotation };
}

/** A slot's nudge as a look can hold it. How far this sprite lets it go is the step's to say. */
function held(fit: Partial<AccessorySlotFit>): AccessorySlotFit {
    return normalizeAccessorySlotFit(fit, ACCESSORY_FIT_REACH);
}

/**
 * `fit` with `target` set to `nudge`. "All directions" changes the slot's
 * shared nudge only: a facing with one of its own keeps it
 * (decided 2026-12-23). One facing gets a nudge of its own, and with
 * `mirror` its twin gets the mirror image, whatever it had.
 */
export function withNudgeAt(fit: AccessorySlotFit, target: FitTarget, nudge: AccessoryNudge, mirror: boolean): AccessorySlotFit {
    if (target === 'all') return held({ ...nudge, facings: fit.facings });
    const twin = mirror ? FACING_TWIN[target] : undefined;
    return held({
        ...fit,
        facings: { ...fit.facings, [target]: nudge, ...(twin ? { [twin]: mirrorNudge(nudge) } : {}) },
    });
}

/** `fit` with `facing` following "all directions" again, and its twin too with `mirror`. */
export function withoutOwnNudge(fit: AccessorySlotFit, facing: AccessoryFitFacing, mirror: boolean): AccessorySlotFit {
    const facings = { ...fit.facings };
    delete facings[facing];
    const twin = FACING_TWIN[facing];
    if (mirror && twin) delete facings[twin];
    return held({ ...fit, facings });
}

/**
 * Whether every own nudge on one side has its mirror image on the other, so
 * mirroring an edit overwrites nothing. A body is rarely the same number of
 * pixels from both edges of its frame, so one side's image may have been
 * saved short, at the edge (`fitWithin`): that is still its mirror image.
 */
export function sidesMirrored(
    fit: AccessorySlotFit,
    reachOf: (facing: AccessoryFitFacing) => AccessoryFitReach | undefined = () => undefined,
): boolean {
    const images = (own: AccessoryNudge, twin: AccessoryNudge, facing: AccessoryFitFacing) =>
        sameFit(nudgeWithin(mirrorNudge(own), reachOf(facing)), twin);
    return (Object.keys(FACING_TWIN) as AccessoryFitFacing[]).every(facing => {
        const other = FACING_TWIN[facing]!;
        const own = fit.facings?.[facing];
        const twin = fit.facings?.[other];
        return own && twin ? images(own, twin, other) || images(twin, own, facing) : !own && !twin;
    });
}

/** The nudge `slot` has in `draft`: the default when the draft has none. */
export function slotFitOf(draft: AccessoryFit, slot: AccessoryFitSlot): AccessorySlotFit {
    return draft[slot] ?? DEFAULT_ACCESSORY_SLOT_FIT;
}

/** `draft` with `slot` set to `fit` (normalized); a default nudge leaves the slot out. */
export function withSlotFit(draft: AccessoryFit, slot: AccessoryFitSlot, fit: Partial<AccessorySlotFit>): AccessoryFit {
    const next: AccessoryFit = { ...draft };
    const normalized = held(fit);
    if (isDefaultAccessorySlotFit(normalized)) delete next[slot];
    else next[slot] = normalized;
    return next;
}

function sameFit(a: AccessoryNudge, b: AccessoryNudge): boolean {
    return a.x === b.x && a.y === b.y && a.rotation === b.rotation && a.layer === b.layer;
}

/** One nudge changed: a facing's own never comes along, `withNudgeAt` puts the result where it belongs. */
function step(from: AccessoryNudge, to: Partial<AccessoryNudge>, reach: AccessoryFitReach): FitStep {
    const before = nudgeWithin(from, reach);
    const fit = nudgeWithin({ ...before, ...to }, reach);
    return { fit, changed: !sameFit(fit, before) };
}

/** One press: a step of `ACCESSORY_FIT_RULES.x` / `.y`, inside `reach`. */
export function nudgeStep(fit: AccessoryNudge, direction: NudgeDirection, reach: AccessoryFitReach = ACCESSORY_FIT_RULES): FitStep {
    const { x, y } = ACCESSORY_FIT_RULES;
    switch (direction) {
        case 'left':
            return step(fit, { x: fit.x - x.step }, reach);
        case 'right':
            return step(fit, { x: fit.x + x.step }, reach);
        case 'up':
            return step(fit, { y: fit.y - y.step }, reach);
        case 'down':
            return step(fit, { y: fit.y + y.step }, reach);
    }
}

/** A move to `x`, `y`: whole pixels, inside `reach`. */
export function moveStep(fit: AccessoryNudge, x: number, y: number, reach: AccessoryFitReach = ACCESSORY_FIT_RULES): FitStep {
    return step(fit, { x, y }, reach);
}

/**
 * How many pixels one repeat of a direction held for `heldMs` moves, `sinceMs`
 * after the move before it (`BALANCE.wardrobeHeldNudge`): one at first, so a
 * tap and a short hold stay exact, then more. Counted by the clock, so a
 * keyboard repeating 30 times a second and a pad repeating 4 cross a sprite
 * in much the same time.
 */
export function heldPixels(heldMs: number, sinceMs: number): number {
    const { slowMs, rampMs, pxPerSecond, maxPx } = BALANCE.wardrobeHeldNudge;
    const speed = pxPerSecond * clamp01((heldMs - slowMs) / rampMs);
    return clamp(Math.round((speed * sinceMs) / 1000), 1, maxPx);
}

/** One rotate press: clockwise (1) or counter-clockwise (-1) by `ACCESSORY_FIT_RULES.rotation.step`, clamped. */
export function rotateStep(fit: AccessoryNudge, turn: 1 | -1): FitStep {
    return step(fit, { rotation: fit.rotation + turn * ACCESSORY_FIT_RULES.rotation.step }, ACCESSORY_FIT_REACH);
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

/** The same for one direction's own nudge, where "always" would be wrong. */
const FACING_LAYER_PLACE_KEYS: typeof LAYER_PLACE_KEYS = {
    front: 'story.wardrobe.adjust.layer_front_here',
    behind: 'story.wardrobe.adjust.layer_behind_here',
};

/** Translate a key with params (the dialog's `TranslationService.instant`). */
export type FitTranslate = (key: string, params?: Record<string, unknown>) => string;

/**
 * A slot's nudge in words, never by position alone: "2 px right, 1 px up,
 * turned 10° right, in front", or "On its usual seat" for no nudge. Keys under
 * `story.wardrobe.adjust.*`; the parts join with that pack's own separator.
 * `target` is whose nudge it is: one direction's is not "always" in front.
 */
export function describeSlotFit(fit: AccessoryNudge, t: FitTranslate, target: FitTarget = 'all'): string {
    const n = held(fit);
    const parts: string[] = [];
    if (n.x !== 0) parts.push(t(n.x > 0 ? 'story.wardrobe.adjust.x_right' : 'story.wardrobe.adjust.x_left', { n: Math.abs(n.x) }));
    if (n.y !== 0) parts.push(t(n.y > 0 ? 'story.wardrobe.adjust.y_down' : 'story.wardrobe.adjust.y_up', { n: Math.abs(n.y) }));
    if (n.rotation !== 0) {
        parts.push(t(n.rotation > 0 ? 'story.wardrobe.adjust.turn_right' : 'story.wardrobe.adjust.turn_left', { n: Math.abs(n.rotation) }));
    }
    if (n.layer !== 'auto') parts.push(t((target === 'all' ? LAYER_PLACE_KEYS : FACING_LAYER_PLACE_KEYS)[n.layer]));
    if (parts.length === 0) return t('story.wardrobe.adjust.default');
    return parts.reduce((first, second) => t('story.wardrobe.adjust.join', { first, second }));
}
