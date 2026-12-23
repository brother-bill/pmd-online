import { describe, expect, it } from 'vitest';

import { departmentOf } from './wares-departments';

describe('Sudowoodo\'s departments', () => {
    it('sells a thing where a buyer would look for it, whatever else its name says', () => {
        const at = {
            seats: ['couch', 'beanbag', 'padded stool'], beds: ['pillow', 'bunk bed', 'pillow flower'], tables: ['desk', 'bedside table', 'kitchen island'],
            storage: ['bookcase', 'storage box', 'clothes hanger'], lights: ['neon flower', 'wall lamp', 'lantern'], walls: ['cat painting', 'wall clock', 'door', 'childrens drawing'],
            floors: ['carpet', 'yoga mat'], plants: ['cactus', 'vase with flowers', 'tree'], kitchen: ['cutting board', 'kitchen cabinet', 'mug'], food: ['ice cream', 'bread', 'food package'],
            bath: ['ironing board', 'towel', 'washing machine'], electronics: ['laptop', 'pc monitor', 'vinyl player'], books: ['book', 'magazine', 'pencil'],
            play: ['toy cat', 'ping pong table', 'dumbbell'], clothes: ['folded t shirt', 'skein of thread'], pets: ['pet bed', 'cat tree', 'birdhouse'], work: ['wrench', 'cash register', ''],
        };
        for (const [department, kinds] of Object.entries(at)) for (const kind of kinds) expect(departmentOf(kind), kind).toBe(department);
    });
});
