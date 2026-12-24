import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
import { BALANCE } from '../../../shared/config/balance.config';
import { ColosseumScene } from './colosseum.scene';

/**
 * The arena over the Champion screen (doc 64 polish, finding 3): the gong
 * sounds once and shivers, and the whole house cheers again and again until
 * Continue. Reduced motion keeps the sound and moves nothing.
 */

const { cheerEveryMs, gongVolume } = BALANCE.colosseumPresenter.champion;

function night(reducedMotion: boolean) {
    let champion = true;
    const again: { delay: number; loop: boolean; callback: () => void; remove: ReturnType<typeof vi.fn> }[] = [];
    const scene = Object.assign(Object.create(ColosseumScene.prototype), {
        reducedMotion,
        gong: { x: 300 },
        battleSfx: { play: vi.fn(async () => undefined) },
        crowd: { emote: vi.fn() },
        cheer: vi.fn(),
        tweens: { add: vi.fn() },
        time: {
            addEvent: (config: { delay: number; loop: boolean; callback: () => void }) => {
                const event = { ...config, remove: vi.fn() };
                again.push(event);
                return event;
            },
        },
        hud: { champion: () => champion },
    });
    (Reflect.get(ColosseumScene.prototype, 'championNight') as () => void).call(scene);
    return { scene, again, goOn: () => (champion = false) };
}

describe('the arena on a champion', () => {
    it('strikes the gong once and cheers until Continue', () => {
        const { scene, again, goOn } = night(false);
        expect(scene.battleSfx.play).toHaveBeenCalledExactlyOnceWith('DUN_Heal_Bell', { volume: gongVolume });
        expect(scene.tweens.add).toHaveBeenCalledTimes(1);
        expect(scene.cheer).toHaveBeenCalledExactlyOnceWith(1);
        expect(again).toHaveLength(1);
        expect(again[0]).toMatchObject({ delay: cheerEveryMs, loop: true });

        again[0]!.callback();
        expect(scene.cheer).toHaveBeenCalledTimes(2);

        goOn();
        again[0]!.callback();
        expect(scene.cheer).toHaveBeenCalledTimes(2);
        expect(again[0]!.remove).toHaveBeenCalledTimes(1);
        expect(scene.battleSfx.play).toHaveBeenCalledTimes(1);
    });

    it('under reduced motion sounds the gong and shows the emotes once, and moves nothing', () => {
        const { scene, again } = night(true);
        expect(scene.battleSfx.play).toHaveBeenCalledTimes(1);
        expect(scene.crowd.emote).toHaveBeenCalledTimes(1);
        expect(scene.tweens.add).not.toHaveBeenCalled();
        expect(again).toEqual([]);
    });
});
