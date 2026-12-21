import type { AccessoryFit, AccessorySlotFit } from '@singularity/pmd-contracts';
import { ACCESSORY_FIT_RULES } from '@singularity/pmd-contracts';
import { ACCESSORIES } from '../../config/accessories.config';
import { accessoryFrame, nudgeOffset, resolveAccessoryPose } from './accessory-pose';
import type { AccessoryDefinition, AccessoryPose, CosmeticBodyFit, OffsetData } from './accessory-pose';
import { PMD_DIRECTIONS } from '../grid/grid-util';
import walkOffsets from '../../../../testing/fixtures/sprite-0025-walk-offsets.json';

/**
 * The player's nudge (parent #7316) on top of the placement: applied after
 * the seat, the catalog's offset and the frame rules, mirrored per facing
 * by the contract's rule, and never on a hidden placement.
 */

const hat = ACCESSORIES.find(def => def.id === 'straw-hat')!;
const pendant = ACCESSORIES.find(def => def.id === 'gold-pendant')!;

const nudge = (fit: Partial<AccessorySlotFit>): AccessorySlotFit => ({ x: 0, y: 0, rotation: 0, layer: 'auto', ...fit });
const frameAt = (direction: number, index = 0, animation = 'Walk') =>
    accessoryFrame(`${animation}-Anim_${String(direction).padStart(3, '0')}_${String(index).padStart(3, '0')}.png`)!;

/** Every number of two poses, by `Object.is`: -0 and 0 differ, a re-rounded float differs. */
function expectIdentical(actual: AccessoryPose | null, expected: AccessoryPose | null): void {
    expect(actual === null).toBe(expected === null);
    if (!actual || !expected) return;
    expect(Object.keys(actual)).toEqual(Object.keys(expected));
    expect(Object.is(actual.x, expected.x)).toBe(true);
    expect(Object.is(actual.y, expected.y)).toBe(true);
    expect(Object.is(actual.rotation, expected.rotation)).toBe(true);
    expect(actual.layer).toBe(expected.layer);
    expect(actual.lenses).toEqual(expected.lenses);
}

describe('resolveAccessoryPose with a player nudge', () => {
    it('draws every piece, on every real Walk frame, exactly as before when its slot has no nudge', () => {
        const bodyFit: CosmeticBodyFit = {
            hat: Array.from({ length: 8 }, () => ({ x: 1, y: -9 })),
            face: Array.from({ length: 8 }, () => ({ x: -1, y: -2 })),
            neck: Array.from({ length: 8 }, () => ({ x: 0, y: 1 })),
        };
        for (const def of ACCESSORIES) {
            // A nudge on every OTHER slot is no nudge for this piece.
            const others: AccessoryFit = {};
            for (const slot of ACCESSORY_FIT_RULES.slots) {
                if (slot !== def.slot) others[slot] = nudge({ x: 3, y: -2, rotation: 15, layer: 'behind' });
            }
            for (const row of walkOffsets) {
                row.frames.forEach((_, index) => {
                    const frame = frameAt(row.direction, index);
                    for (const fit of [undefined, bodyFit]) {
                        const before = resolveAccessoryPose(def, frame, walkOffsets, fit);
                        expectIdentical(resolveAccessoryPose(def, frame, walkOffsets, fit, undefined), before);
                        expectIdentical(resolveAccessoryPose(def, frame, walkOffsets, fit, {}), before);
                        expectIdentical(resolveAccessoryPose(def, frame, walkOffsets, fit, others), before);
                        // A default nudge for the slot itself moves nothing either.
                        expectIdentical(resolveAccessoryPose(def, frame, walkOffsets, fit, { [def.slot]: nudge({}) }), before);
                    }
                });
            }
        }
    });

    it('moves x as seen from the front, mirrored on the left side and straight up, and y as is', () => {
        const fit: AccessoryFit = { hat: nudge({ x: 2, y: -3 }) };
        for (let direction = 0; direction < 8; direction++) {
            const frame = frameAt(direction);
            const before = resolveAccessoryPose(hat, frame, walkOffsets)!;
            const after = resolveAccessoryPose(hat, frame, walkOffsets, undefined, fit)!;
            const mirrored = (ACCESSORY_FIT_RULES.facingsMirrored as readonly string[]).includes(PMD_DIRECTIONS[direction]);
            expect(after.x - before.x).toBe(mirrored ? -2 : 2);
            expect(after.y - before.y).toBe(-3);
            expect(after.rotation).toBe(before.rotation);
            expect(after.layer).toBe(before.layer);
        }
        // The rule itself: right side and down as stored, left side and up negated, 0 never -0.
        expect(nudgeOffset(nudge({ x: 4, y: 1 }), 'right')).toEqual({ x: 4, y: 1 });
        expect(nudgeOffset(nudge({ x: 4, y: 1 }), 'down')).toEqual({ x: 4, y: 1 });
        expect(nudgeOffset(nudge({ x: 4, y: 1 }), 'left')).toEqual({ x: -4, y: 1 });
        expect(nudgeOffset(nudge({ x: 4, y: 1 }), 'up')).toEqual({ x: -4, y: 1 });
        expect(Object.is(nudgeOffset(nudge({ x: 0 }), 'up').x, 0)).toBe(true);
    });

    it('lands on top of the body\'s measured seat for each facing, after the catalog offset', () => {
        const right = PMD_DIRECTIONS.indexOf('right');
        const left = PMD_DIRECTIONS.indexOf('left');
        const seats = Array.from({ length: 8 }, (_, i) => (i === right ? { x: 3, y: -11 } : i === left ? { x: -3, y: -11 } : null));
        const bodyFit: CosmeticBodyFit = { hat: seats };
        const fit: AccessoryFit = { hat: nudge({ x: 1, y: 2 }) };
        for (const [direction, dx] of [[right, 1], [left, -1]] as const) {
            const frame = frameAt(direction);
            const seated = resolveAccessoryPose(hat, frame, walkOffsets, bodyFit)!;
            const unseated = resolveAccessoryPose(hat, frame, walkOffsets)!;
            // The seat moved the piece; the nudge moves it on from there.
            expect(seated).not.toEqual(unseated);
            const nudged = resolveAccessoryPose(hat, frame, walkOffsets, bodyFit, fit)!;
            expect({ x: nudged.x - seated.x, y: nudged.y - seated.y }).toEqual({ x: dx, y: 2 });
        }
    });

    it('follows the dot frame by frame and lands after the frame rules', () => {
        const offsets: OffsetData = [{ direction: 0, frames: [
            { black: [{ x: 10, y: 10 }] },
            { black: [{ x: 12, y: 9 }] },
        ] }];
        const def: AccessoryDefinition = {
            ...hat,
            frameRules: [{ animation: 'Hurt', frames: [1], placement: { offset: { x: 4, y: -2 }, rotation: 45, layer: 'behind' } }],
        };
        const fit: AccessoryFit = { hat: nudge({ x: -2, y: 1, rotation: 15 }) };
        const first = resolveAccessoryPose(def, frameAt(0, 0, 'Hurt'), offsets, undefined, fit)!;
        const second = resolveAccessoryPose(def, frameAt(0, 1, 'Hurt'), offsets, undefined, fit)!;
        // Frame 0: the dot (10,10), the hat's own offset, the nudge.
        const plain = resolveAccessoryPose(def, frameAt(0, 0, 'Hurt'), offsets)!;
        expect(first).toMatchObject({ x: plain.x - 2, y: plain.y + 1 });
        // Frame 1: the rule's offset from the dot (12,9), then the nudge; its rotation plus the nudge's.
        expect(second).toEqual({ x: 12 + 4 - 2, y: 9 - 2 + 1, rotation: 60 * Math.PI / 180, layer: 'behind' });
    });

    it('adds the rotation to the authored one', () => {
        // Facing right the straw hat is authored at 12°, tipped toward the snout.
        const frame = frameAt(PMD_DIRECTIONS.indexOf('right'));
        expect(resolveAccessoryPose(hat, frame, walkOffsets)!.rotation).toBe(12 * Math.PI / 180);
        expect(resolveAccessoryPose(hat, frame, walkOffsets, undefined, { hat: nudge({ rotation: -30 }) })!.rotation)
            .toBe(-18 * Math.PI / 180);
        expect(resolveAccessoryPose(hat, frameAt(0), walkOffsets, undefined, { hat: nudge({ rotation: -5 }) })!.rotation)
            .toBe(-5 * Math.PI / 180);
    });

    it('replaces the layer in every facing for front or behind, and keeps each facing\'s own for auto', () => {
        for (let direction = 0; direction < 8; direction++) {
            const frame = frameAt(direction);
            const own = resolveAccessoryPose(hat, frame, walkOffsets)!.layer;
            expect(resolveAccessoryPose(hat, frame, walkOffsets, undefined, { hat: nudge({ x: 1, layer: 'auto' }) })!.layer).toBe(own);
            expect(resolveAccessoryPose(hat, frame, walkOffsets, undefined, { hat: nudge({ layer: 'front' }) })!.layer).toBe('front');
            expect(resolveAccessoryPose(hat, frame, walkOffsets, undefined, { hat: nudge({ layer: 'behind' }) })!.layer).toBe('behind');
        }
    });

    it('never un-hides a hidden placement: the pendant from behind, anything asleep, fainted or tumbling', () => {
        const loud: AccessoryFit = {
            hat: nudge({ x: 6, y: -8, rotation: 30, layer: 'front' }),
            neck: nudge({ x: 6, y: -8, rotation: 30, layer: 'front' }),
        };
        for (const direction of [3, 4, 5]) {
            expect(resolveAccessoryPose(pendant, frameAt(direction), walkOffsets)).toBeNull();
            expect(resolveAccessoryPose(pendant, frameAt(direction), walkOffsets, undefined, loud)).toBeNull();
        }
        for (const animation of ['Sleep', 'Faint', 'Tumble']) {
            for (const def of [hat, pendant]) {
                const frame = { ...frameAt(0), animation };
                expect(resolveAccessoryPose(def, frame, walkOffsets)).toBeNull();
                expect(resolveAccessoryPose(def, frame, walkOffsets, undefined, loud)).toBeNull();
            }
        }
    });
});
