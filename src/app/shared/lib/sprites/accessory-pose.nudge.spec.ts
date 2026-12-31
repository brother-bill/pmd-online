import type { AccessoryFit, AccessoryNudge, AccessorySlotFit } from '@singularity/pmd-contracts';
import { ACCESSORY_FIT_RULES } from '@singularity/pmd-contracts';
import { ACCESSORIES } from '../../config/accessories.config';
import { accessoryFrame, accessoryReach, resolveAccessoryPose } from './accessory-pose';
import type { AccessoryCell, AccessoryDefinition, AccessoryPose, CosmeticBodyFit, OffsetData } from './accessory-pose';
import { PMD_DIRECTIONS } from '../grid/grid-util';
import walkOffsets from '../../../../testing/fixtures/sprite-0025-walk-offsets.json';

/**
 * The player's nudge (parent #7316) on top of the placement: applied after
 * the seat, the catalog's offset and the frame rules, the facing's own or the
 * mirrored "all directions" one by the contract's rule, and never on a hidden
 * placement.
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

describe('resolveAccessoryPose with a nudge of a facing\'s own (owner 2026-12-23)', () => {
    const own = (fit: Partial<AccessoryNudge>): AccessoryNudge => ({ x: 0, y: 0, rotation: 0, layer: 'auto', ...fit });
    const facing = (name: (typeof PMD_DIRECTIONS)[number]) => frameAt(PMD_DIRECTIONS.indexOf(name));
    /** How far `fit` moves the hat in one facing, off where it sits with none. */
    const moved = (name: (typeof PMD_DIRECTIONS)[number], fit: AccessoryFit, bodyFit?: CosmeticBodyFit) => {
        const before = resolveAccessoryPose(hat, facing(name), walkOffsets, bodyFit)!;
        const after = resolveAccessoryPose(hat, facing(name), walkOffsets, bodyFit, fit)!;
        return { x: after.x - before.x, y: after.y - before.y };
    };

    it('draws each facing\'s own y: lower looking straight on, higher on the diagonal', () => {
        const fit: AccessoryFit = {
            hat: nudge({ y: -1, facings: { down: own({ y: 2 }), 'down-right': own({ y: -4 }), right: own({ y: -2 }) } }),
        };
        // On the default seat and on a body's measured one alike.
        const bodyFit: CosmeticBodyFit = { hat: Array.from({ length: 8 }, (_, i) => ({ x: i, y: -9 - i })) };
        for (const seats of [undefined, bodyFit]) {
            expect(moved('down', fit, seats)).toEqual({ x: 0, y: 2 });
            expect(moved('down-right', fit, seats)).toEqual({ x: 0, y: -4 });
            expect(moved('right', fit, seats)).toEqual({ x: 0, y: -2 });
            // The five with none of their own keep the "all directions" one.
            for (const name of ['up-right', 'up', 'up-left', 'left', 'down-left'] as const) {
                expect(moved(name, fit, seats), name).toEqual({ x: 0, y: -1 });
            }
        }
    });

    it('never mirrors a facing\'s own x, on the left side or straight up', () => {
        const fit: AccessoryFit = { hat: nudge({ x: 2, facings: { left: own({ x: 3 }), up: own({ x: -1 }) } }) };
        expect(moved('left', fit)).toEqual({ x: 3, y: 0 });
        expect(moved('up', fit)).toEqual({ x: -1, y: 0 });
        // The "all directions" x still is, beside them, and the right side takes nothing from the left.
        expect(moved('down-left', fit)).toEqual({ x: -2, y: 0 });
        expect(moved('up-left', fit)).toEqual({ x: -2, y: 0 });
        expect(moved('right', fit)).toEqual({ x: 2, y: 0 });
    });

    it('takes the rotation and the layer from the facing too, whole: nothing is added from the "all directions" one', () => {
        const fit: AccessoryFit = {
            hat: nudge({ x: 1, y: 1, rotation: 30, layer: 'front', facings: { right: own({ rotation: -10, layer: 'behind' }), down: own({ y: 1 }) } }),
        };
        const right = resolveAccessoryPose(hat, facing('right'), walkOffsets, undefined, fit)!;
        // Authored at 12 degrees facing right.
        expect(right.rotation).toBe(2 * Math.PI / 180);
        expect(right.layer).toBe('behind');
        expect(moved('right', fit)).toEqual({ x: 0, y: 0 });
        // `auto` on a facing is the catalog's layer for it, not the slot's `front`.
        const behindHat: AccessoryDefinition = { ...hat, placement: { ...hat.placement, layer: 'behind' }, directions: {} };
        expect(resolveAccessoryPose(behindHat, facing('down'), walkOffsets, undefined, fit)!.layer).toBe('behind');
        expect(resolveAccessoryPose(behindHat, facing('up'), walkOffsets, undefined, fit)!.layer).toBe('front');
    });

    it('holds a facing on its usual seat when its own nudge moves nothing', () => {
        const fit: AccessoryFit = { hat: nudge({ x: 4, y: -4, rotation: 20, layer: 'behind', facings: { down: own({}) } }) };
        expectIdentical(
            resolveAccessoryPose(hat, facing('down'), walkOffsets, undefined, fit),
            resolveAccessoryPose(hat, facing('down'), walkOffsets),
        );
        expect(moved('right', fit)).toEqual({ x: 4, y: -4 });
    });

    it('never un-hides a hidden placement', () => {
        const loud = own({ x: 6, y: -8, rotation: 30, layer: 'front' });
        const fit: AccessoryFit = { neck: nudge({ facings: { up: loud, down: loud } }) };
        expect(resolveAccessoryPose(pendant, facing('up'), walkOffsets, undefined, fit)).toBeNull();
        expect(resolveAccessoryPose(pendant, { ...facing('down'), animation: 'Sleep' }, walkOffsets, undefined, fit)).toBeNull();
        expect(resolveAccessoryPose(pendant, facing('down'), walkOffsets, undefined, fit)).not.toBeNull();
    });
});

describe('how far a piece may go: the sprite\'s own frame (owner 2026-12-30)', () => {
    /** Pikachu's Walk sheet as a resting frame: 32x40, the dots its own. */
    const cell: AccessoryCell = { width: 32, height: 40, offsets: walkOffsets };
    const FAR = 200;

    it('lets every piece reach every edge of the frame, in all 8 facings, and no further', () => {
        for (const def of ACCESSORIES) {
            for (const direction of PMD_DIRECTIONS) {
                const frame = frameAt(PMD_DIRECTIONS.indexOf(direction));
                const seat = resolveAccessoryPose(def, frame, walkOffsets);
                if (!seat) continue;
                const reach = accessoryReach(def, direction, cell, undefined);
                const at = (x: number, y: number) => resolveAccessoryPose(def, frame, walkOffsets, undefined, {
                    [def.slot]: nudge({ facings: { [direction]: { x, y, rotation: 0, layer: 'auto' } } }),
                }, cell)!;
                const low = at(-FAR, -FAR);
                const high = at(FAR, FAR);
                // Never short of an edge; past one only by what ±6 and ±8 always allowed.
                expect(low.x, `${def.id} ${direction}`).toBeLessThan(1);
                expect(low.y).toBeLessThan(1);
                expect(high.x).toBeGreaterThan(cell.width - 1);
                expect(high.y).toBeGreaterThan(cell.height - 1);
                expect(low.x).toBeGreaterThanOrEqual(Math.min(0, seat.x + ACCESSORY_FIT_RULES.x.min));
                expect(low.y).toBeGreaterThanOrEqual(Math.min(0, seat.y + ACCESSORY_FIT_RULES.y.min));
                expect(high.x).toBeLessThanOrEqual(Math.max(cell.width, seat.x + ACCESSORY_FIT_RULES.x.max));
                expect(high.y).toBeLessThanOrEqual(Math.max(cell.height, seat.y + ACCESSORY_FIT_RULES.y.max));
                // What Adjust is told is what is drawn.
                expect({ x: high.x - seat.x, y: low.y - seat.y }).toEqual({ x: reach.x.max, y: reach.y.min });
            }
        }
    });

    it('counts from the body\'s measured seat', () => {
        const seats: CosmeticBodyFit = { hat: Array.from({ length: 8 }, () => ({ x: 4, y: -7 })) };
        const plain = accessoryReach(hat, 'down', cell, undefined);
        const seated = accessoryReach(hat, 'down', cell, seats);
        expect(seated.x).toMatchObject({ min: plain.x.min - 4, max: plain.x.max - 4 });
    });

    it('is ±6 and ±8 while the frame is not loaded, or has no dot, and never less', () => {
        expect(accessoryReach(hat, 'down', undefined, undefined)).toBe(ACCESSORY_FIT_RULES);
        expect(accessoryReach(hat, 'down', { ...cell, offsets: [] }, undefined)).toBe(ACCESSORY_FIT_RULES);
        const tiny = accessoryReach(hat, 'down', { width: 2, height: 2, offsets: [{ direction: 0, frames: [{ black: [{ x: 1, y: 1 }] }] }] }, undefined);
        for (const axis of ['x', 'y'] as const) {
            expect(tiny[axis].min).toBeLessThanOrEqual(ACCESSORY_FIT_RULES[axis].min);
            expect(tiny[axis].max).toBeGreaterThanOrEqual(ACCESSORY_FIT_RULES[axis].max);
        }
    });

    it('holds one limit through an animation, so a piece at the edge does not shake with the head', () => {
        const fit: AccessoryFit = { hat: nudge({ x: FAR, y: 0 }) };
        const moves = [0, 1, 2, 3].map(index => {
            const frame = frameAt(0, index);
            return resolveAccessoryPose(hat, frame, walkOffsets, undefined, fit, cell)!.x - resolveAccessoryPose(hat, frame, walkOffsets)!.x;
        });
        expect(new Set(moves).size).toBe(1);
    });
});
