import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
import type { ColosseumHudActions } from '../services/colosseum-hud.store';
import { COLOSSEUM_SPEED_STORAGE_KEY, ColosseumSpeedService } from '../services/colosseum-speed.service';
import { ColosseumScene } from './colosseum.scene';
import { hearVisits } from '../../../../testing/heard-visits';

/**
 * The bout speed at the arena's door (doc 64 §2.4): a visit starts at the
 * player's stored pick, or 1x, and only a press on the scoreboard stores one.
 */

/** Enter the arena: the real `onCreate`, stopped once the HUD's actions are bound. */
async function enter() {
    let actions!: ColosseumHudActions;
    const scene = Object.assign(Object.create(ColosseumScene.prototype), {
        visitId: 0,
        visits: hearVisits().visits,
        speedChoice: TestBed.inject(ColosseumSpeedService),
        particleLoader: { initFromCache: vi.fn() },
        sheetLoader: { initFromCache: vi.fn() },
        cameras: { main: { setBackgroundColor: vi.fn() } },
        presenter: null,
        hud: {
            bind: (a: ColosseumHudActions) => { actions = a; },
            setStage: () => { throw new Error('past the actions'); },
            watch: () => null,
        },
    });
    await expect((Reflect.get(ColosseumScene.prototype, 'onCreate') as () => Promise<void>).call(scene)).rejects.toThrow('past the actions');
    return { scene: scene as Pick<ColosseumScene, 'debugColosseumSpeed'> & { speed: number }, actions };
}

describe('the arena opens at the player’s speed', () => {
    it('is 1x until they pick one', async () => {
        expect((await enter()).scene.speed).toBe(1);
        expect(localStorage.getItem(COLOSSEUM_SPEED_STORAGE_KEY)).toBeNull();
    });

    it('a press on the scoreboard is the speed now, and the next visit’s', async () => {
        const { scene, actions } = await enter();
        actions.setSpeed(3);
        expect(scene.speed).toBe(3);
        expect((await enter()).scene.speed).toBe(3);
        // And after a reload: a new session reads it off the device.
        TestBed.resetTestingModule();
        expect((await enter()).scene.speed).toBe(3);
    });

    it('the test API’s speed is this visit’s only', async () => {
        const { scene } = await enter();
        scene.debugColosseumSpeed(2);
        expect(scene.speed).toBe(2);
        expect((await enter()).scene.speed).toBe(1);
    });
});
