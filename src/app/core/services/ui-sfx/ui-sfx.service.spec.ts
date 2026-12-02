import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { UiSfxService } from './ui-sfx.service';
import type { UiSfxScene } from './ui-sfx.service';
import { AssetService } from '../asset.service';
import { SceneService } from '../scene/scene.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { UI_SFX_ASSETS } from '../../../shared/config/ui-sfx.config';

/**
 * PMD-ONLINE-11: `Audio key "menuClick" not found in cache`, thrown by the
 * quiz's raw `sound.play` on a press that came before the blip had loaded,
 * and the throw stopped the quiz from showing its next question. The fake
 * below has Phaser's semantics where they matter: `sound.play` throws on a
 * key the cache lacks, and the cache is the one the late load fills. The
 * network is a stubbed `fetch` whose answers the test hands out.
 */

interface PendingFetch {
    url: string;
    signal?: AbortSignal;
    answer(status?: number): void;
}

function stubFetch() {
    const pending: PendingFetch[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(
            (url: string, init?: RequestInit) =>
                new Promise<Response>(resolve => {
                    pending.push({
                        url,
                        signal: init?.signal ?? undefined,
                        answer: (status = 200) =>
                            resolve({
                                ok: status >= 200 && status < 300,
                                status,
                                arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
                            } as Response),
                    });
                }),
        ),
    );
    return pending;
}

function fakeScene(
    cached: string[] = [],
    { webAudio = true, deviceAudio }: { webAudio?: boolean; deviceAudio?: Record<string, boolean> } = {},
) {
    const keys = new Map<string, unknown>(cached.map(key => [key, {}]));
    const plays: { key: string; volume?: number }[] = [];
    const decodeAudioData = vi.fn((data: ArrayBuffer) => Promise.resolve({ decoded: data } as unknown as AudioBuffer));
    const scene = {
        cache: {
            audio: {
                exists: (key: string) => keys.has(key),
                add: vi.fn((key: string, data: unknown) => void keys.set(key, data)),
            },
        },
        sound: {
            ...(webAudio ? { context: { decodeAudioData } } : {}),
            // Phaser's `game.device.audio`, the flags its loader picks a source by.
            ...(deviceAudio ? { game: { device: { audio: deviceAudio } } } : {}),
            play: vi.fn((key: string, opts?: { volume?: number }) => {
                if (!keys.has(key)) throw new Error(`Audio key "${key}" not found in cache`);
                plays.push({ key, volume: opts?.volume });
                return true;
            }),
        },
    };
    return { scene: scene as unknown as UiSfxScene, raw: scene, plays, decodeAudioData };
}

function setup(current?: UiSfxScene) {
    TestBed.configureTestingModule({
        providers: [
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
            { provide: SceneService, useValue: { getCurrentScene: () => current } },
        ],
    });
    return TestBed.inject(UiSfxService);
}

/** Let the fetch → arrayBuffer → decode → cache chain run. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('UiSfxService — a UI blip never throws into a click', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        TestBed.resetTestingModule();
    });

    it('plays a cached key at the volume asked for, with no request', () => {
        const pending = stubFetch();
        const { scene, plays } = fakeScene(['menuClick']);
        const sfx = setup();

        expect(sfx.play('menuClick', { volume: 0.33 }, scene)).toBe(true);
        expect(plays).toEqual([{ key: 'menuClick', volume: 0.33 }]);
        expect(pending).toEqual([]);
    });

    it('does not throw on a missing key, plays nothing, and loads it late into the cache', async () => {
        const pending = stubFetch();
        const { scene, raw, plays, decodeAudioData } = fakeScene();
        const sfx = setup();

        expect(() => sfx.play('menuClick', undefined, scene)).not.toThrow();
        expect(raw.sound.play).not.toHaveBeenCalled();
        expect(pending.map(p => p.url)).toEqual([`https://cdn.test/${UI_SFX_ASSETS.menuClick[0]}`]);
        expect(pending[0].signal).toBeInstanceOf(AbortSignal);

        // The blip that missed is dropped, not played on arrival…
        pending[0].answer();
        await settle();
        expect(decodeAudioData).toHaveBeenCalledTimes(1);
        expect(raw.cache.audio.add).toHaveBeenCalledWith('menuClick', expect.anything());
        expect(plays).toEqual([]);
        // …and the next press has it.
        expect(sfx.play('menuClick', undefined, scene)).toBe(true);
        expect(plays.map(p => p.key)).toEqual(['menuClick']);
    });

    it('loads the source Phaser would pick: the MP3 on an iPhone before iOS 18.4, the Ogg elsewhere', async () => {
        const pending = stubFetch();
        const iPhone = fakeScene([], { deviceAudio: { ogg: false, mp3: true, m4a: true } });
        const desktop = fakeScene([], { deviceAudio: { ogg: true, mp3: true } });
        const sfx = setup();

        sfx.play('textSpeak', undefined, iPhone.scene);
        sfx.play('menuCancel', undefined, desktop.scene);

        expect(pending.map(p => p.url)).toEqual([
            'https://cdn.test/sound/menu/Speak.mp3',
            'https://cdn.test/sound/menu/Cancel.ogg',
        ]);
        pending[0].answer();
        await settle();
        expect(iPhone.raw.cache.audio.add).toHaveBeenCalledWith('textSpeak', expect.anything());
    });

    it('fetches nothing on a device that plays none of the sources', () => {
        const pending = stubFetch();
        const { scene } = fakeScene([], { deviceAudio: { ogg: false, mp3: false } });
        const sfx = setup();

        expect(sfx.play('menuSelect', undefined, scene)).toBe(false);
        expect(pending).toEqual([]);
    });

    it('asks for a missing key once while its load is in flight (a stalled request)', () => {
        const pending = stubFetch();
        const { scene } = fakeScene();
        const sfx = setup();

        for (let press = 0; press < 5; press++) expect(sfx.play('menuClick', undefined, scene)).toBe(false);

        expect(pending).toHaveLength(1);
    });

    it(`gives up on a file that keeps failing after ${BALANCE.uiSfxLateLoad.attempts} tries`, async () => {
        const pending = stubFetch();
        const { scene } = fakeScene();
        const sfx = setup();

        for (let press = 0; press < BALANCE.uiSfxLateLoad.attempts + 3; press++) {
            expect(sfx.play('menuConfirm', undefined, scene)).toBe(false);
            pending.at(-1)?.answer(404);
            await settle();
        }

        expect(pending).toHaveLength(BALANCE.uiSfxLateLoad.attempts);
    });

    it('a file that fails to decode is a failed try, not a throw', async () => {
        const pending = stubFetch();
        const { scene, decodeAudioData, raw } = fakeScene();
        decodeAudioData.mockRejectedValueOnce(new DOMException('Unable to decode', 'EncodingError'));
        const sfx = setup();

        sfx.play('menuClick', undefined, scene);
        pending[0].answer();
        await settle();

        expect(raw.cache.audio.add).not.toHaveBeenCalled();
        sfx.play('menuClick', undefined, scene);
        expect(pending).toHaveLength(2);
    });

    it('loads nothing without Web Audio, and nothing it does not own (the kitchen queues its own)', () => {
        const pending = stubFetch();
        const sfx = setup();

        expect(sfx.play('menuClick', undefined, fakeScene([], { webAudio: false }).scene)).toBe(false);
        expect(sfx.play('kitchenSizzle', undefined, fakeScene().scene)).toBe(false);
        expect(pending).toEqual([]);
    });

    it('plays on the current scene when none is passed, and does nothing with no scene', () => {
        const { scene, plays } = fakeScene(['menuSelect']);
        expect(setup(scene).play('menuSelect')).toBe(true);
        expect(plays.map(p => p.key)).toEqual(['menuSelect']);

        TestBed.resetTestingModule();
        expect(setup(undefined).play('menuSelect')).toBe(false);
    });

    it('swallows a backend that throws on a key it holds', () => {
        const { scene, raw } = fakeScene(['menuSelect']);
        raw.sound.play.mockImplementationOnce(() => {
            throw new Error('decode failed');
        });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const sfx = setup();

        expect(() => sfx.play('menuSelect', undefined, scene)).not.toThrow();
        warn.mockRestore();
    });
});

/**
 * The guard is ONE place, not one per call: the quiz's raw `sound.play`
 * survived beside the main menu's own `cache.audio.exists` check because each
 * call site guarded itself (or did not). Every UI blip goes through
 * `UiSfxService.play`, and a raw `sound.play('<UI key>'` anywhere fails here.
 */
describe('UI blips play through UiSfxService only', () => {
    const SRC = join(import.meta.dirname, '../../../..');

    function sourceFiles(dir: string): string[] {
        return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) return sourceFiles(full);
            return entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')
                ? [full]
                : [];
        });
    }

    it('no source plays a UI key straight on a sound manager', () => {
        const keys = Object.keys(UI_SFX_ASSETS).join('|');
        const raw = new RegExp(`sound\\.(play|add)\\(\\s*['"\`](${keys})['"\`]`);
        const offenders = sourceFiles(SRC).filter(file => raw.test(readFileSync(file, 'utf8')));

        expect(
            offenders.map(file => file.replace(`${SRC}/`, '')),
            'play a UI blip with UiSfxService.play: a raw sound.play throws when the key has not loaded',
        ).toEqual([]);
    });
});
