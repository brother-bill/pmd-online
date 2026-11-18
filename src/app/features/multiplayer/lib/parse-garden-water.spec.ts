import { WORLD_ACTIONS } from '@singularity/pmd-contracts';
import { MAX_ID_CHARS, parseGardenWater } from './parse';
import { GARDEN_WATER_ACTION } from './protocol';

/**
 * `gardenWater` (v2, doc 31 §2.4): a visitor's "I watered your flower" to
 * the owner whose plot they stand on. A party action only, inside
 * Trystero's id cap, and validated before the owner looks anything up.
 */
describe('gardenWater', () => {
    it('is a party action inside the 12-byte id cap, and never a world one', () => {
        expect(new TextEncoder().encode(GARDEN_WATER_ACTION).length).toBeLessThanOrEqual(12);
        for (const phase of Object.values(WORLD_ACTIONS)) expect(Object.keys(phase)).not.toContain(GARDEN_WATER_ACTION);
    });

    it('takes a room id and an instance id, and nothing else', () => {
        expect(parseGardenWater({ roomId: 'yard', instanceId: 'flowers_town_1-3' }))
            .toEqual({ roomId: 'yard', instanceId: 'flowers_town_1-3' });
        expect(parseGardenWater({ roomId: 'yard', instanceId: 'a', genes: '222+', stage: 'bloom' }))
            .toEqual({ roomId: 'yard', instanceId: 'a' });
    });

    it('drops anything a hostile peer could shape', () => {
        for (const raw of [
            null, 'gardenWater', [], {},
            { roomId: 'yard' }, { instanceId: 'a' },
            { roomId: '', instanceId: 'a' }, { roomId: 'yard', instanceId: '' },
            { roomId: 7, instanceId: 'a' }, { roomId: 'yard', instanceId: ['a'] },
            { roomId: 'yard', instanceId: 'x'.repeat(MAX_ID_CHARS + 1) },
        ]) {
            expect(parseGardenWater(raw)).toBeNull();
        }
    });
});
