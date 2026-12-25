import {
    ACCESSORIES,
    ACCESSORY_ART_BOX,
    ACCESSORY_PALETTE,
    RENOWN_ACCESSORIES,
    canWearAccessory,
} from './accessories.config';
import { BALANCE } from './balance.config';
import { accessoryFrame, resolveAccessoryPose } from '../lib/sprites/accessory-pose';
import type { AccessoryDefinition } from '../lib/sprites/accessory-pose';
import walkOffsets from '../../../testing/fixtures/sprite-0025-walk-offsets.json';

/**
 * The two worn Renown looks (doc 64 §17). They are read from
 * `RENOWN_ACCESSORIES`, not the catalogue, which leaves them out while
 * `BALANCE.colosseum.renownOpen` is off.
 */
describe('the Colosseum Renown pieces (doc 64 §17)', () => {
    const facings = (def: AccessoryDefinition, animation = 'Walk') =>
        walkOffsets.map(row =>
            resolveAccessoryPose(def, { ...accessoryFrame(`Walk-Anim_00${row.direction}_000.png`)!, animation }, walkOffsets));

    it('are the medal and the laurel, each earned by its own milestone', () => {
        expect(RENOWN_ACCESSORIES.map(({ id, slot, anchor, unlock, earnedBy }) => ({ id, slot, anchor, unlock, earnedBy }))).toEqual([
            { id: 'arena-medal', slot: 'neck', anchor: 'body', unlock: 'earned', earnedBy: 'colosseum-medal' },
            { id: 'champion-laurel', slot: 'hat', anchor: 'head', unlock: 'earned', earnedBy: 'colosseum-laurel' },
        ]);
        for (const def of RENOWN_ACCESSORIES) {
            expect(canWearAccessory(def, new Set()), def.id).toBe(false);
            expect(canWearAccessory(def, new Set([def.id])), def.id).toBe(true);
        }
    });

    it('are in the catalogue only while Renown is open', () => {
        const ids = RENOWN_ACCESSORIES.map(def => def.id);
        const listed = ACCESSORIES.map(def => def.id).filter(id => ids.includes(id));
        expect(listed).toEqual(BALANCE.colosseum.renownOpen ? ids : []);
    });

    it('are drawn from the palette, trimmed, inside their slot\'s art box', () => {
        for (const def of RENOWN_ACCESSORIES) {
            const box = ACCESSORY_ART_BOX[def.slot];
            const width = def.pixels[0].length;
            expect(def.pixels.every(row => row.length === width), def.id).toBe(true);
            expect(width, def.id).toBeLessThanOrEqual(box.width);
            expect(def.pixels.length, def.id).toBeLessThanOrEqual(box.height);
            expect([...def.pixels.join('')].filter(pixel => pixel !== '.' && !(pixel in ACCESSORY_PALETTE)), def.id).toEqual([]);
            // No blank outside row or column.
            expect(def.pixels[0], def.id).toMatch(/[^.]/);
            expect(def.pixels.at(-1), def.id).toMatch(/[^.]/);
            expect(def.pixels.some(row => !row.startsWith('.')), def.id).toBe(true);
            expect(def.pixels.some(row => !row.endsWith('.')), def.id).toBe(true);
            expect(def.pivot.x, def.id).toBe(width / 2);
            expect(def.pivot.y, def.id).toBeLessThanOrEqual(def.pixels.length);
        }
    });

    it('show and hide by facing like the bow tie and the top hat', () => {
        for (const def of RENOWN_ACCESSORIES) {
            const model = ACCESSORIES.find(row => row.id === (def.slot === 'neck' ? 'bow-tie' : 'top-hat'))!;
            expect(facings(def), def.id).toEqual(facings(model));
        }
    });

    it('come off a Pokémon that is lying down', () => {
        for (const def of RENOWN_ACCESSORIES) {
            for (const animation of ['Sleep', 'Faint', 'Tumble']) {
                expect(facings(def, animation).every(pose => pose === null), `${def.id} in ${animation}`).toBe(true);
            }
        }
    });
});
