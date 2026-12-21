import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { Scene } from 'phaser';
import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { EnemyEntity } from './enemy-entity';
import { createEntityStats } from './entity-stats-factory';

/**
 * An ally redrawn with another driver (Relic Song, `swapVisual`) keeps its
 * look: the pieces it wore AND the player's nudges on them (parent #7316),
 * handed to the new driver before its sprites mount. The leader's copy is
 * `dungeon-player-appearance.spec.ts`.
 */
function stubDriver(look?: { ids: string[]; fit?: Record<string, unknown> }) {
    const sprite = () => ({ x: 10, y: 20, scene: {}, destroy: vi.fn(), setPosition: vi.fn() });
    return {
        setAccessories: vi.fn((ids: readonly string[]) => [...ids]),
        ...(look ? { getAccessories: () => look.ids } : {}),
        ...(look?.fit ? { getAccessoryFit: () => look.fit } : {}),
        setShadowTone: vi.fn(),
        initSprites: vi.fn(() => ({ sprite: sprite(), shadow: sprite() })),
        ensureAnimations: vi.fn(),
        setIdle: vi.fn(),
    };
}

function body(driver: ReturnType<typeof stubDriver>) {
    const scene = { tweens: { killTweensOf: vi.fn() } } as unknown as Scene;
    return new EnemyEntity('e-1', 'Meloetta', '0648', { x: 1, y: 1 }, scene,
        driver as unknown as IDungeonAnimationDriver, createEntityStats('Meloetta', 5), ['Tackle']);
}

describe('EnemyEntity.swapVisual keeps the look', () => {
    it('copies the pieces and their nudges onto the new driver before its sprites mount', () => {
        const fit = { neck: { x: -2, y: 1, rotation: 0, layer: 'behind' } };
        const entity = body(stubDriver({ ids: ['gold-pendant'], fit }));
        const next = stubDriver();
        entity.swapVisual(next as unknown as IDungeonAnimationDriver);
        expect(next.setAccessories).toHaveBeenCalledExactlyOnceWith(['gold-pendant'], fit);
        expect(next.setAccessories.mock.invocationCallOrder[0])
            .toBeLessThan(next.initSprites.mock.invocationCallOrder[0]);
    });

    it('draws no nudge when the old driver kept none', () => {
        const entity = body(stubDriver({ ids: ['straw-hat'] }));
        const next = stubDriver();
        entity.swapVisual(next as unknown as IDungeonAnimationDriver);
        expect(next.setAccessories).toHaveBeenCalledExactlyOnceWith(['straw-hat'], undefined);
    });
});
