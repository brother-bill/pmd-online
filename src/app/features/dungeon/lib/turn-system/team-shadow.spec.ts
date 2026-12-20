import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { Scene } from 'phaser';
import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { EnemyEntity } from './enemy-entity';
import { createEntityStats } from './entity-stats-factory';

/**
 * Team shadows (Discord 2026-12-12, owner 2026-12-19): a body on the
 * leader's side stands on a yellow shadow, a wild one on black
 * (`entity-shadow.config.ts`). A party partner, an escort and a guest are all
 * an `EnemyEntity` with `isAlly` set right after it is built, so the flag is
 * what paints the shadow; the driver's own paint is
 * `pmd-animation-driver.spec.ts`, and the leader's `dungeon-player-appearance.spec.ts`.
 */
function stubDriver() {
    const sprite = () => ({ x: 10, y: 20, scene: {}, destroy: vi.fn(), setPosition: vi.fn() });
    return {
        setShadowTone: vi.fn(),
        initSprites: vi.fn(() => ({ sprite: sprite(), shadow: sprite() })),
        ensureAnimations: vi.fn(),
        setIdle: vi.fn(),
    };
}

function body(driver = stubDriver()) {
    const scene = { tweens: { killTweensOf: vi.fn() } } as unknown as Scene;
    const entity = new EnemyEntity('e-1', 'Rattata', '0019', { x: 1, y: 1 }, scene,
        driver as unknown as IDungeonAnimationDriver, createEntityStats('Rattata', 5), ['Tackle']);
    return { entity, driver };
}

describe('team shadows on dungeon bodies', () => {
    it('leaves a wild Pokémon on the plain black shadow', () => {
        const { entity, driver } = body();
        expect(entity.isAlly).toBe(false);
        expect(driver.setShadowTone).not.toHaveBeenCalled();
    });

    it('paints an ally on the team shadow, and back when the flag is cleared', () => {
        const { entity, driver } = body();
        entity.isAlly = true;
        expect(entity.isAlly).toBe(true);
        expect(driver.setShadowTone).toHaveBeenLastCalledWith('team');
        entity.isAlly = false;
        expect(driver.setShadowTone).toHaveBeenLastCalledWith('plain');
    });

    it('carries the side to a replacement body before its sprites mount (Relic Song)', () => {
        const { entity } = body();
        entity.isAlly = true;
        const next = stubDriver();
        entity.swapVisual(next as unknown as IDungeonAnimationDriver);
        expect(next.setShadowTone).toHaveBeenCalledExactlyOnceWith('team');
        expect(next.setShadowTone.mock.invocationCallOrder[0])
            .toBeLessThan(next.initSprites.mock.invocationCallOrder[0]);
    });

    it('keeps a swapped wild body plain', () => {
        const { entity } = body();
        const next = stubDriver();
        entity.swapVisual(next as unknown as IDungeonAnimationDriver);
        expect(next.setShadowTone).toHaveBeenCalledExactlyOnceWith('plain');
    });

    it('survives a body built without its constructor (no driver, nothing to paint)', () => {
        const bare = Object.assign(Object.create(EnemyEntity.prototype) as EnemyEntity, { isAlly: true });
        expect(bare.isAlly).toBe(true);
    });
});
