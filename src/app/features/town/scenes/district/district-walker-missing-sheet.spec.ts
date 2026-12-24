import { EventEmitter } from 'node:events';
import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssetService } from '../../../../core/services/asset.service';
import { HubWorldPlayer } from '../../../../core/scenes/hub-props/HubWorldPlayer';
import { SUBSTITUTE_SPRITE_ID } from '../../../../shared/lib/pokemon-sprite/sprite-fallback';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import { DistrictScene } from './district.scene';

/**
 * The square's walker boot when the leader's sprite has no manifest on the
 * CDN (#5083, Sentry PMD-ONLINE-G0): a save led by a shiny Trumbeak (sprite
 * 0732, `missing` in `src/testing/fixtures/sprite-sets.json`) loaded the
 * square to a black screen with music, chat and the HUD. `HubWorldPlayer.ready`
 * rejected with the manifest's 404, `waitForPlayerInitialization` passed it
 * on, and `onCreate` died with the camera still at alpha 0.
 *
 * A real walker over the fake scene, the walker's manifest a 404: the boot
 * step completes, with a body that falls back to the Substitute doll.
 */
function squareWithWalker(id: string) {
    TestBed.configureTestingModule({ providers: [
        { provide: AssetService, useValue: { getAssetUrl: (url: string) => url } },
    ] });
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk']));
    fake.coldManifest();
    fake.failLoads(`pokemon_${id}_manifest`);
    fake.seedJson(`pokemon_${SUBSTITUTE_SPRITE_ID}_manifest`,
        makeSpriteManifest(['Idle', 'Walk'], { id: SUBSTITUTE_SPRITE_ID, name: 'Missingno_', variants: ['0000', '0001'] }));
    const key = Object.assign(new EventEmitter(), { isDown: false });
    Object.assign(fake.scene, {
        events: new EventEmitter().setMaxListeners(0),
        input: { keyboard: {
            createCursorKeys: () => ({ up: key, down: key, left: key, right: key }),
            addKey: () => key,
        } },
        physics: { add: { existing: (sprite: object) => Object.assign(sprite, { body: {
            setSize: vi.fn(), setOffset: vi.fn(), setCollideWorldBounds: vi.fn(), setVelocity: vi.fn(),
        } }) } },
    });
    const player = TestBed.runInInjectionContext(() =>
        new HubWorldPlayer(fake.scene as Scene, 0, 0, id, ['Idle', 'Walk'], { shiny: true }));
    const scene = Object.assign(Object.create(DistrictScene.prototype) as DistrictScene, {
        descriptor: { key: 'HubWorldScene' },
        scene: { isActive: () => true },
        player,
    });
    return { fake, player, scene };
}

function waitForWalker(scene: DistrictScene, alive: () => boolean): Promise<void> {
    const method = Reflect.get(scene, 'waitForPlayerInitialization') as (alive: () => boolean) => Promise<void>;
    return Reflect.apply(method, scene, [alive]);
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe('DistrictScene walker boot with a leader sprite the CDN does not have', () => {
    it('completes instead of throwing, with a walker that stands in the square', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { fake, player, scene } = squareWithWalker('0732');

        await expect(waitForWalker(scene, () => true)).resolves.toBeUndefined();

        expect(player.isReady()).toBe(true);
        expect(player.sprite.scene).toBe(fake.scene);
        player.face('down');
        await vi.waitFor(() => expect(fake.sprites[1].played).toContain(`${SUBSTITUTE_SPRITE_ID}_0001_Idle_down`));
        player.destroy();
    });
});
