import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installFakeAudioContext, type FakeAudioHarness } from '../../../../testing/fake-audio-context';
import { BALANCE } from '../../../shared/config/balance.config';
import { CAMP_BGM, NIGHT_TOWN_BGM, loopPoint, loopSeam } from '../../../shared/config/music-registry';
import { AMBIENCE_REGISTRY } from '../ambience/ambience-registry';
import type { AmbienceTrack } from '../ambience/ambience-registry';
import { AmbienceService } from '../ambience/ambience.service';
import { AudioSettingsService } from '../audio-settings/audio-settings.service';
import { MusicService } from '../music/music.service';
import { TitleVideoService } from '../title-video/title-video.service';
import { AudioGraphService } from './audio-graph.service';

/**
 * The page in the background, over every player of sound at once (owner's
 * iPhone, 2026-12-27: with the screen off, the music started again).
 *
 * The elements here are scripted ones with a `paused` that means something,
 * and nothing flushes an effect or a promise between the page's event and
 * the first assertions: a phone may freeze the page right after it.
 */
interface Media {
    paused: boolean;
    ended: boolean;
    plays: number;
    /** A `play()` the test has to answer. */
    answer: { resolve: () => void; reject: (error: unknown) => void } | null;
}

const TRACK = 'explorers_of_sky/theme';
const OTHER = 'explorers_of_sky/other';
const LOOP: readonly AmbienceTrack[] = [
    { id: 'beach-waves', file: 'sound/ambience/beach-waves.mp3', shipped: true, level: 1 } as AmbienceTrack,
];

describe('the game in the background', () => {
    let audio: FakeAudioHarness;
    let media: Map<HTMLMediaElement, Media>;
    let refuse: string | null;
    let pending: boolean;
    let visibility: DocumentVisibilityState;
    let settings: AudioSettingsService;
    let graph: AudioGraphService;
    let music: MusicService;

    const saved = new Map<string, PropertyDescriptor | undefined>();
    function script(name: string, descriptor: PropertyDescriptor): void {
        saved.set(name, Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, name));
        Object.defineProperty(HTMLMediaElement.prototype, name, { configurable: true, ...descriptor });
    }

    function state(el: HTMLMediaElement): Media {
        let found = media.get(el);
        if (!found) media.set(el, (found = { paused: true, ended: false, plays: 0, answer: null }));
        return found;
    }

    beforeEach(async () => {
        localStorage.clear();
        vi.useFakeTimers();
        media = new Map();
        refuse = null;
        pending = false;
        visibility = 'visible';
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
        script('paused', { get(this: HTMLMediaElement) { return state(this).paused; } });
        script('ended', { get(this: HTMLMediaElement) { return state(this).ended; } });
        script('load', { value: () => undefined });
        script('pause', {
            value(this: HTMLMediaElement) {
                const it = state(this);
                it.paused = true;
                it.answer?.reject(new DOMException('interrupted by a call to pause()', 'AbortError'));
                it.answer = null;
            },
        });
        script('play', {
            value(this: HTMLMediaElement) {
                const it = state(this);
                it.plays++;
                if (refuse) return Promise.reject(new DOMException('no', refuse));
                it.paused = false;
                if (!pending) return Promise.resolve();
                return new Promise<void>((resolve, reject) => (it.answer = { resolve, reject }));
            },
        });
        audio = installFakeAudioContext();
        TestBed.configureTestingModule({ providers: [{ provide: AMBIENCE_REGISTRY, useValue: LOOP }] });
        settings = TestBed.inject(AudioSettingsService);
        settings.start();
        graph = TestBed.inject(AudioGraphService);
        music = TestBed.inject(MusicService);
        await graph.unlock();
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        audio.restore();
        for (const [name, descriptor] of saved) {
            if (descriptor) Object.defineProperty(HTMLMediaElement.prototype, name, descriptor);
            else Reflect.deleteProperty(HTMLMediaElement.prototype, name);
        }
        saved.clear();
        Reflect.deleteProperty(document, 'visibilityState');
        vi.useRealTimers();
    });

    function hide(): void {
        visibility = 'hidden';
        document.dispatchEvent(new Event('visibilitychange'));
    }

    function show(): void {
        visibility = 'visible';
        document.dispatchEvent(new Event('visibilitychange'));
    }

    const flush = () => vi.advanceTimersByTimeAsync(0);
    const elements = () => [...media.keys()];
    const sounding = () => elements().filter(el => !el.paused);
    const only = () => {
        expect(sounding()).toHaveLength(1);
        return sounding()[0];
    };

    it('pauses the music, the ambience and the film, and suspends the context, inside the event', async () => {
        const host = document.createElement('div');
        const film = TestBed.inject(TitleVideoService);
        film.attach(host);
        void film.prepare({ video: 'intro' });
        await music.play(TRACK);
        await film.play();
        TestBed.inject(AmbienceService).play('beach-waves');
        await flush();
        expect(sounding()).toHaveLength(3);

        hide();

        expect(sounding()).toEqual([]);
        expect(audio.context().state).toBe('suspended');
        film.teardown();
    });

    it('comes back with the context first, then the same elements from where they stopped, at the player\'s level', async () => {
        await music.play(TRACK);
        TestBed.inject(AmbienceService).play('beach-waves');
        await vi.advanceTimersByTimeAsync(BALANCE.ambience.fadeInMs);
        const before = sounding();
        before[0].currentTime = 42;
        const level = audio.context().gains[0].gain.value;
        hide();
        TestBed.tick();
        const order: string[] = [];
        const resume = vi.spyOn(audio.context(), 'resume').mockImplementation(function (this: void) {
            order.push(`context, ${sounding().length} sounding`);
            audio.context().moveTo('running');
            return Promise.resolve();
        });

        show();

        expect(resume).toHaveBeenCalledOnce();
        expect(order).toEqual(['context, 0 sounding']);
        expect(sounding()).toEqual(before);
        expect(before[0].currentTime).toBe(42);
        expect(elements()).toHaveLength(2);
        TestBed.tick();
        expect(audio.context().gains[0].gain.value).toBeCloseTo(level, 5);
    });

    it('holds on pagehide alone, with no visibilitychange', async () => {
        await music.play(TRACK);
        window.dispatchEvent(new Event('pagehide'));
        expect(sounding()).toEqual([]);
        window.dispatchEvent(new Event('pageshow'));
        only();
    });

    it('pauses again what the system starts by itself, element or context', async () => {
        await music.play(TRACK);
        const el = only();
        hide();
        state(el).paused = false;
        el.dispatchEvent(new Event('play'));
        expect(el.paused).toBe(true);
        audio.context().moveTo('running');
        await flush();
        expect(audio.context().state).toBe('suspended');
    });

    it('pauses an element the system had already paused, and still brings it back', async () => {
        await music.play(TRACK);
        const el = only();
        state(el).paused = true;
        hide();
        show();
        expect(only()).toBe(el);
    });

    it('starts the track asked for meanwhile, and not the one that was paused', async () => {
        await music.play(TRACK);
        const old = only();
        hide();
        const asked = music.play(OTHER, { crossfadeMs: 600, fadeInMs: 600 });
        await flush();
        expect(sounding()).toEqual([]);
        const next = audio.context().sources.at(-1)!.mediaElement;
        expect(next.src).toContain('other');
        expect(state(next).plays).toBe(0);

        show();

        expect(only()).toBe(next);
        expect(await asked).toBe('playing');
        expect(state(old).plays).toBe(1);
    });

    it('routes a track made meanwhile before it can sound: never full volume on an iPhone', async () => {
        hide();
        void music.play(TRACK);
        expect(audio.context().sources).toHaveLength(1);
        expect(audio.context().sources[0].mediaElement.src).toContain('theme');
        expect(audio.context().gains[0].gain.value).toBe(0);
    });

    it('stays silent when the music was stopped meanwhile, a fade included', async () => {
        await music.play(TRACK);
        hide();
        void music.stop(600);
        await flush();
        show();
        expect(sounding()).toEqual([]);
    });

    it('keeps the same track when a scene asks for it again meanwhile', async () => {
        await music.play(TRACK);
        const el = only();
        hide();
        await music.play(TRACK);
        show();
        expect(only()).toBe(el);
    });

    it('carries a start still pending through the background, to one answer', async () => {
        pending = true;
        const started = vi.fn();
        void music.play(TRACK).then(started);
        hide();
        await flush();
        expect(started).not.toHaveBeenCalled();
        pending = false;
        show();
        await flush();
        expect(started).toHaveBeenCalledExactlyOnceWith('playing');
        only();
    });

    it('crosses no loop seam while hidden', async () => {
        const seam = [NIGHT_TOWN_BGM, CAMP_BGM].find(track => loopSeam(track) && !loopPoint(track))!;
        await music.play(seam);
        const el = only();
        const { leadMs } = loopSeam(seam)!;
        Object.defineProperty(el, 'duration', { configurable: true, value: 100 });
        el.currentTime = 100 - (leadMs + BALANCE.musicLoop.armMs / 2) / 1000;
        el.dispatchEvent(new Event('timeupdate'));
        const armed = vi.getTimerCount();
        expect(armed).toBeGreaterThan(0);

        hide();
        await vi.advanceTimersByTimeAsync(BALANCE.musicLoop.armMs * 2);

        expect(sounding()).toEqual([]);
        expect(elements().filter(other => state(other).plays > 0)).toEqual([el]);
        show();
        expect(only()).toBe(el);
    });

    it('asks again on the next gesture when the browser refuses the return', async () => {
        await music.play(TRACK);
        const el = only();
        hide();
        refuse = 'NotAllowedError';
        show();
        await flush();
        expect(sounding()).toEqual([]);
        refuse = null;
        window.dispatchEvent(new Event('pointerup'));
        await flush();
        expect(only()).toBe(el);
    });

    it('asks a refused context again on the next gesture', async () => {
        await music.play(TRACK);
        hide();
        audio.context().allowResume = false;
        show();
        await flush();
        expect(audio.context().state).toBe('suspended');
        audio.context().allowResume = true;
        window.dispatchEvent(new Event('pointerdown'));
        await flush();
        expect(audio.context().state).toBe('running');
    });

    it('comes back silent with the quick mute on', async () => {
        await music.play(TRACK);
        settings.setMuted(true);
        TestBed.tick();
        hide();
        show();
        TestBed.tick();
        only();
        expect(audio.context().gains[0].gain.value).toBe(0);
    });

    it('plays on in the background with the setting off, and starts what is asked for there', async () => {
        settings.setMuteInBackground(false);
        await music.play(TRACK);
        const el = only();
        hide();
        expect(only()).toBe(el);
        expect(audio.context().suspendCalls).toBe(0);
        await music.play(OTHER);
        only();
    });

    it('a stinger that had ended does not play twice', async () => {
        await music.play(TRACK, { loop: false });
        const el = only();
        Object.assign(state(el), { paused: true, ended: true });
        hide();
        show();
        expect(sounding()).toEqual([]);
    });

    it('asks for no context while held', async () => {
        hide();
        const { resumeCalls } = audio.context();
        expect(await graph.unlock()).toBe(false);
        expect(audio.context().resumeCalls).toBe(resumeCalls);
    });

    describe('the Stadium', () => {
        beforeEach(() => {
            script('readyState', { get: () => 4 });
        });

        it('is left to start its own song again, at its own position', async () => {
            await music.startSynced(TRACK, () => 10_000);
            const el = only();
            hide();
            expect(music.syncedHealth()).toBe('paused');
            show();
            await flush();
            expect(music.syncedHealth()).toBe('paused');
            expect(await music.seekSynced(() => 25_000)).toBe('playing');
            expect(only()).toBe(el);
            expect(el.currentTime).toBe(25);
        });

        it('a start asked for while hidden waits, and reads its position on the return', async () => {
            let position = 1_000;
            hide();
            const started = music.startSynced(TRACK, () => position);
            await flush();
            expect(sounding()).toEqual([]);
            position = 9_000;
            show();
            expect(await started).toBe('playing');
            expect(only().currentTime).toBe(9);
        });

        it('a start overtaken by the background is asked again on the return', async () => {
            let position = 1_000;
            pending = true;
            const started = music.startSynced(TRACK, () => position);
            await flush();
            hide();
            await flush();
            pending = false;
            position = 6_000;
            show();
            expect(await started).toBe('playing');
            expect(only().currentTime).toBe(6);
        });

        it('a song let go of meanwhile is ordinary music again', async () => {
            await music.startSynced(TRACK, () => 0);
            const el = only();
            hide();
            music.releaseSynced();
            show();
            expect(only()).toBe(el);
        });
    });
});
