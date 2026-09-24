import {
    ACCESSORIES,
    ACCESSORY_PALETTE,
    accessoriesEarnedBy,
    canWearAccessory,
    parseAccessoryIds,
    selectAccessories,
} from '../../../config/accessories.config';
import { accessoryFrame, resolveAccessoryPose } from './accessory-pose';
import type { AccessoryDefinition, OffsetData } from './accessory-pose';
import walkOffsets from '../../../../../testing/fixtures/sprite-0025-walk-offsets.json';

const hat = ACCESSORIES[0];

describe('accessory poses from PMD offset data', () => {
    it('follows all 32 real Pikachu Walk frames in the correct eight-direction order', () => {
        const directions = ['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left'];
        for (const row of walkOffsets) {
            row.frames.forEach((offsets, index) => {
                const frame = accessoryFrame(`Walk-Anim_00${row.direction}_00${index}.png`)!;
                expect(frame.direction).toBe(directions[row.direction]);
                const pose = resolveAccessoryPose(hat, frame, walkOffsets)!;
                expect(pose.x).toBe(offsets.black[0].x);
                expect(pose.y).toBe(offsets.black[0].y - 5);
                expect(pose.layer).toBe([3, 4, 5].includes(row.direction) ? 'behind' : 'front');
            });
        }
    });

    it('uses explicit sparse row ids, centroids and the actual animation/frame', () => {
        const offsets: OffsetData = [{ direction: 6, frames: [{}, {
            black: [{ x: 4, y: 8 }, { x: 6, y: 8 }],
        }] }];
        const def: AccessoryDefinition = {
            ...hat,
            frameRules: [{ animation: 'Hurt', direction: 'left', frames: [1], placement: { rotation: 45 } }],
        };
        expect(resolveAccessoryPose(def, accessoryFrame('Hurt-Anim_006_001.png')!, offsets))
            .toEqual({ x: 5, y: 3, layer: 'front', rotation: Math.PI / 4 });
        expect(resolveAccessoryPose(def, accessoryFrame('Walk-Anim_006_001.png')!, offsets)?.rotation)
            .toBe(-12 * Math.PI / 180);
    });

    it('hides missing anchors, missing frames/directions, prone poses and authored frame exclusions', () => {
        const frame = accessoryFrame('Walk-Anim_000_000.png')!;
        for (const data of [undefined, [], [{ direction: 0, frames: [{}] }], [{ direction: 1, frames: [] }]]) {
            expect(resolveAccessoryPose(hat, frame, data)).toBeNull();
        }
        expect(resolveAccessoryPose(hat, { ...frame, index: 100 }, walkOffsets)).toBeNull();
        expect(resolveAccessoryPose(hat, { ...frame, animation: 'Sleep' }, walkOffsets)).toBeNull();
        const def = { ...hat, frameRules: [{ animation: 'Walk', frames: [1], placement: { hidden: true } }] };
        expect(resolveAccessoryPose(def, frame, walkOffsets)).not.toBeNull();
        expect(resolveAccessoryPose(def, { ...frame, index: 1 }, walkOffsets)).toBeNull();
    });

    it('shows the pendant on five facings and hides it on the three back facings', () => {
        const pendant = ACCESSORIES[2];
        for (let direction = 0; direction < 8; direction++) {
            const frame = accessoryFrame(`Walk-Anim_00${direction}_000.png`)!;
            expect(resolveAccessoryPose(pendant, frame, walkOffsets) === null).toBe([3, 4, 5].includes(direction));
        }
    });

    it('rejects non-body frames and equips one known item per slot', () => {
        for (const name of ['__BASE', 0, 'Walk-Shadow_000_000.png', 'Walk-Anim_008_000.png']) {
            expect(accessoryFrame(name)).toBeNull();
        }
        expect(selectAccessories(['missing', 'straw-hat', 'straw-hat', 'ribbon-hat', 'gold-pendant'])
            .map(def => def.id)).toEqual(['straw-hat', 'gold-pendant']);
        expect(selectAccessories([])).toEqual([]);
    });

    it('ships twelve nonempty rectangular pixel assets using the declared palette', () => {
        // 3 originals + doc 45 §16.7's nine café pieces.
        expect(ACCESSORIES).toHaveLength(12);
        expect(new Set(ACCESSORIES.map(def => def.id)).size).toBe(ACCESSORIES.length);
        for (const def of ACCESSORIES) {
            expect(def.pixels.every(row => row.length === def.pixels[0].length)).toBe(true);
            expect(def.pixels.join('')).toMatch(/[0-7]/);
            for (const pixel of def.pixels.join('')) {
                expect(pixel === '.' || pixel in ACCESSORY_PALETTE).toBe(true);
            }
        }
    });

    it('fits every pivot inside its art, as the rig sets the origin from it', () => {
        for (const def of ACCESSORIES) {
            expect(def.pivot.x).toBeGreaterThanOrEqual(0);
            expect(def.pivot.x).toBeLessThanOrEqual(def.pixels[0].length);
            expect(def.pivot.y).toBeGreaterThanOrEqual(0);
            expect(def.pivot.y).toBeLessThanOrEqual(def.pixels.length);
        }
    });

    it('wears the monocle on the right eye only, and keeps one piece per slot across hat, face and neck', () => {
        const monocle = ACCESSORIES.find(def => def.id === 'monocle')!;
        expect(monocle.slot).toBe('face');
        // Directions 5, 6, 3, 4 are up-left, left, up-right, up.
        for (let direction = 0; direction < 8; direction++) {
            const frame = accessoryFrame(`Walk-Anim_00${direction}_000.png`)!;
            expect(resolveAccessoryPose(monocle, frame, walkOffsets) === null).toBe([3, 4, 5, 6].includes(direction));
        }
        const down = resolveAccessoryPose(monocle, accessoryFrame('Walk-Anim_000_000.png')!, walkOffsets)!;
        expect(down.x).toBe(walkOffsets[0].frames[0].black[0].x + 2);
        expect(down.y).toBe(walkOffsets[0].frames[0].black[0].y - 3);
        expect(selectAccessories(['sunglasses', 'monocle', 'chef-toque', 'bow-tie', 'gold-pendant']).map(def => def.id))
            .toEqual(['gold-pendant', 'chef-toque', 'monocle']);
        expect(parseAccessoryIds('sunglasses,golden-toque,bow-tie')).toEqual(['golden-toque', 'sunglasses', 'bow-tie']);
    });

    it('keeps every piece that was free free, and gives every earned piece a milestone', () => {
        const none = new Set<string>();
        for (const id of ['straw-hat', 'ribbon-hat', 'gold-pendant', 'chef-toque']) {
            expect(canWearAccessory(ACCESSORIES.find(def => def.id === id)!, none)).toBe(true);
        }
        const earned = ACCESSORIES.filter(def => def.unlock === 'earned');
        expect(earned.map(def => def.id).sort())
            .toEqual(['bow-tie', 'critic-beret', 'golden-toque', 'party-hat', 'top-hat']);
        for (const def of earned) {
            expect(def.earnedBy).toBeTruthy();
            expect(canWearAccessory(def, none)).toBe(false);
            expect(canWearAccessory(def, new Set([def.id]))).toBe(true);
        }
        expect(accessoriesEarnedBy('cafe-day-10')).toEqual(['golden-toque']);
        expect(accessoriesEarnedBy('nobody')).toEqual([]);
    });
});
