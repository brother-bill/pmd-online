import { TestBed } from '@angular/core/testing';

import { BALANCE } from '../../../shared/config/balance.config';
import { installFakeAudioContext, type FakeAudioHarness } from '../../../../testing/fake-audio-context';
import { AudioGraphService } from '../audio-graph/audio-graph.service';
import { MusicService } from './music.service';

/**
 * Synchronized playback for the Stadium (doc 26 §10.6): start at a position
 * computed after the file is ready, report a refusal instead of parking it,
 * and never let an operation that was superseded touch the element.
 *
 * jsdom's media element has no clock, no network and no autoplay policy, so
 * every element `new Audio()` makes here is a scripted one: its ready state,
 * its pause state and what `play()` does are the test's to set.
 */
interface FakeMedia {
    el: HTMLAudioElement;
    readyState: number;
    paused: boolean;
    ended: boolean;
    seeking: boolean;
    duration: number;
    currentTime: number;
    error: { code: number } | null;
    /** Every currentTime the service wrote, in seconds. */
    seeks: number[];
    play: () => Promise<void>;
    playCalls: number;
    /** Reach HAVE_METADATA and say so, as a browser would. */
    metadata(): void;
}

interface ScriptedAudio {
    created: FakeMedia[];
    /**
     * What the NEXT element starts as (a fresh element has no metadata yet),
     * and, when set, what its `play()` does — `play()` calls it before a test
     * could reach the element.
     */
    defaults: { readyState: number; play?: (media: FakeMedia) => Promise<void> };
    restore: () => void;
}

function installScriptedAudio(): ScriptedAudio {
    const created: FakeMedia[] = [];
    const defaults: ScriptedAudio['defaults'] = { readyState: 4 };
    vi.stubGlobal('Audio', function FakeAudio(): HTMLAudioElement {
        const el = document.createElement('audio');
        const scripted = defaults.play;
        const media: FakeMedia = {
            el,
            readyState: defaults.readyState,
            paused: true,
            ended: false,
            seeking: false,
            duration: 154,
            currentTime: 0,
            error: null,
            seeks: [],
            playCalls: 0,
            play: async () => {
                if (scripted) return scripted(media);
                media.paused = false;
            },
            metadata: () => {
                media.readyState = Math.max(media.readyState, 1);
                el.dispatchEvent(new Event('loadedmetadata'));
            },
        };
        const prop = (key: 'readyState' | 'paused' | 'ended' | 'seeking' | 'duration' | 'error') =>
            Object.defineProperty(el, key, { configurable: true, get: () => media[key] });
        (['readyState', 'paused', 'ended', 'seeking', 'duration', 'error'] as const).forEach(prop);
        Object.defineProperty(el, 'currentTime', {
            configurable: true,
            get: () => media.currentTime,
            set: (value: number) => {
                media.currentTime = value;
                media.seeks.push(value);
            },
        });
        el.play = () => {
            media.playCalls++;
            return media.play();
        };
        el.pause = () => {
            media.paused = true;
        };
        el.load = () => undefined;
        created.push(media);
        return el;
    });
    return { created, defaults, restore: () => vi.unstubAllGlobals() };
}

function blocked(): Promise<void> {
    return Promise.reject(new DOMException('no gesture yet', 'NotAllowedError'));
}

describe('MusicService: synchronized playback', () => {
    const TRACK = 'custom/stadium-rave';
    let audio: ScriptedAudio;
    let graphAudio: FakeAudioHarness;
    let music: MusicService;

    beforeEach(() => {
        localStorage.clear();
        graphAudio = installFakeAudioContext();
        audio = installScriptedAudio();
        music = TestBed.inject(MusicService);
    });

    afterEach(() => {
        audio.restore();
        graphAudio.restore();
        vi.useRealTimers();
    });

    const last = () => audio.created.at(-1)!;

    it('seeks the ambience that is already playing the track, in place', async () => {
        await music.play(TRACK, { loop: true });
        const ambience = last();
        ambience.currentTime = 37;
        expect(ambience.el.loop).toBe(true);

        const result = await music.startSynced(TRACK, () => 1_500);

        expect(result).toBe('playing');
        expect(audio.created).toHaveLength(1);
        expect(ambience.currentTime).toBe(1.5);
        // A run is one pass of the song, not a loop.
        expect(ambience.el.loop).toBe(false);
        expect(music.syncedHealth()).toBe('playing');
        expect(music.positionMs()).toBe(1_500);
    });

    it('reads the position after metadata arrives, not when it was asked', async () => {
        let shared = 30_000;
        audio.defaults.readyState = 0;
        const pending = music.startSynced(TRACK, () => shared);
        const el = last();
        await Promise.resolve();
        expect(el.seeks).toEqual([]);

        shared = 32_450;
        el.metadata();
        expect(await pending).toBe('playing');
        expect(el.seeks).toEqual([32.45]);
    });

    it('waits on a fresh element’s metadata before seeking', async () => {
        audio.defaults.readyState = 0;
        const pending = music.startSynced(TRACK, () => 5_000);
        const el = last();
        await Promise.resolve();
        expect(el.seeks).toEqual([]);
        el.metadata();
        expect(await pending).toBe('playing');
        expect(el.seeks.at(-1)).toBe(5);
    });

    it('gives up on metadata that never comes, as a failure', async () => {
        vi.useFakeTimers();
        await music.play(TRACK);
        last().readyState = 0;
        last().paused = true;
        const pending = music.startSynced(TRACK, () => 0);
        await vi.advanceTimersByTimeAsync(BALANCE.stadiumSync.audioMetadataTimeoutMs + 1);
        expect(await pending).toBe('failed');
    });

    it('reports an autoplay refusal as blocked — and does NOT park it for any gesture', async () => {
        const pending = music.startSynced(TRACK, () => 0);
        const el = last();
        el.play = blocked;
        expect(await pending).toBe('blocked');

        // The run owns the retry: a stray click must not restart the track.
        window.dispatchEvent(new Event('pointerdown'));
        await Promise.resolve();
        expect(el.playCalls).toBe(1);
        expect(el.paused).toBe(true);
    });

    it('reports any other playback error as failed', async () => {
        const pending = music.startSynced(TRACK, () => 0);
        last().play = () => Promise.reject(new DOMException('decode', 'NotSupportedError'));
        expect(await pending).toBe('failed');
    });

    it('a seek superseded by ordinary play() lands nowhere', async () => {
        await music.play(TRACK);
        const run = last();
        run.readyState = 0;
        const pending = music.startSynced(TRACK, () => 12_000);

        // The next scene's BGM arrives while the run is still waiting.
        await music.play('explorers_of_sky/town');
        const town = last();
        run.metadata();

        expect(await pending).toBe('superseded');
        expect(run.seeks).toEqual([]);
        expect(town.seeks).toEqual([]);
        // …and nothing synchronized is left to nudge.
        music.setSyncedRate(1.05);
        expect(town.el.playbackRate).toBe(1);
        expect(music.syncedHealth()).toBeNull();
    });

    it('a newer synced operation supersedes an older one still waiting', async () => {
        await music.play(TRACK);
        const el = last();
        el.readyState = 0;
        const first = music.startSynced(TRACK, () => 1_000);
        const second = music.seekSynced(() => 9_000);
        el.metadata();
        expect(await first).toBe('superseded');
        expect(await second).toBe('playing');
        expect(el.seeks).toEqual([9]);
    });

    it('stop() and releaseSynced() cancel what is in flight', async () => {
        await music.play(TRACK);
        const el = last();
        el.readyState = 0;
        const pending = music.startSynced(TRACK, () => 1_000);
        music.releaseSynced();
        el.metadata();
        expect(await pending).toBe('superseded');
        expect(el.seeks).toEqual([]);
        expect(await music.seekSynced(() => 0)).toBe('failed');
    });

    it('says when the audio is buffering, paused or over', async () => {
        await music.startSynced(TRACK, () => 0);
        const el = last();
        expect(music.syncedHealth()).toBe('playing');
        el.readyState = 2;
        expect(music.syncedHealth()).toBe('buffering');
        el.readyState = 4;
        el.seeking = true;
        expect(music.syncedHealth()).toBe('buffering');
        el.seeking = false;
        el.paused = true;
        expect(music.syncedHealth()).toBe('paused');
        el.ended = true;
        expect(music.syncedHealth()).toBe('ended');
    });

    it('recovers a paused element by seeking it to the shared position and playing it', async () => {
        await music.startSynced(TRACK, () => 0);
        const el = last();
        el.paused = true;
        expect(await music.seekSynced(() => 20_000)).toBe('playing');
        expect(el.seeks.at(-1)).toBe(20);
        expect(el.paused).toBe(false);
    });

    it('nudges the playback rate of the synced track only, and resets it on release', async () => {
        await music.startSynced(TRACK, () => 0);
        const el = last();
        music.setSyncedRate(0.97);
        expect(el.el.playbackRate).toBe(0.97);
        music.releaseSynced();
        expect(el.el.playbackRate).toBe(1);
    });

    it('prepares a cold track by warming it, and reports a file that will not load', async () => {
        const ready = music.prepareSynced(TRACK);
        const warm = last();
        warm.el.dispatchEvent(new Event('canplaythrough'));
        expect(await ready).toBe('ready');

        audio.defaults.readyState = 0;
        const broken = music.prepareSynced('custom/missing');
        const el = last();
        el.error = { code: 4 };
        el.el.dispatchEvent(new Event('error'));
        expect(await broken).toBe('failed');
    });

    it('the synced start adopts the warmed element instead of fetching twice', async () => {
        const ready = music.prepareSynced(TRACK);
        last().el.dispatchEvent(new Event('canplaythrough'));
        await ready;
        expect(await music.startSynced(TRACK, () => 2_000)).toBe('playing');
        expect(audio.created).toHaveLength(1);
        expect(last().seeks).toEqual([2]);
    });

    describe('a play() that never settles (iPhone audit F7)', () => {
        const stalled = () => new Promise<void>(() => {});

        it('the synced start gives up at the limit as failed, and pauses the element so a late start stays silent', async () => {
            vi.useFakeTimers();
            const pending = music.startSynced(TRACK, () => 4_000);
            const el = last();
            el.play = stalled;
            const pause = vi.spyOn(el.el, 'pause');
            let result: string | undefined;
            void pending.then(r => (result = r));

            await vi.advanceTimersByTimeAsync(BALANCE.stadiumSync.audioPlayTimeoutMs - 1);
            expect(result).toBeUndefined();
            expect(pause).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);
            expect(result).toBe('failed');
            expect(pause).toHaveBeenCalledOnce();
        });

        it('the stall recovery\'s re-seek gives up the same way, so the run can ask again', async () => {
            vi.useFakeTimers();
            await music.startSynced(TRACK, () => 0);
            const el = last();
            el.paused = true;
            el.play = stalled;
            const pending = music.seekSynced(() => 20_000);
            await vi.advanceTimersByTimeAsync(BALANCE.stadiumSync.audioPlayTimeoutMs);
            expect(await pending).toBe('failed');

            // The next attempt is not stuck behind the first.
            el.play = async () => {
                el.paused = false;
            };
            const again = music.seekSynced(() => 28_000);
            await vi.advanceTimersByTimeAsync(0);
            expect(await again).toBe('playing');
        });

        it('a stalled start that was superseded meanwhile leaves the newer owner\'s element alone', async () => {
            vi.useFakeTimers();
            const pending = music.startSynced(TRACK, () => 0);
            const run = last();
            run.play = stalled;
            await vi.advanceTimersByTimeAsync(0);
            await music.play('explorers_of_sky/town');
            const town = last();
            const pauseTown = vi.spyOn(town.el, 'pause');

            await vi.advanceTimersByTimeAsync(BALANCE.stadiumSync.audioPlayTimeoutMs);
            expect(await pending).toBe('superseded');
            expect(pauseTown).not.toHaveBeenCalled();
            expect(town.paused).toBe(false);
        });
    });

    describe('levels', () => {
        it('sets the level on the graph’s gain, never on the element', async () => {
            await TestBed.inject(AudioGraphService).unlock();
            await music.startSynced(TRACK, () => 0);
            const gain = graphAudio.context().gains.at(-1)!;
            expect(gain.gain.value).toBeCloseTo(0.35 * 0.3 * 0.7, 5);
            expect(last().el.volume).toBe(1);
        });
    });
});

/**
 * The parked track's gesture retry (iPhone audit T6). iOS Safari gives media
 * its activation at the END of a tap, so a retry wired only to `pointerdown`
 * and `keydown` spent itself on an event that could not start anything, and
 * a load or decode failure parked the track for a gesture that cannot fix it.
 */
describe('MusicService: the retry after an autoplay refusal', () => {
    const TRACK = 'explorers_of_sky/town';
    let audio: ScriptedAudio;
    let graphAudio: FakeAudioHarness;
    let music: MusicService;

    beforeEach(() => {
        localStorage.clear();
        graphAudio = installFakeAudioContext();
        audio = installScriptedAudio();
        music = TestBed.inject(MusicService);
    });

    afterEach(() => {
        audio.restore();
        graphAudio.restore();
    });

    const last = () => audio.created.at(-1)!;
    const allow = (media: FakeMedia) => {
        media.paused = false;
        return Promise.resolve();
    };
    /** Let a play() promise and the service's handlers run. */
    const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));
    const gesture = (type: string) => window.dispatchEvent(new Event(type));

    /** `music.play(TRACK)` with the browser refusing it, as it does before any gesture. */
    async function playRefused() {
        audio.defaults.play = blocked;
        expect(await music.play(TRACK)).toBe('blocked');
        const el = last();
        el.play = blocked;
        return el;
    }

    for (const type of ['touchend', 'pointerup', 'pointerdown', 'keydown']) {
        it(`starts the parked track on its own element from a ${type}`, async () => {
            const el = await playRefused();
            el.play = () => allow(el);

            gesture(type);
            await settle();

            expect(el.playCalls).toBe(2);
            expect(audio.created).toHaveLength(1);
            expect(el.paused).toBe(false);
            expect(music.probe()).toMatchObject({ track: TRACK, playing: true });
        });
    }

    it('a tap whose pointerdown is refused still starts the track on its touchend (iOS)', async () => {
        const el = await playRefused();

        gesture('pointerdown');
        await settle();
        expect(el.playCalls).toBe(2);
        expect(el.paused).toBe(true);

        el.play = () => allow(el);
        gesture('touchend');
        await settle();
        expect(el.playCalls).toBe(3);
        expect(el.paused).toBe(false);
    });

    it('once the track has started, later gestures play nothing', async () => {
        const el = await playRefused();
        el.play = () => allow(el);
        gesture('pointerdown');
        await settle();

        for (const type of ['pointerup', 'touchend', 'keydown', 'pointerdown']) gesture(type);
        await settle();
        expect(el.playCalls).toBe(2);
    });

    it('a retry the browser allowed but is still buffering is not played over by the rest of the tap', async () => {
        const el = await playRefused();
        let start: () => void = () => {};
        el.play = () => new Promise<void>(resolve => (start = resolve));

        gesture('pointerdown');
        gesture('pointerup');
        gesture('touchend');
        expect(el.playCalls).toBe(2);

        el.paused = false;
        start();
        await settle();
        gesture('keydown');
        expect(el.playCalls).toBe(2);
    });

    it('a load or decode failure is not parked: no gesture retries it', async () => {
        audio.defaults.play = () => Promise.reject(new DOMException('decode', 'NotSupportedError'));
        expect(await music.play(TRACK)).toBe('failed');
        const el = last();

        for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) gesture(type);
        await settle();
        expect(el.playCalls).toBe(1);
    });

    it('a retry that fails for any reason but the autoplay policy stops listening', async () => {
        const el = await playRefused();
        el.play = () => Promise.reject(new DOMException('no source', 'NotSupportedError'));
        gesture('pointerdown');
        await settle();
        expect(el.playCalls).toBe(2);

        el.play = () => allow(el);
        gesture('touchend');
        gesture('keydown');
        await settle();
        expect(el.playCalls).toBe(2);
    });

    it('a newer track or a stop replaces the parked one: the gesture leaves it alone', async () => {
        const parked = await playRefused();
        audio.defaults.play = allow;
        await music.play('explorers_of_sky/theme');
        gesture('touchend');
        await settle();
        expect(parked.playCalls).toBe(1);

        const again = await playRefused();
        await music.stop();
        gesture('pointerdown');
        await settle();
        expect(again.playCalls).toBe(1);
    });

    it('a play() that asked not to park (the boot gate) leaves no listener behind', async () => {
        audio.defaults.play = blocked;
        expect(await music.play(TRACK, { parkOnBlock: false })).toBe('blocked');
        const el = last();
        gesture('touchend');
        await settle();
        expect(el.playCalls).toBe(1);
    });
});
