import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BattleSfxService } from './battle-sfx.service';
import { AssetService } from '../asset.service';
import { SceneService } from '../scene/scene.service';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { FANFARE_SOURCES } from '../../../shared/config/sfx-sources.config';

describe('battle impact audio', () => {
    function setup() {
        const cached = new Set<string>();
        const loader = new TestEventEmitter();
        const scene = {
            sys: { isActive: () => true },
            cache: { audio: { exists: (key: string) => cached.has(key) } },
            sound: { play: vi.fn() },
            load: {
                audio: vi.fn(),
                once: loader.once.bind(loader),
                start: vi.fn(),
            },
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: SceneService, useValue: { getCurrentScene: () => scene } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://assets.tahatime.com/${path}` } },
            ],
        });
        return { service: TestBed.inject(BattleSfxService), scene, loader, cached };
    }

    it('loads distinct super-effective and critical cues through Phaser', async () => {
        const { service, scene, loader, cached } = setup();
        service.playHit(1.4);
        service.playCritical();

        for (const key of ['DUN_Hit_Super_Effective', 'DUN_Slash']) {
            // The Ogg, then its MP3 twin for a browser without Ogg (iOS before 18.4).
            expect(scene.load.audio).toHaveBeenCalledWith(key, [
                `https://assets.tahatime.com/sound/battle/${key}.ogg`,
                `https://assets.tahatime.com/sound/battle/${key}.mp3`,
            ]);
            cached.add(key);
        }
        expect(scene.sound.play).not.toHaveBeenCalled();
        loader.emit('complete');
        await Promise.resolve();

        expect(scene.sound.play.mock.calls.map(([key]) => key)).toEqual([
            'DUN_Hit_Super_Effective', 'DUN_Slash',
        ]);
        // Uses the service's existing mix level; Phaser applies master/SFX gain.
        expect(scene.sound.play).toHaveBeenCalledWith('DUN_Slash', { volume: 0.4 });
    });

    it('reuses cached critical audio and respects an inactive scene', async () => {
        const { service, scene, cached } = setup();
        cached.add('DUN_Slash');
        service.playCritical();
        await Promise.resolve();
        expect(scene.sound.play).toHaveBeenCalledOnce();
        expect(scene.load.start).not.toHaveBeenCalled();

        scene.sys.isActive = () => false;
        service.playCritical();
        await Promise.resolve();
        expect(scene.sound.play).toHaveBeenCalledOnce();
    });

    it('plays a one-shot from outside sound/battle by its own path and key', async () => {
        const { service, scene, loader, cached } = setup();
        const done = service.playAsset('fanfareItem', FANFARE_SOURCES.item, { volume: 0.5 });

        expect(scene.load.audio).toHaveBeenCalledWith('fanfareItem', [
            'https://assets.tahatime.com/sound/fanfare/Item.ogg',
            'https://assets.tahatime.com/sound/fanfare/Item.mp3',
        ]);
        cached.add('fanfareItem');
        loader.emit('complete');
        await done;
        expect(scene.sound.play).toHaveBeenCalledWith('fanfareItem', { volume: 0.5 });
    });

    it('loads a one-shot named by one path from that path alone', () => {
        const { service, scene } = setup();
        void service.playAsset('fanfareRewardJingle', 'sound/fanfare/blue_rescue_team/2-8-jingle-reward.mp3');
        expect(scene.load.audio).toHaveBeenCalledWith('fanfareRewardJingle', [
            'https://assets.tahatime.com/sound/fanfare/blue_rescue_team/2-8-jingle-reward.mp3',
        ]);
    });
});
