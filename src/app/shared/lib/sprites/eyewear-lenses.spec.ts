import { ACCESSORIES, ACCESSORY_ART_BOX } from '../../config/accessories.config';
import type { Direction8 } from '../../types/grid';
import { PMD_DIRECTIONS } from '../grid/grid-util';
import { accessoryFrame, resolveAccessoryPose } from './accessory-pose';
import type { AccessoryDefinition, CosmeticBodyFit, OffsetData } from './accessory-pose';
import { accessoryArt, accessoryArts, cutLenses, hasLensCuts, LENS_CUTS, lensCut, lensCutKey } from './eyewear-lenses';
import type { LensCut } from './eyewear-lenses';

const def = (id: string): AccessoryDefinition => ACCESSORIES.find(d => d.id === id)!;
const sunglasses = def('sunglasses');
const opaque = (rows: readonly string[]) => rows.join('').replace(/\./g, '').length;
/** The authored columns `[from, from + count)` of every row, as strings. */
const columnsOf = (rows: readonly string[], from: number, count: number) => rows.map(row => row.slice(from, from + count));

/** One head dot per facing, and a face seat in every facing (so the away facings draw too). */
const OFFSETS: OffsetData = PMD_DIRECTIONS.map((_, direction) => ({ direction, frames: [{ black: [{ x: 16, y: 16 }] }] }));
const FIT: CosmeticBodyFit = { face: PMD_DIRECTIONS.map(() => ({ x: 0, y: -3 })) };
const poseIn = (definition: AccessoryDefinition, facing: Direction8) => {
    const index = PMD_DIRECTIONS.indexOf(facing);
    const frame = accessoryFrame(`Idle-Anim_${String(index).padStart(3, '0')}_000.png`)!;
    return resolveAccessoryPose(definition, frame, OFFSETS, FIT);
};

/** The eyewear the owner's rule covers: every face piece with two lenses. */
const TWO_LENS = ACCESSORIES.filter(d => d.slot === 'face' && d.directions?.right?.lenses === 'profile');

describe('eyewear lens cuts (owner 2026-12-02: one eye shows in profile)', () => {
    describe('which cut each facing draws', () => {
        // The sunglasses' facings, as `GLASSES_DIRECTIONS` sets them; null is not drawn
        // (straight away, the head hides the whole pair).
        const expected: Readonly<Record<Direction8, LensCut | undefined | null>> = {
            down: undefined,
            'down-right': { view: 'quarter', near: 'left' },
            right: { view: 'profile', near: 'left' },
            'up-right': { view: 'quarter', near: 'right', away: true },
            up: null,
            'up-left': { view: 'quarter', near: 'left', away: true },
            left: { view: 'profile', near: 'right' },
            'down-left': { view: 'quarter', near: 'right' },
        };

        it.each(PMD_DIRECTIONS)('%s', facing => {
            const pose = poseIn(sunglasses, facing);
            if (expected[facing] === null) {
                expect(pose).toBeNull();
                return;
            }
            expect(pose).not.toBeNull();
            expect(pose!.lenses).toEqual(expected[facing]);
        });

        it('is the drawing as authored straight on and away, and without `lenses`', () => {
            expect(lensCut('profile', 'down')).toBeUndefined();
            expect(lensCut('quarter', 'up')).toBeUndefined();
            expect(lensCut(undefined, 'right')).toBeUndefined();
        });

        it('mirrors: a left facing\'s near lens is the right facing\'s far one', () => {
            for (const [a, b] of [['down-right', 'down-left'], ['right', 'left'], ['up-right', 'up-left']] as const) {
                const view = a === 'right' ? 'profile' : 'quarter';
                expect(lensCut(view, a)!.near).not.toBe(lensCut(view, b)!.near);
            }
        });

        it('keeps a single-lens piece whole: the monocle and the eyepatch are already one eye', () => {
            for (const id of ['monocle', 'eyepatch']) {
                expect(hasLensCuts(def(id))).toBe(false);
                for (const facing of PMD_DIRECTIONS) expect(poseIn(def(id), facing)?.lenses).toBeUndefined();
            }
        });
    });

    describe('the sunglasses, cut', () => {
        // Authored:  .000...000.  /  09960009960  /  .000...000.   pivot 5.5
        it('profile facing right: the left lens on the pivot, the arm back along the hinge row', () => {
            const art = accessoryArt(sunglasses, { view: 'profile', near: 'left' });
            expect(art.pixels).toEqual(['....000.', '00009960', '....000.']);
            expect(art.pivot).toEqual({ x: 5.5, y: 1 });
            expect(art.near).toEqual({ x: 3, width: 5 });
            expect(art.far).toBeNull();
        });

        it('profile facing left: the right lens, the arm the other way', () => {
            const art = accessoryArt(sunglasses, { view: 'profile', near: 'right' });
            expect(art.pixels).toEqual(['.000....', '09960000', '.000....']);
            expect(art.pivot).toEqual({ x: 2.5, y: 1 });
            expect(art.near).toEqual({ x: 0, width: 5 });
        });

        it('three-quarter facing down-right: the left lens whole, the right one foreshortened, its outer rim gone', () => {
            const art = accessoryArt(sunglasses, { view: 'quarter', near: 'left' });
            expect(art.pixels).toEqual(['.000...0', '09960009', '.000...0']);
            expect(art.near).toEqual({ x: 0, width: 5 });
            expect(art.far).toEqual({ x: 6, width: 2 });
            // Halfway between the lenses' middles (2.5 and 7), on the authored half-pixel grid.
            expect(art.pivot).toEqual({ x: 4.5, y: 1 });
        });

        it('three-quarter facing down-left: the mirror cut', () => {
            const art = accessoryArt(sunglasses, { view: 'quarter', near: 'right' });
            expect(art.pixels).toEqual(['0...000.', '90009960', '0...000.']);
            expect(art.near).toEqual({ x: 3, width: 5 });
            expect(art.far).toEqual({ x: 0, width: 2 });
            expect(art.pivot).toEqual({ x: 3.5, y: 1 });
        });

        it('three-quarter facing away: the near lens stays where the authored drawing has it', () => {
            const right = accessoryArt(sunglasses, { view: 'quarter', near: 'right', away: true });
            expect(right.pixels).toEqual(accessoryArt(sunglasses, { view: 'quarter', near: 'right' }).pixels);
            // The right lens is authored at column 6 under a 5.5 pivot, and cut to column 3: pivot 2.5.
            expect(right.near!.x - right.pivot.x).toBe(6 - sunglasses.pivot.x);
            const left = accessoryArt(sunglasses, { view: 'quarter', near: 'left', away: true });
            expect(left.near!.x - left.pivot.x).toBe(0 - sunglasses.pivot.x);
        });

        it('straight on is the drawing as authored, both lenses listed', () => {
            const art = accessoryArt(sunglasses);
            expect(art.key).toBe('sunglasses');
            expect(art.pixels).toBe(sunglasses.pixels);
            expect(art.near).toEqual({ x: 0, width: 5 });
            expect(art.far).toEqual({ x: 6, width: 5 });
        });

        it('is memoized per piece and cut, and keyed for the atlas', () => {
            const cut: LensCut = { view: 'profile', near: 'left' };
            expect(accessoryArt(sunglasses, cut)).toBe(accessoryArt(sunglasses, { ...cut }));
            expect(accessoryArt(sunglasses, cut).key).toBe('sunglasses#profile-left');
            expect(lensCutKey('sunglasses', { view: 'quarter', near: 'right', away: true })).toBe('sunglasses#quarter-away-right');
            expect(accessoryArts(sunglasses).map(art => art.key)).toEqual(['sunglasses', ...LENS_CUTS.map(cut2 => lensCutKey('sunglasses', cut2))]);
        });
    });

    describe('every two-lens eyewear piece follows the same rule', () => {
        it('is every face piece but the two single-lens ones', () => {
            const faces = ACCESSORIES.filter(d => d.slot === 'face').map(d => d.id);
            expect(TWO_LENS.map(d => d.id).sort()).toEqual(faces.filter(id => id !== 'monocle' && id !== 'eyepatch').sort());
            expect(TWO_LENS.length).toBeGreaterThanOrEqual(12);
            for (const piece of TWO_LENS) expect(hasLensCuts(piece)).toBe(true);
        });

        describe.each(TWO_LENS.map(d => [d.id, d] as const))('%s', (_id, piece) => {
            const width = piece.pixels[0].length;
            const half = Math.floor(width / 2);
            const grid = (x: number) => x - Math.floor(x);

            it.each(LENS_CUTS.map(cut => [lensCutKey(piece.id, cut), cut] as const))('%s', (_key, cut) => {
                const art = accessoryArt(piece, cut);
                expect(art.pixels.length).toBe(piece.pixels.length);
                expect(art.pixels.every(row => row.length === art.pixels[0].length)).toBe(true);
                expect(art.pixels[0].length).toBeLessThanOrEqual(ACCESSORY_ART_BOX.face.width);
                // The near lens is the authored lens, pixel for pixel.
                const authored = columnsOf(piece.pixels, cut.near === 'left' ? 0 : width - half, half);
                expect(columnsOf(art.pixels, art.near!.x, art.near!.width)).toEqual(authored);
                // On the authored drawing's pixel grid, so a turn never shifts it by a fraction.
                expect(grid(art.pivot.x)).toBe(grid(piece.pivot.x));
                expect(art.pivot.y).toBe(piece.pivot.y);
                if (cut.view === 'profile') {
                    // One lens: nothing of the far lens or the bridge, plus one arm row.
                    expect(art.far).toBeNull();
                    const arm = art.pixels[0].length - half;
                    expect(arm).toBeGreaterThanOrEqual(2);
                    expect(opaque(art.pixels)).toBe(opaque(authored) + arm);
                    // The arm runs back from the outer rim (left of the lens facing right).
                    const armColumns = columnsOf(art.pixels, cut.near === 'left' ? 0 : half, arm);
                    expect(armColumns.filter(row => row.replace(/\./g, '').length === arm)).toHaveLength(1);
                    // The seat (the one eye that shows) is the lens's middle.
                    expect(Math.abs(art.pivot.x - (art.near!.x + art.near!.width / 2))).toBeLessThanOrEqual(0.5);
                } else {
                    // Foreshortened: the far lens narrower than the near one, its outer rim gone.
                    expect(art.far!.width).toBeGreaterThan(0);
                    expect(art.far!.width).toBeLessThan(art.near!.width);
                    expect(art.pixels[0].length).toBeLessThan(width);
                    if (!cut.away) {
                        // The seat (the eye pair's middle) is between the lenses.
                        const nearMid = art.near!.x + art.near!.width / 2;
                        const farMid = art.far!.x + art.far!.width / 2;
                        expect(art.pivot.x).toBeGreaterThanOrEqual(Math.min(nearMid, farMid) - 0.5);
                        expect(art.pivot.x).toBeLessThanOrEqual(Math.max(nearMid, farMid) + 0.5);
                    }
                }
            });

            it('draws one lens in profile and a foreshortened pair on every diagonal', () => {
                for (const facing of PMD_DIRECTIONS) {
                    const pose = poseIn(piece, facing);
                    if (!pose) continue;
                    const art = accessoryArt(piece, pose.lenses);
                    if (facing === 'left' || facing === 'right') expect(art.far).toBeNull();
                    else if (facing === 'down') expect(art.far!.width).toBe(art.near!.width);
                    else expect(art.far!.width).toBeLessThan(art.near!.width);
                }
            });
        });
    });

    it('keeps an asymmetric pair\'s handedness: the 3D glasses show blue facing right and red facing left', () => {
        const glasses = def('3d-glasses');
        const lens = (facing: Direction8) => {
            const art = accessoryArt(glasses, poseIn(glasses, facing)!.lenses);
            return columnsOf(art.pixels, art.near!.x, art.near!.width).join('');
        };
        expect(lens('right')).toMatch(/[67]/);
        expect(lens('right')).not.toMatch(/[5F]/);
        expect(lens('left')).toMatch(/[5F]/);
        expect(lens('left')).not.toMatch(/[67]/);
    });

    it('cuts a piece with no bridge column (an even width) the same way', () => {
        const art = cutLenses(['0000', '0990'], { x: 2, y: 1 }, { view: 'quarter', near: 'left' });
        expect(art.pixels).toEqual(['000', '099']);
        expect(art.near).toEqual({ x: 0, width: 2 });
        expect(art.far).toEqual({ x: 2, width: 1 });
        const profile = cutLenses(['0000', '0990'], { x: 2, y: 1 }, { view: 'profile', near: 'right' });
        // The arm hangs off the outer rim's top drawn pixel: row 0 here.
        expect(profile.pixels).toEqual(['0000', '90..']);
    });
});
