import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    installFakeAudioContext,
    stubMediaElementPlayback,
    type FakeAudioContext,
    type FakeAudioHarness,
} from '../../../../testing/fake-audio-context';
import { AudioGraphService } from '../audio-graph/audio-graph.service';
import { AudioSettingsService } from '../audio-settings/audio-settings.service';
import { MusicService } from './music.service';

/**
 * BGM levels, from the slider to the gain node (bug, 2026-09-22: *"on iOS
 * the audio settings sliders change nothing"*).
 *
 * Everything here used to be `el.volume = …`, which iOS accepts and
 * ignores. So these specs watch the GAIN and assert the element is left
 * alone: a regression that writes both would sound right on a laptop and
 * be exactly as broken on a phone as the day this was filed.
 */
describe('MusicService: the mixer', () => {
    let audio: FakeAudioHarness;
    let restoreMedia: () => void;
    let music: MusicService;
    let settings: AudioSettingsService;
    let graph: AudioGraphService;

    /** BASE_VOLUME × master × music — what the slider should come to. */
    const expected = (master: number, level: number) => 0.35 * master * level;

    beforeEach(async () => {
        localStorage.clear();
        audio = installFakeAudioContext();
        restoreMedia = stubMediaElementPlayback();
        graph = TestBed.inject(AudioGraphService);
        settings = TestBed.inject(AudioSettingsService);
        music = TestBed.inject(MusicService);
        // The graph only routes a RUNNING context — the browser equivalent
        // is the boot gate's gesture (doc 40 §2).
        await graph.unlock();
    });

    afterEach(() => {
        audio.restore();
        restoreMedia();
        vi.useRealTimers();
    });

    function ctx(): FakeAudioContext {
        return audio.context();
    }

    /** The gain the track that is playing runs through. */
    function gain() {
        const node = ctx().gains.at(-1);
        if (!node) throw new Error('nothing was routed through a gain node');
        return node.gain;
    }

    /** The element the track that is playing streams from. */
    function element(): HTMLMediaElement {
        const source = ctx().sources.at(-1);
        if (!source) throw new Error('no element was tapped');
        return source.mediaElement;
    }

    it('starts a track at the persisted slider level, on the gain', async () => {
        settings.setMaster(0.8);
        settings.setMusic(0.5);

        await music.play('explorers_of_sky/theme');

        expect(gain().value).toBeCloseTo(expected(0.8, 0.5), 5);
        expect(element().volume).toBe(1);
    });

    it('follows the slider live while a track plays', async () => {
        await music.play('explorers_of_sky/theme');

        settings.setMusic(0.25);
        TestBed.tick();

        expect(gain().value).toBeCloseTo(expected(0.3, 0.25), 5);
        // The read-only attribute on iOS is never touched again.
        expect(element().volume).toBe(1);
    });

    it('goes silent at 0 rather than nearly silent', async () => {
        await music.play('explorers_of_sky/theme');

        settings.setMaster(0);
        TestBed.tick();

        expect(gain().value).toBe(0);
    });

    it('fades a track in from silence with a ramp, not an interval on volume', async () => {
        vi.useFakeTimers();

        const playing = music.play('explorers_of_sky/theme', { fadeInMs: 400 });
        await vi.advanceTimersByTimeAsync(0);
        await playing;

        const ramp = gain().ramps().at(-1);
        expect(ramp?.value).toBeCloseTo(expected(0.3, 0.7), 5);
        expect(element().volume).toBe(1);

        await vi.advanceTimersByTimeAsync(400);
        expect(gain().value).toBeCloseTo(expected(0.3, 0.7), 5);
    });

    it('holds the slider off while a fade owns the level', async () => {
        vi.useFakeTimers();
        const playing = music.play('explorers_of_sky/theme', { fadeInMs: 400 });
        await vi.advanceTimersByTimeAsync(0);
        await playing;

        const before = gain().events.length;
        settings.setMusic(0.1);
        TestBed.tick();

        // A slider write mid-fade would jump the level and then be undone
        // by the ramp landing on ITS target.
        expect(gain().events.length).toBe(before);
    });

    it('fades out to zero and stops the element', async () => {
        vi.useFakeTimers();
        await music.play('explorers_of_sky/theme');
        const el = element();
        const pause = vi.spyOn(el, 'pause');

        const stopped = music.stop(600);
        expect(gain().ramps().at(-1)?.value).toBe(0);

        await vi.advanceTimersByTimeAsync(600);
        await stopped;

        expect(gain().value).toBe(0);
        expect(pause).toHaveBeenCalled();
        expect(music.current()).toBeNull();
    });

    it('releases the gain of a track it has finished with', async () => {
        await music.play('explorers_of_sky/theme');
        const node = ctx().gains.at(-1);
        const source = ctx().sources.at(-1);

        await music.stop();

        expect(node?.disconnected).toBe(true);
        expect(source?.disconnected).toBe(true);
    });

    it('crossfades without the two ramps fighting over one element', async () => {
        vi.useFakeTimers();
        await music.play('a/one');
        const first = ctx().gains.at(-1);

        const second = music.play('a/two', { crossfadeMs: 600, fadeInMs: 600 });
        await vi.advanceTimersByTimeAsync(0);
        await second;

        // Two elements, two gains: the outgoing track ramps to 0 on its own
        // node while the incoming one ramps up on its own.
        expect(ctx().gains).toHaveLength(2);
        expect(first?.gain.ramps().at(-1)?.value).toBe(0);
        expect(ctx().gains[1].gain.ramps().at(-1)?.value).toBeCloseTo(expected(0.3, 0.7), 5);
    });

    it('asks for the mp3 CORS-clean, or the tap would emit silence', async () => {
        await music.play('explorers_of_sky/theme');

        const el = element() as HTMLAudioElement;
        expect(el.crossOrigin).toBe('anonymous');
        // …and before the src, or the fetch has already gone out without it.
        expect(el.src).toContain('explorers_of_sky/theme.mp3');
    });

    it('holds a track on the element until the graph is unlocked', async () => {
        // A fresh page: nothing has been gestured at, so nothing is running.
        TestBed.resetTestingModule();
        audio.restore();
        audio = installFakeAudioContext();
        const pending = TestBed.inject(MusicService);
        const pendingGraph = TestBed.inject(AudioGraphService);

        await pending.play('explorers_of_sky/theme');
        expect(audio.contexts).toHaveLength(0);

        await pendingGraph.unlock();

        // The gesture upgraded the track that was already playing.
        expect(audio.context().sources).toHaveLength(1);
        expect(audio.context().gains[0].gain.value).toBeCloseTo(expected(0.3, 0.7), 5);
    });
});
