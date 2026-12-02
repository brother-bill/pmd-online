import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { join } from 'node:path';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { installFakeAudioContext, stubMediaElementPlayback } from '../../../../testing/fake-audio-context';
import { AssetService } from '../../../core/services/asset.service';
import { AudioGraphService } from '../../../core/services/audio-graph/audio-graph.service';
import { BattleSfxService } from '../../../core/services/battle-sfx/battle-sfx.service';
import { MusicService } from '../../../core/services/music/music.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { QUIZ_BGM, musicTrackSources } from '../../config/music-registry';
import { FANFARE_SOURCES, battleSfxSources } from '../../config/sfx-sources.config';
import { mediaAudioSupport, pickPlayableSource, type AudioSupport } from './playable-source';

/**
 * PMD-ONLINE-11, the second batch: the battle sounds, the fanfares and the
 * quiz music were Ogg only, and Safari on iOS before 18.4 decodes no Ogg, so
 * an iPhone on iOS 18.1 heard none of them. Each now names an MP3 twin
 * after its Ogg. These specs hold an iOS 18.1 device to the twin and every
 * other browser to the Ogg it fetched before.
 *
 * Both profiles are `canPlayType` answers, the one thing a browser says
 * about its formats. Phaser turns them into `game.device.audio`
 * (`Device.Audio`), and `mediaAudioSupport` reads them the same way for an
 * `<audio>` element of the game's own.
 */
const CDN = 'https://cdn.test';

/** iOS 18.1 Safari: MP3, AAC and WAV; no Ogg container at all (it came with 18.4). */
function ios181CanPlayType(type: string): string {
    return /^audio\/(mpeg|wav|x-m4a|aac|mp4)\b/.test(type) ? 'maybe' : '';
}

/** Desktop Chrome: every format here. */
function chromeCanPlayType(type: string): string {
    return type.startsWith('audio/') ? 'probably' : '';
}

const IOS_18_1: AudioSupport = mediaAudioSupport({ canPlayType: ios181CanPlayType });
const CHROME: AudioSupport = mediaAudioSupport({ canPlayType: chromeCanPlayType });

/**
 * Phaser's own picker, `AudioFile.getAudioURL`, the function its loader runs
 * on every `load.audio`. The suite runs on a Phaser test double, so the
 * installed Phaser's source module is required directly (as
 * `playable-source.spec.ts` does).
 */
const vendor = createRequire(join(process.cwd(), 'node_modules/phaser/package.json'));
const { getAudioURL } = vendor('./src/loader/filetypes/AudioFile.js') as {
    getAudioURL(game: unknown, urls: string | string[]): { url: string } | null;
};

function phaserPicks(urls: string | string[], audio: AudioSupport): string | null {
    return getAudioURL({ device: { audio } }, urls)?.url ?? null;
}

/** A scene whose loader records what `BattleSfxService` queues. */
function battleSfx() {
    const cached = new Set<string>();
    const loader = new TestEventEmitter();
    const audio = vi.fn<(key: string, urls: string | string[]) => void>();
    const scene = {
        sys: { isActive: () => true },
        cache: { audio: { exists: (key: string) => cached.has(key) } },
        sound: { play: vi.fn() },
        // Phaser's loader as BattleSfxService uses it: `on`/`off` for its
        // own key's FILE_LOAD_ERROR and COMPLETE, `list` for the request
        // time limit (docs/ios-compat-audit.md, F3).
        load: {
            audio,
            list: new Set<{ xhrSettings: { timeout?: number } }>(),
            on: loader.on.bind(loader),
            off: loader.off.bind(loader),
            once: loader.once.bind(loader),
            start: vi.fn(),
        },
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: SceneService, useValue: { getCurrentScene: () => scene } },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => `${CDN}/${path}` } },
        ],
    });
    return { service: TestBed.inject(BattleSfxService), audio, loader };
}

describe('iOS 18.1 plays the MP3 twin of an Ogg-only sound', () => {
    it('reads iOS 18.1 as a device without Ogg and with MP3, as Phaser does', () => {
        expect(IOS_18_1).toMatchObject({ ogg: false, opus: false, webm: false, mp3: true });
        expect(CHROME).toMatchObject({ ogg: true, mp3: true });
    });

    it('a battle sound: BattleSfxService queues the Ogg and its MP3, and Phaser fetches the MP3 on iOS 18.1', () => {
        const { service, audio } = battleSfx();
        service.playMove('Ember');

        const [key, urls] = audio.mock.calls[0];
        expect(key).toBe('DUN_Ember');
        expect(urls).toEqual([`${CDN}/sound/battle/DUN_Ember.ogg`, `${CDN}/sound/battle/DUN_Ember.mp3`]);
        // Before: the Ogg alone, which left iOS nothing to load.
        expect(phaserPicks(`${CDN}/sound/battle/DUN_Ember.ogg`, IOS_18_1)).toBeNull();
        expect(phaserPicks(urls, IOS_18_1)).toBe(`${CDN}/sound/battle/DUN_Ember.mp3`);
        // Every other browser fetches the Ogg it always did.
        expect(phaserPicks(urls, CHROME)).toBe(`${CDN}/sound/battle/DUN_Ember.ogg`);
        expect(pickPlayableSource(battleSfxSources('DUN_Ember'), IOS_18_1)).toBe('sound/battle/DUN_Ember.mp3');
    });

    it('a battle twin not uploaded yet costs one request per key: the 404 is negative-cached, never retried', async () => {
        const { service, audio, loader } = battleSfx();
        service.playMove('Ember');
        // Phaser emits FILE_LOAD_ERROR with the file that failed.
        loader.emit('loaderror', { key: 'DUN_Ember' });
        await Promise.resolve();
        // The move's own sound failed, so its fallback is asked for once, as before.
        expect(audio.mock.calls.map(([key]) => key)).toEqual(['DUN_Ember', 'DUN_Attack']);
        loader.emit('loaderror', { key: 'DUN_Attack' });
        await Promise.resolve();

        service.playMove('Ember');
        await Promise.resolve();
        expect(audio).toHaveBeenCalledTimes(2);
    });

    it('a fanfare: playAsset queues the Ogg and its MP3, and Phaser fetches the MP3 on iOS 18.1', () => {
        const { service, audio } = battleSfx();
        void service.playAsset('fanfareLevelUp', FANFARE_SOURCES.levelUp, { volume: 0.25 });

        const [key, urls] = audio.mock.calls[0];
        expect(key).toBe('fanfareLevelUp');
        expect(phaserPicks(urls, IOS_18_1)).toBe(`${CDN}/sound/fanfare/LevelUp.mp3`);
        expect(phaserPicks(urls, CHROME)).toBe(`${CDN}/sound/fanfare/LevelUp.ogg`);
        for (const [name, sources] of Object.entries(FANFARE_SOURCES)) {
            expect(pickPlayableSource(sources, IOS_18_1), name).toMatch(/^sound\/fanfare\/\w+\.mp3$/);
            expect(pickPlayableSource(sources, CHROME), name).toBe(sources[0]);
        }
    });

    describe('the quiz music, through its own <audio> element', () => {
        let restore: (() => void)[] = [];

        afterEach(() => {
            for (const undo of restore.reverse()) undo();
            restore = [];
            vi.restoreAllMocks();
        });

        async function quizElementSrc(canPlayType?: (type: string) => string): Promise<string> {
            const audio = installFakeAudioContext();
            restore.push(() => audio.restore(), stubMediaElementPlayback());
            if (canPlayType) {
                vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation(canPlayType as (type: string) => CanPlayTypeResult);
            }
            await TestBed.inject(AudioGraphService).unlock();
            await TestBed.inject(MusicService).play(QUIZ_BGM);
            const source = audio.context().sources.at(-1);
            if (!source) throw new Error('the quiz music was never routed');
            return source.mediaElement.src;
        }

        it('names the Ogg and then its MP3 twin', () => {
            expect(musicTrackSources(QUIZ_BGM)).toEqual([
                'feature/personality-quiz/quiz-music.ogg',
                'feature/personality-quiz/quiz-music.mp3',
            ]);
        });

        it('streams the MP3 on iOS 18.1', async () => {
            expect(await quizElementSrc(ios181CanPlayType)).toMatch(/\/feature\/personality-quiz\/quiz-music\.mp3$/);
        });

        it('streams the Ogg wherever it plays', async () => {
            expect(await quizElementSrc(chromeCanPlayType)).toMatch(/\/feature\/personality-quiz\/quiz-music\.ogg$/);
        });

        it('streams the Ogg on an element that answers no format at all (jsdom), as it always did', async () => {
            expect(await quizElementSrc()).toMatch(/\/feature\/personality-quiz\/quiz-music\.ogg$/);
        });
    });
});
