import { ACCESSORY_FIT_RULES, DEFAULT_ACCESSORY_SLOT_FIT, type AccessorySlotFit } from '@singularity/pmd-contracts';
import {
    describeSlotFit,
    fitAfterChoice,
    hasOwnNudge,
    moveStep,
    nextLayer,
    nudgeAt,
    nudgeStep,
    rotateStep,
    sidesMirrored,
    slotFitOf,
    withNudgeAt,
    withSlotFit,
    withoutOwnNudge,
    wornFitSlots,
    type FitTranslate,
} from './accessory-nudge';

/** The key, then its params, so a joined line shows what each part was given. */
const t: FitTranslate = (key, params) => {
    if (key === 'story.wardrobe.adjust.join') return `${String(params?.['first'])}, ${String(params?.['second'])}`;
    return params ? `${key.replace('story.wardrobe.adjust.', '')}:${Object.values(params).join(':')}` : key.replace('story.wardrobe.adjust.', '');
};

const fit = (over: Partial<AccessorySlotFit> = {}): AccessorySlotFit => ({ ...DEFAULT_ACCESSORY_SLOT_FIT, ...over });

describe('accessory nudge steps', () => {
    it('moves one step a press, right as +x and up as -y', () => {
        expect(nudgeStep(fit(), 'right')).toEqual({ fit: fit({ x: ACCESSORY_FIT_RULES.x.step }), changed: true });
        expect(nudgeStep(fit(), 'left').fit.x).toBe(-ACCESSORY_FIT_RULES.x.step);
        expect(nudgeStep(fit(), 'up').fit.y).toBe(-ACCESSORY_FIT_RULES.y.step);
        expect(nudgeStep(fit(), 'down').fit.y).toBe(ACCESSORY_FIT_RULES.y.step);
    });

    it('stops at the contract limits and says the press moved nothing', () => {
        const { x, y } = ACCESSORY_FIT_RULES;
        expect(nudgeStep(fit({ x: x.max }), 'right')).toEqual({ fit: fit({ x: x.max }), changed: false });
        expect(nudgeStep(fit({ x: x.min }), 'left')).toEqual({ fit: fit({ x: x.min }), changed: false });
        expect(nudgeStep(fit({ y: y.max }), 'down')).toEqual({ fit: fit({ y: y.max }), changed: false });
        expect(nudgeStep(fit({ y: y.min }), 'up')).toEqual({ fit: fit({ y: y.min }), changed: false });
        // …and the other way still moves.
        expect(nudgeStep(fit({ x: x.max }), 'left').changed).toBe(true);
    });

    it('walks every reachable value from the default to each end', () => {
        let at = fit();
        let presses = 0;
        while (nudgeStep(at, 'right').changed) {
            at = nudgeStep(at, 'right').fit;
            presses++;
        }
        expect(at.x).toBe(ACCESSORY_FIT_RULES.x.max);
        expect(presses).toBe(ACCESSORY_FIT_RULES.x.max / ACCESSORY_FIT_RULES.x.step);
    });

    it('rotates by the contract step, clockwise positive, clamped', () => {
        const { rotation } = ACCESSORY_FIT_RULES;
        expect(rotateStep(fit(), 1)).toEqual({ fit: fit({ rotation: rotation.step }), changed: true });
        expect(rotateStep(fit(), -1).fit.rotation).toBe(-rotation.step);
        expect(rotateStep(fit({ rotation: rotation.max }), 1)).toEqual({ fit: fit({ rotation: rotation.max }), changed: false });
        expect(rotateStep(fit({ rotation: rotation.min }), -1).changed).toBe(false);
    });

    it('cycles the layers in the contract order, both ways', () => {
        const layers = ACCESSORY_FIT_RULES.layers;
        expect(nextLayer(layers[0])).toBe(layers[1]);
        expect(nextLayer(layers[layers.length - 1])).toBe(layers[0]);
        expect(nextLayer(layers[0], -1)).toBe(layers[layers.length - 1]);
    });
});

describe('accessory nudge drafts', () => {
    it('reads a missing slot as the default nudge', () => {
        expect(slotFitOf({}, 'hat')).toEqual(DEFAULT_ACCESSORY_SLOT_FIT);
        expect(slotFitOf({ hat: fit({ x: 2 }) }, 'hat').x).toBe(2);
    });

    it('stores a slot normalized, and a default nudge as no entry at all', () => {
        expect(withSlotFit({}, 'hat', { x: 99 })).toEqual({ hat: fit({ x: ACCESSORY_FIT_RULES.x.max }) });
        expect(withSlotFit({ hat: fit({ x: 2 }), neck: fit({ y: 1 }) }, 'hat', DEFAULT_ACCESSORY_SLOT_FIT)).toEqual({ neck: fit({ y: 1 }) });
    });

    it('keeps the nudge on a swap and clears it on the slot\'s "none" row', () => {
        const draft = { hat: fit({ x: 2 }), neck: fit({ y: 1 }) };
        expect(fitAfterChoice(draft, 'hat', 'ribbon-hat')).toBe(draft);
        expect(fitAfterChoice(draft, 'hat', '')).toEqual({ neck: fit({ y: 1 }) });
        expect(draft.hat).toBeDefined();
    });

    it('lists the worn fit slots in the wardrobe order', () => {
        expect(wornFitSlots(['gold-pendant', 'straw-hat'])).toEqual(['hat', 'neck']);
        expect(wornFitSlots(['monocle'])).toEqual(['face']);
        expect(wornFitSlots([])).toEqual([]);
    });
});

describe('one direction\'s own nudge', () => {
    const higher = fit({ x: 1, y: -2, rotation: 5 });

    it('starts from what the direction draws now: the shared nudge, mirrored on the left', () => {
        expect(nudgeAt(fit({ x: 2, y: 1 }), 'right')).toEqual(fit({ x: 2, y: 1 }));
        expect(nudgeAt(fit({ x: 2, y: 1 }), 'left')).toEqual(fit({ x: -2, y: 1 }));
        expect(nudgeAt({ ...fit({ x: 2 }), facings: { left: higher } }, 'left')).toEqual(higher);
        expect(nudgeAt({ ...fit({ x: 2 }), facings: { left: higher } }, 'all')).toEqual(fit({ x: 2 }));
    });

    it('sets one direction and leaves the rest', () => {
        const next = withNudgeAt(fit({ y: 1 }), 'down-right', higher, false);
        expect(next).toEqual({ ...fit({ y: 1 }), facings: { 'down-right': higher } });
        expect(hasOwnNudge(next, 'down-right')).toBe(true);
        expect(hasOwnNudge(next, 'down-left')).toBe(false);
    });

    it('with mirror sets the twin too, x and turn the other way, from either side; front and back have none', () => {
        const mirrored = fit({ x: -1, y: -2, rotation: -5 });
        expect(withNudgeAt(fit(), 'down-right', higher, true).facings).toEqual({ 'down-right': higher, 'down-left': mirrored });
        expect(withNudgeAt(fit(), 'left', higher, true).facings).toEqual({ left: higher, right: mirrored });
        expect(withNudgeAt(fit(), 'down', higher, true).facings).toEqual({ down: higher });
        expect(withNudgeAt(fit(), 'up', higher, true).facings).toEqual({ up: higher });
    });

    it('an All directions edit keeps every direction\'s own', () => {
        const own = withNudgeAt(fit(), 'up', higher, true);
        const next = withNudgeAt(own, 'all', nudgeStep(nudgeAt(own, 'all'), 'down').fit, true);
        expect(next).toEqual({ ...fit({ y: 1 }), facings: { up: higher } });
    });

    it('goes back to following All directions, its twin too with mirror', () => {
        const both = withNudgeAt(fit({ y: 1 }), 'right', higher, true);
        expect(withoutOwnNudge(both, 'right', true)).toEqual(fit({ y: 1 }));
        expect(Object.keys(withoutOwnNudge(both, 'right', false).facings!)).toEqual(['left']);
    });

    it('knows sides that mirror each other from sides that differ', () => {
        expect(sidesMirrored(fit({ x: 3 }))).toBe(true);
        expect(sidesMirrored(withNudgeAt(fit(), 'right', higher, true))).toBe(true);
        expect(sidesMirrored(withNudgeAt(fit(), 'up', higher, false))).toBe(true);
        expect(sidesMirrored(withNudgeAt(fit(), 'right', higher, false))).toBe(false);
        expect(sidesMirrored({ ...fit(), facings: { right: higher, left: higher } })).toBe(false);
    });

    it('drags to whole pixels inside the limits', () => {
        expect(moveStep(fit({ rotation: 5 }), 3, -4)).toEqual({ fit: fit({ x: 3, y: -4, rotation: 5 }), changed: true });
        expect(moveStep(fit(), 99, -99).fit).toEqual(fit({ x: ACCESSORY_FIT_RULES.x.max, y: ACCESSORY_FIT_RULES.y.min }));
        expect(moveStep(fit({ x: 3 }), 3, 0).changed).toBe(false);
    });
});

describe('a nudge in words', () => {
    it('does not call one direction\'s layer "always"', () => {
        expect(describeSlotFit(fit({ layer: 'front' }), t, 'down-right')).toBe('layer_front_here');
        expect(describeSlotFit(fit({ y: -1, layer: 'behind' }), t, 'up')).toBe('y_up:1, layer_behind_here');
    });


    it('says the default seat when nothing is nudged', () => {
        expect(describeSlotFit(fit(), t)).toBe('default');
    });

    it('names each axis by its direction and size, never by sign', () => {
        expect(describeSlotFit(fit({ x: 2, y: -1 }), t)).toBe('x_right:2, y_up:1');
        expect(describeSlotFit(fit({ x: -3, y: 4 }), t)).toBe('x_left:3, y_down:4');
    });

    it('adds the turn and a held layer', () => {
        expect(describeSlotFit(fit({ rotation: -10, layer: 'behind' }), t)).toBe('turn_left:10, layer_behind');
        expect(describeSlotFit(fit({ x: 1, rotation: 5, layer: 'front' }), t)).toBe('x_right:1, turn_right:5, layer_front');
    });
});
