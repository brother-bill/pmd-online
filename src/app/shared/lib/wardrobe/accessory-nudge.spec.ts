import {
    ACCESSORY_FIT_REACH,
    ACCESSORY_FIT_RULES,
    DEFAULT_ACCESSORY_SLOT_FIT,
    type AccessoryFitReach,
    type AccessorySlotFit,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import {
    describeSlotFit,
    fitAfterChoice,
    fitWithin,
    hasOwnNudge,
    heldPixels,
    moveStep,
    nextLayer,
    nudgeAt,
    nudgeStep,
    nudgeWithin,
    reachAround,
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
        expect(withSlotFit({}, 'hat', { x: 999 })).toEqual({ hat: fit({ x: ACCESSORY_FIT_REACH.x.max }) });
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

describe('the sprite\'s own frame as the limit (owner 2026-12-30)', () => {
    const reach = (left: number, right: number): AccessoryFitReach => ({
        x: { min: -left, max: right, step: 1 },
        y: { min: -10, max: 30, step: 1 },
    });

    it('steps and drags to the edge it is given, each side its own', () => {
        expect(moveStep(fit(), 99, 99, reach(15, 17)).fit).toEqual(fit({ x: 17, y: 30 }));
        expect(moveStep(fit(), -99, -99, reach(15, 17)).fit).toEqual(fit({ x: -15, y: -10 }));
        expect(nudgeStep(fit({ x: 16 }), 'right', reach(15, 17)).fit.x).toBe(17);
        expect(nudgeStep(fit({ x: 17 }), 'right', reach(15, 17)).changed).toBe(false);
    });

    it('is ±6 and ±8 with no frame, stretched to a nudge already past them so nothing pulls it in', () => {
        expect(reachAround(undefined, fit())).toEqual({ x: ACCESSORY_FIT_RULES.x, y: ACCESSORY_FIT_RULES.y });
        const far = fit({ x: 20, y: -30 });
        const unknown = reachAround(undefined, far);
        expect(rotateStep(far, 1).fit).toEqual({ ...far, rotation: 5 });
        expect(nudgeStep(far, 'right', unknown).changed).toBe(false);
        expect(nudgeStep(far, 'left', unknown).fit).toEqual({ ...far, x: 19 });
        expect(reachAround(reach(1, 2), far)).toEqual(reach(1, 2));
    });

    it('saves each facing inside its own frame, and leaves one with no frame as it was', () => {
        const own = (x: number) => ({ x, y: 0, rotation: 0, layer: 'auto' as const });
        const draft = { hat: fit({ x: 50, facings: { right: own(50), left: own(-50), up: own(50) } }), neck: fit({ x: 50 }) };
        const saved = fitWithin(draft, (slot, facing) =>
            slot === 'neck' || facing === 'up' ? undefined : facing === 'down' ? reach(16, 16) : reach(8, 24));
        expect(saved).toEqual({ hat: fit({ x: 16, facings: { right: own(24), left: own(-8), up: own(50) } }), neck: fit({ x: 50 }) });
        expect(fitWithin({}, () => reach(1, 1))).toEqual({});
        expect(nudgeWithin(own(50), undefined)).toEqual(own(50));
    });

    it('still knows two sides for mirror images when one was saved short at its own edge', () => {
        const reachOf = (facing: string) => (facing === 'right' ? reach(22, 10) : reach(8, 24));
        const drawn = withNudgeAt(fit(), 'right', { x: -22, y: 0, rotation: 0, layer: 'auto' }, true);
        const { hat } = fitWithin({ hat: { ...drawn, facings: { ...drawn.facings, left: { x: 40, y: 0, rotation: 0, layer: 'auto' }, right: { x: -40, y: 0, rotation: 0, layer: 'auto' } } } },
            (_slot, facing) => reachOf(facing));
        expect(hat!.facings).toMatchObject({ right: { x: -22 }, left: { x: 24 } });
        expect(sidesMirrored(hat!)).toBe(false);
        expect(sidesMirrored(hat!, reachOf)).toBe(true);
    });

    it('moves a held direction one pixel at first, then faster, on a keyboard and a pad alike', () => {
        const { slowMs, maxPx } = BALANCE.wardrobeHeldNudge;
        /** The pixels a direction held for `ms` has moved, repeating every `every`. */
        const travel = (ms: number, delay: number, every: number) => {
            let px = 1;
            for (let at = delay, last = 0; at <= ms; last = at, at += every) px += heldPixels(at, at - last);
            return px;
        };
        expect(heldPixels(slowMs, 250)).toBe(1);
        expect(heldPixels(60_000, 250)).toBe(maxPx);
        for (const [delay, every] of [[500, 33], [250, 250]]) {
            expect(travel(slowMs, delay, every)).toBeLessThanOrEqual(3);
            // Across a 48 px frame, the middle size, in under three seconds.
            expect(travel(3000, delay, every)).toBeGreaterThan(48);
        }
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
