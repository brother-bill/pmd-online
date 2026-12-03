import {
    ACCESSORIES,
    ACCESSORY_ART_BOX,
    ACCESSORY_PALETTE,
    WARDROBE_WARES,
    accessoriesEarnedBy,
    canWearAccessory,
    parseAccessoryIds,
    selectAccessories,
    waresAccessories,
} from '../../config/accessories.config';
import { accessoryFrame, DEFAULT_SLOT_SEATS, resolveAccessoryPose } from './accessory-pose';
import type { AccessoryDefinition, AccessoryPose, AccessorySlot, OffsetData } from './accessory-pose';
import { accessoryArt } from './eyewear-lenses';
import { PMD_DIRECTIONS } from '../grid/grid-util';
import walkOffsets from '../../../../testing/fixtures/sprite-0025-walk-offsets.json';

const hat = ACCESSORIES[0];

describe('accessory poses from PMD offset data', () => {
    it('follows all 32 real Pikachu Walk frames in the correct eight-direction order', () => {
        for (const row of walkOffsets) {
            row.frames.forEach((offsets, index) => {
                const frame = accessoryFrame(`Walk-Anim_00${row.direction}_00${index}.png`)!;
                expect(frame.direction).toBe(PMD_DIRECTIONS[row.direction]);
                const pose = resolveAccessoryPose(hat, frame, walkOffsets)!;
                // Back off the snout in profile (the café's seats), over the head
                // straight away. The diagonals are the pre-audit ones (owner
                // review 2026-12-03): on the dot's column, behind the head turned away.
                const diagonal = frame.direction.includes('-');
                expect(pose.x).toBe(offsets.black[0].x + (diagonal ? 0 : DEFAULT_SLOT_SEATS.hat[frame.direction].x));
                expect(pose.y).toBe(offsets.black[0].y - 5);
                expect(pose.layer).toBe([3, 5].includes(row.direction) ? 'behind' : 'front');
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
        // Facing left the straw hat steps 2px back off the snout (the café's hat seat).
        expect(resolveAccessoryPose(def, accessoryFrame('Hurt-Anim_006_001.png')!, offsets))
            .toEqual({ x: 7, y: 3, layer: 'front', rotation: Math.PI / 4 });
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

    it('ships seventy-five nonempty rectangular pixel assets using the declared palette', () => {
        // 3 originals + doc 45 §16.7's nine café pieces + the 48 Wares pieces
        // + doc 53 §10's four crafted pieces + crafting v2's ten (§15) + the
        // flower crafts' Bloom Crown.
        expect(ACCESSORIES).toHaveLength(75);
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
        const earned = ACCESSORIES.filter(def => def.unlock === 'earned' && def.earnedBy !== WARDROBE_WARES);
        // The café's milestones, and every crafted piece (doc 53 §10, §15).
        const crafted = ACCESSORIES.filter(def => def.earnedBy?.startsWith('craft:')).map(def => def.id);
        expect(earned.map(def => def.id).sort()).toEqual([
            'bow-tie', 'critic-beret', 'golden-toque', 'party-hat', 'top-hat', ...crafted,
        ].sort());
        for (const def of earned) {
            expect(def.earnedBy).toBeTruthy();
            expect(canWearAccessory(def, none)).toBe(false);
            expect(canWearAccessory(def, new Set([def.id]))).toBe(true);
        }
        expect(accessoriesEarnedBy('cafe-day-10')).toEqual(['golden-toque']);
        expect(accessoriesEarnedBy('nobody')).toEqual([]);
    });
});

/** Where each slot may draw, in frame pixels around its anchor dot. */
const SLOT_REGION: Record<AccessorySlot, { x: [number, number]; y: [number, number] }> = {
    // Above the head dot (which sits at the MOUTH on these sheets).
    hat: { x: [-10, 10], y: [-20, 0] },
    // Across the eyes, just above the dot.
    face: { x: [-10, 10], y: [-8, 2] },
    // Hung from the body dot down the chest.
    neck: { x: [-10, 10], y: [-2, 12] },
};

/** The four corners of the drawing a pose shows (its lens cut, for eyewear), after the rig's pivot + rotation. */
function drawnCorners(def: AccessoryDefinition, pose: AccessoryPose) {
    const art = accessoryArt(def, pose.lenses);
    const [w, h] = [art.pixels[0].length, art.pixels.length];
    const cos = Math.cos(pose.rotation);
    const sin = Math.sin(pose.rotation);
    return [[0, 0], [w, 0], [0, h], [w, h]].map(([cx, cy]) => {
        const [dx, dy] = [cx - art.pivot.x, cy - art.pivot.y];
        return { x: pose.x + dx * cos - dy * sin, y: pose.y + dx * sin + dy * cos };
    });
}

describe('the Wares pieces (2026-10-04)', () => {
    const wares = waresAccessories();
    const facing = (def: AccessoryDefinition, direction: number) =>
        resolveAccessoryPose(def, accessoryFrame(`Walk-Anim_00${direction}_000.png`)!, walkOffsets);

    it('are 34 owned-only pieces, each priced, in its slot\'s art box', () => {
        // 48 converted; fourteen of them are crafted since v2 (doc 53 §15).
        expect(wares).toHaveLength(34);
        expect(wares.filter(def => def.slot === 'hat')).toHaveLength(20);
        expect(wares.filter(def => def.slot === 'face')).toHaveLength(8);
        expect(wares.filter(def => def.slot === 'neck')).toHaveLength(6);
        for (const def of wares) {
            expect(canWearAccessory(def, new Set()), def.id).toBe(false);
            expect(['plain', 'fancy'], def.id).toContain(def.waresTier);
            expect(def.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
            const box = ACCESSORY_ART_BOX[def.slot];
            expect(def.pixels[0].length, def.id).toBeLessThanOrEqual(box.width);
            expect(def.pixels.length, def.id).toBeLessThanOrEqual(box.height);
            // Trimmed: no blank outside row or column.
            expect(def.pixels[0], def.id).toMatch(/[^.]/);
            expect(def.pixels.at(-1), def.id).toMatch(/[^.]/);
            expect(def.pixels.some(row => row[0] !== '.'), def.id).toBe(true);
            expect(def.pixels.some(row => row.at(-1) !== '.'), def.id).toBe(true);
        }
        // Bought one at a time, never handed out by a milestone.
        expect(accessoriesEarnedBy(WARDROBE_WARES)).toEqual([]);
    });

    it('show and hide by facing like their café siblings', () => {
        const sibling = (def: AccessoryDefinition): string =>
            def.id === 'cape' ? 'cape'
                : def.id === 'eyepatch' ? 'monocle'
                    : { hat: 'top-hat', face: 'sunglasses', neck: 'bow-tie' }[def.slot];
        for (const def of wares) {
            const model = ACCESSORIES.find(row => row.id === sibling(def))!;
            for (let direction = 0; direction < 8; direction++) {
                const pose = facing(def, direction);
                expect(pose === null, `${def.id} facing ${direction}`).toBe(facing(model, direction) === null);
                if (pose) expect(pose.layer, `${def.id} facing ${direction}`).toBe(facing(model, direction)!.layer);
            }
        }
        // The cape is the inverse of every other neck piece: never hidden,
        // behind the body from the front and over it from the back.
        const cape = wares.find(def => def.id === 'cape')!;
        expect([0, 1, 2, 3, 4, 5, 6, 7].map(direction => facing(cape, direction)?.layer))
            .toEqual(['behind', 'behind', 'behind', 'front', 'front', 'front', 'behind', 'behind']);
    });

    it('draw every piece inside its slot\'s region on all 32 real Walk frames', () => {
        for (const def of ACCESSORIES) {
            const region = SLOT_REGION[def.slot];
            for (const row of walkOffsets) {
                row.frames.forEach((offsets, index) => {
                    const frame = accessoryFrame(`Walk-Anim_00${row.direction}_00${index}.png`)!;
                    const pose = resolveAccessoryPose(def, frame, walkOffsets);
                    if (!pose) return;
                    const dot = def.anchor === 'body' ? offsets.green[0] : offsets.black[0];
                    for (const corner of drawnCorners(def, pose)) {
                        const where = `${def.id} facing ${row.direction} frame ${index}`;
                        expect(corner.x - dot.x, where).toBeGreaterThanOrEqual(region.x[0]);
                        expect(corner.x - dot.x, where).toBeLessThanOrEqual(region.x[1]);
                        expect(corner.y - dot.y, where).toBeGreaterThanOrEqual(region.y[0]);
                        expect(corner.y - dot.y, where).toBeLessThanOrEqual(region.y[1]);
                    }
                });
            }
        }
    });
});

describe('the crafted pieces (doc 53 §10)', () => {
    const crafted = ACCESSORIES.filter(def => def.earnedBy?.startsWith('craft:'));
    const facing = (def: AccessoryDefinition, direction: number) =>
        resolveAccessoryPose(def, accessoryFrame(`Walk-Anim_00${direction}_000.png`)!, walkOffsets);

    it('are twenty-nine owned-only pieces, trimmed to their slot\'s art box, never sold', () => {
        // Four drawn for crafting (doc 53 §10), fourteen off the Wardrobe
        // shelf (§15), the art order's ten (§15) and the flower crafts'
        // Bloom Crown.
        expect(crafted.map(def => def.id).sort()).toEqual([
            'bandana-head', 'beanie', 'bell-collar', 'bloom-crown', 'cloth-scarf', 'clover-pin', 'defense-scarf-look',
            'explorer-hat', 'feather-headband', 'feather-pin', 'flower-crown', 'flower-lei', 'goggles',
            'guild-badge', 'insomniscope-look', 'knit-beanie', 'leaf-hat', 'neck-bandana', 'pecha-scarf-look',
            'pith-helmet', 'power-band-look', 'ribbon-bow', 'round-glasses', 'scarf-red', 'scarf-striped',
            'shell-necklace', 'special-band-look', 'xray-specs-look', 'zinc-band-look',
        ]);
        for (const def of crafted) {
            expect(canWearAccessory(def, new Set()), def.id).toBe(false);
            expect(def.waresTier, def.id).toBeUndefined();
            const box = ACCESSORY_ART_BOX[def.slot];
            expect(def.pixels[0].length, def.id).toBeLessThanOrEqual(box.width);
            expect(def.pixels.length, def.id).toBeLessThanOrEqual(box.height);
            expect(def.pixels[0], def.id).toMatch(/[^.]/);
            expect(def.pixels.at(-1), def.id).toMatch(/[^.]/);
            expect(def.pixels.some(row => row[0] !== '.'), def.id).toBe(true);
            expect(def.pixels.some(row => row.at(-1) !== '.'), def.id).toBe(true);
        }
        expect(waresAccessories().filter(def => crafted.includes(def))).toEqual([]);
    });

    it('show and hide by facing like their café siblings', () => {
        for (const def of crafted) {
            const model = ACCESSORIES.find(row => row.id === { hat: 'top-hat', face: 'sunglasses', neck: 'bow-tie' }[def.slot])!;
            for (let direction = 0; direction < 8; direction++) {
                const pose = facing(def, direction);
                expect(pose === null, `${def.id} facing ${direction}`).toBe(facing(model, direction) === null);
                if (pose) expect(pose.layer, `${def.id} facing ${direction}`).toBe(facing(model, direction)!.layer);
            }
        }
    });
});
