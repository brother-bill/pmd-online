import { ACCESSORIES } from '../../config/accessories.config';
import { COSMETIC_FIT } from '../../config/cosmetic-fit.generated';
import { PMD_DIRECTIONS } from '../grid/grid-util';
import type { Direction8 } from '../../types/grid';
import { accessoryFrame, DEFAULT_SLOT_SEATS, measuredSeat, resolveAccessoryPose } from './accessory-pose';
import type { CosmeticBodyFit, OffsetData } from './accessory-pose';
import { decodeBodyFit } from './cosmetic-fit';
import { lensCut } from './eyewear-lenses';
import { usesBodyFit } from './fitted-facings';

/**
 * A hat takes the body's measured seat in every facing (2026-12-21: the
 * Crown hung in the air beside a Charmander turned away on a diagonal).
 * Glasses keep the owner's review of 2026-12-03: the sides have the audit's
 * seats (#2148) and the one-lens profile cut (#2180), and a diagonal draws as
 * it did before #2148. So does a neck piece, which has no measured seat.
 */

const byId = (id: string) => ACCESSORIES.find(def => def.id === id)!;
const DIAGONALS = ['down-right', 'up-right', 'up-left', 'down-left'] as const satisfies readonly Direction8[];
const FITTED = ['down', 'right', 'up', 'left'] as const satisfies readonly Direction8[];

/** One frame per facing, head dot at (20, 20), body dot at (20, 26). */
const HEAD = { x: 20, y: 20 };
const BODY = { x: 20, y: 26 };
const OFFSETS: OffsetData = PMD_DIRECTIONS.map((_, direction) => ({
    direction,
    frames: [{ black: [HEAD], green: [BODY] }],
}));
const frameFacing = (facing: Direction8) => accessoryFrame(`Idle-Anim_00${PMD_DIRECTIONS.indexOf(facing)}_000.png`)!;

/** A real measured body (the owner's Piplup), and a synthetic one whose every facing differs. */
const PIPLUP = decodeBodyFit(COSMETIC_FIT['0393'])!;
const SYNTHETIC: CosmeticBodyFit = {
    hat: PMD_DIRECTIONS.map((_, i) => ({ x: i - 4, y: -10 - i })),
    face: PMD_DIRECTIONS.map((_, i) => ({ x: 4 - i, y: -1 - i })),
};

type PinnedPose = { x: number; y: number; rotation: number; layer: 'front' | 'behind' } | null;

/**
 * Each face and neck piece's placement on the diagonals at pmd-online 2cb82c624 (#2148's
 * parent), read off that commit's `accessories.config.ts`: offset from its
 * dot, degrees, layer, or null for hidden. Pinned literally, so neither a
 * catalogue edit nor a seat table can move a diagonal without this going red.
 */
const PRE_AUDIT_DIAGONALS: Readonly<Record<string, Readonly<Record<(typeof DIAGONALS)[number], PinnedPose>>>> = {
    monocle: {
        'down-right': { x: -2, y: -3, rotation: 0, layer: 'front' }, 'up-right': null,
        'up-left': null, 'down-left': { x: 2, y: -3, rotation: 0, layer: 'front' },
    },
    sunglasses: {
        'down-right': { x: -2, y: -3, rotation: 0, layer: 'front' }, 'up-right': null,
        'up-left': null, 'down-left': { x: 2, y: -3, rotation: 0, layer: 'front' },
    },
    'star-glasses': {
        'down-right': { x: -2, y: -3, rotation: 0, layer: 'front' }, 'up-right': null,
        'up-left': null, 'down-left': { x: 2, y: -3, rotation: 0, layer: 'front' },
    },
    goggles: {
        'down-right': { x: -2, y: -3, rotation: 0, layer: 'front' }, 'up-right': null,
        'up-left': null, 'down-left': { x: 2, y: -3, rotation: 0, layer: 'front' },
    },
    'bow-tie': {
        'down-right': { x: 0, y: 0, rotation: 0, layer: 'front' }, 'up-right': null,
        'up-left': null, 'down-left': { x: 0, y: 0, rotation: 0, layer: 'front' },
    },
};

describe('cosmetic placement on the diagonals', () => {
    it('applies the body fit to a hat in every facing, and to glasses straight on, straight away and in profile', () => {
        for (const facing of PMD_DIRECTIONS) expect(usesBodyFit(facing, 'hat')).toBe(true);
        for (const facing of FITTED) expect(usesBodyFit(facing, 'face')).toBe(true);
        for (const facing of DIAGONALS) expect(usesBodyFit(facing, 'face')).toBe(false);
    });

    it('seats every hat on the head it was measured on, in front of it, in all eight facings', () => {
        const hats = ACCESSORIES.filter(def => def.slot === 'hat');
        expect(hats.length).toBeGreaterThan(20);
        for (const fit of [PIPLUP, SYNTHETIC]) {
            for (const def of hats) {
                for (const facing of PMD_DIRECTIONS) {
                    const own = { ...def.placement, ...def.directions?.[facing] };
                    const base = DEFAULT_SLOT_SEATS.hat[facing];
                    const seat = fit.hat![PMD_DIRECTIONS.indexOf(facing)]!;
                    if (own.hidden) continue;
                    expect({ id: def.id, facing, pose: resolveAccessoryPose(def, frameFacing(facing), OFFSETS, fit) }).toMatchObject({
                        id: def.id, facing,
                        pose: { x: HEAD.x + own.offset.x - base.x + seat.x, y: HEAD.y + own.offset.y - base.y + seat.y, layer: 'front' },
                    });
                }
            }
        }
    });

    it('holds the Crown to the Charmander’s head turned away, not in the air beside it', () => {
        const charmander = decodeBodyFit(COSMETIC_FIT['0004'])!;
        const crown = (facing: Direction8) => resolveAccessoryPose(byId('crown'), frameFacing(facing), OFFSETS, charmander);
        expect(crown('up-right')).toMatchObject({ x: HEAD.x - 3, y: HEAD.y - 4 });
        expect(crown('up-left')).toMatchObject({ x: HEAD.x + 3, y: HEAD.y - 4 });
    });

    it('keeps the default seat where nothing was measured', () => {
        const pose = resolveAccessoryPose(byId('top-hat'), frameFacing('up-right'), OFFSETS, { hat: PMD_DIRECTIONS.map(() => null) });
        expect(pose).toMatchObject({ x: HEAD.x, y: HEAD.y - 7 });
    });

    it('reads no measured seat for glasses on a diagonal, where the table has one', () => {
        const sunglasses = byId('sunglasses');
        for (const facing of DIAGONALS) expect(measuredSeat(sunglasses, PMD_DIRECTIONS.indexOf(facing), SYNTHETIC)).toBeNull();
        for (const facing of FITTED) {
            const index = PMD_DIRECTIONS.indexOf(facing);
            expect(measuredSeat(sunglasses, index, SYNTHETIC)).toEqual(SYNTHETIC.face![index]);
        }
    });

    describe.each(Object.entries(PRE_AUDIT_DIAGONALS))('%s draws as at 2cb82c624 on a measured body', (id, pinned) => {
        it.each(DIAGONALS)('%s', facing => {
            const want = pinned[facing];
            const dot = byId(id).anchor === 'body' ? BODY : HEAD;
            for (const fit of [PIPLUP, SYNTHETIC, undefined]) {
                const pose = resolveAccessoryPose(byId(id), frameFacing(facing), OFFSETS, fit);
                expect(pose).toEqual(want && {
                    x: dot.x + want.x,
                    y: dot.y + want.y,
                    rotation: want.rotation * Math.PI / 180,
                    layer: want.layer,
                });
            }
        });
    });

    it('draws every face and neck piece on a diagonal exactly as on an unmeasured body, both lenses as authored', () => {
        for (const def of ACCESSORIES.filter(piece => piece.slot !== 'hat')) {
            for (const facing of DIAGONALS) {
                const unmeasured = resolveAccessoryPose(def, frameFacing(facing), OFFSETS);
                for (const fit of [PIPLUP, SYNTHETIC]) {
                    const pose = resolveAccessoryPose(def, frameFacing(facing), OFFSETS, fit);
                    expect({ id: def.id, facing, pose }).toEqual({ id: def.id, facing, pose: unmeasured });
                    expect(pose?.lenses).toBeUndefined();
                }
            }
        }
    });

    it('cuts no lens on a diagonal, whatever a placement asks for', () => {
        for (const facing of DIAGONALS) {
            expect(lensCut('quarter', facing)).toBeUndefined();
            expect(lensCut('profile', facing)).toBeUndefined();
        }
    });

    it('keeps the measured seats on the sides, front and back', () => {
        const topHat = byId('top-hat');
        const sunglasses = byId('sunglasses');
        for (const facing of FITTED) {
            const index = PMD_DIRECTIONS.indexOf(facing);
            for (const fit of [PIPLUP, SYNTHETIC]) {
                const hatSeat = fit.hat![index]!;
                expect(resolveAccessoryPose(topHat, frameFacing(facing), OFFSETS, fit))
                    .toMatchObject({ x: HEAD.x + hatSeat.x, y: HEAD.y + hatSeat.y, layer: 'front' });
                const faceSeat = fit.face![index]!;
                const own = { ...sunglasses.placement, ...sunglasses.directions?.[facing] }.offset;
                const base = DEFAULT_SLOT_SEATS.face[facing];
                expect(resolveAccessoryPose(sunglasses, frameFacing(facing), OFFSETS, fit)).toMatchObject({
                    x: HEAD.x + own.x - base.x + faceSeat.x,
                    y: HEAD.y + own.y - base.y + faceSeat.y,
                    layer: facing === 'up' ? 'behind' : 'front',
                });
            }
        }
    });

    it('keeps the one-lens profile cut on the sides, and the drawing as authored straight on and away', () => {
        const sunglasses = byId('sunglasses');
        const lenses = (facing: Direction8) => resolveAccessoryPose(sunglasses, frameFacing(facing), OFFSETS, PIPLUP)?.lenses;
        expect(lenses('right')).toEqual({ view: 'profile', near: 'left' });
        expect(lenses('left')).toEqual({ view: 'profile', near: 'right' });
        expect(lenses('down')).toBeUndefined();
        expect(lenses('up')).toBeUndefined();
    });
});
