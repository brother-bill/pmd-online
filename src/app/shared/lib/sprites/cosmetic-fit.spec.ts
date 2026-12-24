import { ACCESSORIES } from '../../config/accessories.config';
import { COSMETIC_FIT } from '../../config/cosmetic-fit.generated';
import { PMD_DIRECTIONS } from '../grid/grid-util';
import type { Direction8 } from '../../types/grid';
import {
    accessoryFrame,
    DEFAULT_SLOT_SEATS,
    resolveAccessoryPose,
    seatedOffset,
    SLOT_ANCHOR,
} from './accessory-pose';
import type { AccessoryDefinition, CosmeticBodyFit, OffsetData } from './accessory-pose';
import {
    bodyFitFrom,
    cosmeticFitKeys,
    decodeBodyFit,
    encodeBodyFit,
    FIT_CODE_LENGTH,
} from './cosmetic-fit';

const byId = (id: string) => ACCESSORIES.find(def => def.id === id)!;
const topHat = byId('top-hat');
const sunglasses = byId('sunglasses');
const monocle = byId('monocle');

/** One frame per facing, head dot at (20, 20), body dot at (20, 26). */
const OFFSETS: OffsetData = PMD_DIRECTIONS.map((_, direction) => ({
    direction,
    frames: [{ black: [{ x: 20, y: 20 }], green: [{ x: 20, y: 26 }] }],
}));
const frameFacing = (index: number) => accessoryFrame(`Idle-Anim_00${index}_000.png`)!;

/** A seat row that differs per facing, so a pose shows which row it read. */
const FIT: CosmeticBodyFit = {
    hat: PMD_DIRECTIONS.map((_, i) => ({ x: i - 4, y: -10 - i })),
    face: PMD_DIRECTIONS.map((_, i) => ({ x: 4 - i, y: -1 - i })),
};

const placement = (def: AccessoryDefinition, facing: Direction8) => ({ ...def.placement, ...def.directions?.[facing] });

describe('cosmetic seats: the per-facing anchor choice', () => {
    it('keeps the catalogue offset exactly on a body with no measured seat', () => {
        for (const def of ACCESSORIES) {
            PMD_DIRECTIONS.forEach((facing, index) => {
                const offset = placement(def, facing).offset;
                expect(seatedOffset(def, facing, index, offset, undefined)).toEqual(offset);
                expect(seatedOffset(def, facing, index, offset, { hat: [], face: [] })).toEqual(offset);
            });
        }
    });

    it('moves a piece from its slot\'s default seat onto the facing\'s measured one, keeping what it adds of its own', () => {
        PMD_DIRECTIONS.forEach((facing, index) => {
            const pose = resolveAccessoryPose(topHat, frameFacing(index), OFFSETS, FIT);
            const own = placement(topHat, facing).offset;
            const base = DEFAULT_SLOT_SEATS.hat[facing];
            // The top hat IS the slot's default (it adds nothing of its own): it lands on the seat.
            expect(own).toEqual(base);
            const seat = FIT.hat![index]!;
            expect(pose).toMatchObject({ x: 20 + seat.x, y: 20 + seat.y });
        });
        // The beret sits a row lower than a hat's seat, on every body, measured or not.
        const beret = byId('critic-beret');
        expect(resolveAccessoryPose(beret, frameFacing(0), OFFSETS, FIT)!.y).toBe(20 + FIT.hat![0]!.y + 1);
        expect(resolveAccessoryPose(beret, frameFacing(0), OFFSETS)!.y).toBe(20 + DEFAULT_SLOT_SEATS.hat.down.y + 1);
    });

    it('reads the seat of the DISPLAYED facing, and the default where that facing measured nothing', () => {
        const sparse: CosmeticBodyFit = { face: [null, null, { x: -6, y: 1 }] };
        expect(resolveAccessoryPose(sunglasses, frameFacing(2), OFFSETS, sparse)).toMatchObject({ x: 14, y: 21 });
        const down = resolveAccessoryPose(sunglasses, frameFacing(0), OFFSETS, sparse)!;
        expect(down).toMatchObject({ x: 20 + DEFAULT_SLOT_SEATS.face.down.x, y: 20 + DEFAULT_SLOT_SEATS.face.down.y });
    });

    it('fixes the owner\'s Piplup: in profile the glasses come down onto the eye and the hat back over the crown', () => {
        const piplup = decodeBodyFit(COSMETIC_FIT['0393'])!;
        const right = PMD_DIRECTIONS.indexOf('right');
        const up = PMD_DIRECTIONS.indexOf('up');
        // The default rode 3px over the dot, which in profile is the beak's tip at eye height.
        expect(piplup.face![right]!.y).toBeGreaterThan(DEFAULT_SLOT_SEATS.face.right.y + 2);
        expect(piplup.hat![right]!.x).toBeLessThan(DEFAULT_SLOT_SEATS.hat.right.x - 3);
        // From behind the dot is mid-skull: the default floated the hat over the head.
        expect(piplup.hat![up]!.y).toBeGreaterThan(DEFAULT_SLOT_SEATS.hat.up.y);
    });

    it('keeps the seats set by eye through a rewrite of the table: Exeggutor\'s hat on its leaves, Pidgeot\'s glasses on its eye', () => {
        const [exeggutor, pidgeot] = ['0103', '0018'].map(key => decodeBodyFit(COSMETIC_FIT[key])!);
        expect(exeggutor.hat![0]).toEqual({ x: 0, y: -14 });
        expect(pidgeot.face![2]).toEqual({ x: -3, y: 0 });
    });

    it('rides each slot\'s own dot', () => {
        for (const def of ACCESSORIES) expect(def.anchor).toBe(SLOT_ANCHOR[def.slot]);
    });
});

describe('cosmetic seats: mirroring', () => {
    const MIRROR: readonly [Direction8, Direction8][] = [['down-right', 'down-left'], ['right', 'left'], ['up-right', 'up-left']];

    it('mirrors every default seat left for right', () => {
        for (const seats of Object.values(DEFAULT_SLOT_SEATS)) {
            for (const [r, l] of MIRROR) expect(seats[l]).toEqual({ x: 0 - seats[r].x, y: seats[r].y });
            expect(seats.down.x).toBe(0);
            expect(seats.up.x).toBe(0);
        }
    });

    it('mirrors what every piece adds of its own, except a piece worn on one eye', () => {
        for (const def of ACCESSORIES) {
            for (const [r, l] of MIRROR) {
                const a = placement(def, r);
                const b = placement(def, l);
                if (a.hidden && b.hidden) continue;
                if (a.hidden || b.hidden) {
                    // One eye: the monocle and the eyepatches hide when that eye faces away.
                    expect({ id: def.id, slot: def.slot }).toEqual({ id: def.id, slot: 'face' });
                    continue;
                }
                const seatR = DEFAULT_SLOT_SEATS[def.slot][r];
                const seatL = DEFAULT_SLOT_SEATS[def.slot][l];
                const ownR = { x: a.offset.x - seatR.x, y: a.offset.y - seatR.y };
                const ownL = { x: b.offset.x - seatL.x, y: b.offset.y - seatL.y };
                if (def.id === 'monocle' || def.id.includes('eyepatch')) continue;
                expect({ id: def.id, facing: l, x: ownL.x + 0, y: ownL.y }).toEqual({ id: def.id, facing: l, x: 0 - ownR.x, y: ownR.y });
                expect(b.rotation === -a.rotation).toBe(true);
            }
        }
    });

    it('seats each side of a measured body from its own sheet row, so an unmirrored sheet still fits', () => {
        const left = PMD_DIRECTIONS.indexOf('left');
        const right = PMD_DIRECTIONS.indexOf('right');
        const fit: CosmeticBodyFit = { hat: Object.assign([], { [left]: { x: 3, y: -9 }, [right]: { x: -5, y: -6 } }) };
        expect(resolveAccessoryPose(topHat, frameFacing(left), OFFSETS, fit)).toMatchObject({ x: 23, y: 11 });
        expect(resolveAccessoryPose(topHat, frameFacing(right), OFFSETS, fit)).toMatchObject({ x: 15, y: 14 });
    });
});

describe('cosmetic seats: draw order by facing', () => {
    it('draws every hat over the head in every facing', () => {
        for (const def of ACCESSORIES.filter(d => d.slot === 'hat')) {
            PMD_DIRECTIONS.forEach((facing, index) => {
                const pose = resolveAccessoryPose(def, frameFacing(index), OFFSETS, FIT);
                if (pose) expect({ id: def.id, facing, layer: pose.layer }).toEqual({ id: def.id, facing, layer: 'front' });
            });
        }
    });

    it('puts glasses behind the head facing straight away on a measured body, and hides them there on any other', () => {
        const up = PMD_DIRECTIONS.indexOf('up');
        expect(resolveAccessoryPose(sunglasses, frameFacing(up), OFFSETS, FIT)?.layer).toBe('behind');
        expect(resolveAccessoryPose(sunglasses, frameFacing(up), OFFSETS)).toBeNull();
        for (const facing of ['up-right', 'up', 'up-left'] as const) {
            const index = PMD_DIRECTIONS.indexOf(facing);
            // The diagonals away hide them on every body, as before the audit (owner review 2026-12-03).
            if (facing !== 'up') expect(resolveAccessoryPose(sunglasses, frameFacing(index), OFFSETS, FIT)).toBeNull();
            // One lens behind the head reads as nothing: the monocle stays hidden.
            expect(resolveAccessoryPose(monocle, frameFacing(index), OFFSETS, FIT)).toBeNull();
        }
        for (const facing of ['down', 'down-right', 'right', 'left', 'down-left'] as const) {
            expect(resolveAccessoryPose(sunglasses, frameFacing(PMD_DIRECTIONS.indexOf(facing)), OFFSETS, FIT)?.layer).toBe('front');
        }
    });

    it('never shows a face piece in front of the head facing away, on any body', () => {
        for (const def of ACCESSORIES.filter(d => d.slot === 'face')) {
            for (const facing of ['up-right', 'up', 'up-left'] as const) {
                for (const fit of [undefined, FIT]) {
                    const pose = resolveAccessoryPose(def, frameFacing(PMD_DIRECTIONS.indexOf(facing)), OFFSETS, fit);
                    expect(pose === null || pose.layer === 'behind').toBe(true);
                }
            }
        }
    });

    it('still hides every piece while lying down', () => {
        for (const def of ACCESSORIES) {
            expect(resolveAccessoryPose(def, accessoryFrame('Sleep-Anim_000_000.png')!, [{ direction: 0, frames: [{ black: [{ x: 1, y: 1 }], green: [{ x: 1, y: 2 }] }] }], FIT)).toBeNull();
        }
    });
});

describe('the cosmetic fit table', () => {
    it('round-trips a body through its table string, out-of-range seats read as nothing', () => {
        const fit: CosmeticBodyFit = {
            hat: [{ x: 0, y: -7 }, null, { x: -32, y: 31 }, { x: 40, y: 0 }, null, null, null, null],
            face: [{ x: 1, y: -2 }, null, null, null, null, null, null, null],
        };
        const code = encodeBodyFit(fit);
        expect(code).toHaveLength(FIT_CODE_LENGTH);
        expect(decodeBodyFit(code)).toEqual({ ...fit, hat: [fit.hat![0], null, fit.hat![2], null, null, null, null, null] });
        expect(decodeBodyFit('short')).toBeNull();
        expect(decodeBodyFit('!'.repeat(FIT_CODE_LENGTH))).toBeNull();
    });

    it('keys a texture by form and gender, a shiny coat as its body, and falls back to the species', () => {
        expect(cosmeticFitKeys('Idle_Anim_0025_0000')).toEqual(['0025:0000', '0025']);
        expect(cosmeticFitKeys('Walk_Anim_0025_0000/0001')).toEqual(['0025:0000/0001', '0025:0000', '0025']);
        expect(cosmeticFitKeys('Walk_Anim_0025_0000/0001/0002')).toEqual(['0025:0000/0001/0002', '0025:0000/0000/0002', '0025']);
        expect(cosmeticFitKeys('Idle_Anim_0025_0006')).toEqual(['0025:0006', '0025']);
        // A spotted Spinda's painted copy is its stock atlas's body.
        expect(cosmeticFitKeys('Walk_Anim_0327_0000/0001:spots:12345')).toEqual(cosmeticFitKeys('Walk_Anim_0327_0000/0001'));
        expect(cosmeticFitKeys('pmd-accessories-v1')).toEqual([]);
        const table = { '0025': encodeBodyFit({ hat: [{ x: 1, y: -6 }] }), '0025:0006': encodeBodyFit({ hat: [{ x: 2, y: -6 }] }) };
        expect(bodyFitFrom(table, 'Idle_Anim_0025_0006/0001')?.hat?.[0]).toEqual({ x: 2, y: -6 });
        expect(bodyFitFrom(table, 'Idle_Anim_0025_0007')?.hat?.[0]).toEqual({ x: 1, y: -6 });
        expect(bodyFitFrom(table, 'Idle_Anim_0026_0000')).toBeUndefined();
    });

    it('ships a readable seat row for every listed body, the Substitute and every starter among them', () => {
        const keys = Object.keys(COSMETIC_FIT);
        expect(keys.length).toBeGreaterThan(900);
        for (const key of keys) {
            expect(key).toMatch(/^\d{4}(:\d{4}(\/\d{4})*)?$/);
            expect(decodeBodyFit(COSMETIC_FIT[key])).not.toBeNull();
        }
        for (const id of ['0000', '0001', '0004', '0007', '0025', '0133', '0258', '0393']) expect(keys).toContain(id);
    });
});
