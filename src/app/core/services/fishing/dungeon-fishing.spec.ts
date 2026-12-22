import { TestBed } from '@angular/core/testing';
import { DUNGEON_FISHING } from './dungeon-fishing';

describe('DUNGEON_FISHING without a provider (doc 27 §2.3)', () => {
    it('has no rod', async () => {
        await expect(TestBed.inject(DUNGEON_FISHING).hasRod()).resolves.toBe(false);
    });

    it('answers a cast with no-rod', async () => {
        const spot = { dungeonId: 'tiny-woods', floor: 1, seed: 7 };
        await expect(TestBed.inject(DUNGEON_FISHING).cast(spot)).resolves.toEqual({ kind: 'no-rod' });
    });
});
