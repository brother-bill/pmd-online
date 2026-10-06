import { describe, expect, it, vi } from 'vitest';

import { PhaserLoopPark } from './phaser-park';

describe('PhaserLoopPark', () => {
    it('sleeps the game loop and wakes that same loop, once', () => {
        const loop = { sleep: vi.fn(), wake: vi.fn() };
        const park = new PhaserLoopPark();
        park.park({ loop });
        expect(loop.sleep).toHaveBeenCalledOnce();
        park.wake();
        park.wake();
        expect(loop.wake).toHaveBeenCalledOnce();
    });

    it('does nothing without a game, or a game with no loop', () => {
        const park = new PhaserLoopPark();
        park.park(undefined);
        park.park({});
        expect(() => park.wake()).not.toThrow();
    });
});
