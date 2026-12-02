import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BattleSfxService } from './battle-sfx.service';
import { AssetService } from '../asset.service';
import { SceneService } from '../scene/scene.service';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { FANFARE_PATHS } from '../../../shared/config/sfx-paths.config';
import { BALANCE } from '../../../shared/config/balance.config';

describe('battle impact audio', () => {
    function setup() {
        const cached = new Set<string>();
        const loader = new TestEventEmitter();
        const events = new TestEventEmitter();
        const list = new Set<{ key: string; xhrSettings: { timeout?: number } }>();
        const scene = {
            sys: { isActive: () => true },
            cache: { audio: { exists: (key: string) => cached.has(key) } },
            sound: { play: vi.fn() },
            events,
            load: {
                list,
                audio: vi.fn((key: string) => {
                    list.add({ key, xhrSettings: { timeout: 0 } });
                }),
                on: loader.on.bind(loader),
                off: loader.off.bind(loader),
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
        return { service: TestBed.inject(BattleSfxService), scene, loader, cached, events, list };
    }

    it('loads distinct super-effective and critical cues through Phaser', async () => {
        const { service, scene, loader, cached } = setup();
        service.playHit(1.4);
        service.playCritical();

        for (const key of ['DUN_Hit_Super_Effective', 'DUN_Slash']) {
            // One MP3 a sound, on every browser.
            expect(scene.load.audio).toHaveBeenCalledWith(key, `https://assets.tahatime.com/sound/battle/${key}.mp3`);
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
        const done = service.playAsset('fanfareItem', FANFARE_PATHS.item, { volume: 0.5 });

        expect(scene.load.audio).toHaveBeenCalledWith('fanfareItem', 'https://assets.tahatime.com/sound/fanfare/Item.mp3');
        cached.add('fanfareItem');
        loader.emit('complete');
        await done;
        expect(scene.sound.play).toHaveBeenCalledWith('fanfareItem', { volume: 0.5 });
    });

    it('a sound the CDN does not have costs one request: the 404 is negative-cached, never retried', async () => {
        const { service, scene, loader } = setup();
        service.playMove('Ember');
        // Phaser emits FILE_LOAD_ERROR with the file that failed.
        loader.emit('loaderror', { key: 'DUN_Ember' });
        await Promise.resolve();
        // The move's own sound failed, so its fallback is asked for once.
        expect(scene.load.audio.mock.calls.map(([key]) => key)).toEqual(['DUN_Ember', 'DUN_Attack']);
        loader.emit('loaderror', { key: 'DUN_Attack' });
        await Promise.resolve();

        service.playMove('Ember');
        await Promise.resolve();
        expect(scene.load.audio).toHaveBeenCalledTimes(2);
        expect(scene.sound.play).not.toHaveBeenCalled();
    });

    // docs/ios-compat-audit.md, F3: the file shares the scene's loader, so it
    // must never hang it, and the wait must end the way the file did.
    it('bounds the request it puts on the scene loader', () => {
        const { service, list } = setup();
        service.playMiss();
        expect([...list].map(file => file.xhrSettings.timeout)).toEqual([BALANCE.sceneLoading.fileTimeoutMs]);
    });

    it('is not settled by another file\'s error on the same loader', async () => {
        const { service, scene, loader, cached } = setup();
        const done = service.play('EVT_Roar');
        loader.emit('loaderror', { key: 'some-backdrop' });
        cached.add('EVT_Roar');
        loader.emit('complete');
        await done;
        expect(scene.sound.play).toHaveBeenCalledWith('EVT_Roar', { volume: 0.4 });
    });

    it('marks a key missing on its own error, and pays for it once', async () => {
        const { service, scene, loader } = setup();
        const done = service.play('EVT_Roar');
        loader.emit('loaderror', { key: 'EVT_Roar' });
        await done;
        await service.play('EVT_Roar');
        expect(scene.load.audio).toHaveBeenCalledOnce();
        expect(scene.sound.play).not.toHaveBeenCalled();
    });

    it('settles when the scene shuts down mid-load, and asks again on the next play', async () => {
        const { service, scene, events } = setup();
        const done = service.play('EVT_Roar');
        events.emit('shutdown');
        await done;
        void service.play('EVT_Roar');
        expect(scene.load.audio).toHaveBeenCalledTimes(2);
    });
});
