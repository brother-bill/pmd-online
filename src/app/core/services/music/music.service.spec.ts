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
import { BALANCE } from '../../../shared/config/balance.config';
import { NIGHT_TOWN_BGM, STORY_SCORE_BGM, loopPoint } from '../../../shared/config/music-registry';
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

    it.each([1, 0.1, 0])('lands a fade-in on a slider moved during it (music %s)', async level => {
        vi.useFakeTimers();
        const playing = music.play('explorers_of_sky/theme', { fadeInMs: 400 });
        await vi.advanceTimersByTimeAsync(0);
        await playing;

        settings.setMusic(level);
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(400);

        // Measured in Firefox on the main menu (2026-12-22): Music at 0% set
        // during the fade-in left the theme at the old level for good.
        expect(gain().value).toBeCloseTo(expected(0.3, level), 5);
    });

    it('leaves a track stopped mid fade-in to its fade-out, whatever the slider did', async () => {
        vi.useFakeTimers();
        const playing = music.play('explorers_of_sky/theme', { fadeInMs: 400 });
        await vi.advanceTimersByTimeAsync(0);
        await playing;

        settings.setMusic(1);
        TestBed.tick();
        // The fake never glides: put the gain where a real one is mid-ramp.
        gain().value = 0.03;
        const stopped = music.stop(400);
        const ramps = gain().ramps().length;
        await vi.advanceTimersByTimeAsync(0);
        // The cancelled fade-in does not write the slider over the fade-out.
        expect(gain().events.at(-1)?.op).toBe('setTargetAtTime');
        expect(gain().ramps().length).toBe(ramps);

        await vi.advanceTimersByTimeAsync(400);
        await stopped;
        expect(gain().value).toBe(0);
    });

    it('lets a mute cut a fade-in short, rather than land on the level from before it', async () => {
        vi.useFakeTimers();
        const playing = music.play('explorers_of_sky/theme', { fadeInMs: 400 });
        await vi.advanceTimersByTimeAsync(0);
        await playing;

        settings.setMuted(true);
        TestBed.tick();
        expect(gain().value).toBe(0);

        await vi.advanceTimersByTimeAsync(400);
        expect(gain().value).toBe(0);

        settings.setMuted(false);
        TestBed.tick();
        expect(gain().value).toBeCloseTo(expected(0.3, 0.7), 5);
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

/**
 * Loop seams (owner's originals, 2026-11-29): Night Town ends on a hard step
 * into its first sample and Sacred Shrine fades into silence, so neither may
 * simply wrap. The next pass starts just before the seam on a second
 * element while the ending pass fades out (`BALANCE.musicLoop`).
 */
describe('MusicService: loop seams', () => {
    let audio: FakeAudioHarness;
    let restoreMedia: () => void;
    let music: MusicService;

    const volume = () => 0.35 * TestBed.inject(AudioSettingsService).musicGain();

    beforeEach(async () => {
        localStorage.clear();
        audio = installFakeAudioContext();
        restoreMedia = stubMediaElementPlayback();
        music = TestBed.inject(MusicService);
        await TestBed.inject(AudioGraphService).unlock();
        vi.useFakeTimers();
    });

    afterEach(() => {
        audio.restore();
        restoreMedia();
        vi.useRealTimers();
    });

    /** The element a track streams from, playing, at `at` seconds into a 75.05 s file. */
    function playingAt(el: HTMLMediaElement, at: number): void {
        Object.defineProperty(el, 'duration', { value: 75.05, configurable: true });
        Object.defineProperty(el, 'paused', { value: false, configurable: true });
        Object.defineProperty(el, 'currentTime', { value: at, writable: true, configurable: true });
        el.dispatchEvent(new Event('timeupdate'));
    }

    function tapped(): HTMLMediaElement[] {
        return audio.context().sources.map(source => source.mediaElement);
    }

    it('starts the next pass just before Night Town\'s seam, fading in while the ending pass fades out', async () => {
        await music.play(NIGHT_TOWN_BGM);
        const [first] = tapped();
        const seam = BALANCE.musicLoop.nightTown;

        playingAt(first, 60);
        playingAt(first, 70);
        expect(tapped()).toHaveLength(1);

        playingAt(first, 74.5);
        await vi.advanceTimersByTimeAsync(750 - seam.leadMs);

        const elements = tapped();
        expect(elements).toHaveLength(2);
        const [outgoing, incoming] = audio.context().gains;
        expect((first as HTMLAudioElement).loop).toBe(false);
        expect((elements[1] as HTMLAudioElement).loop).toBe(true);
        expect((elements[1] as HTMLAudioElement).src).toContain('sound/original/night-town.mp3');
        expect(outgoing.gain.ramps().at(-1)?.value).toBe(0);
        expect(incoming.gain.ramps().at(-1)?.value).toBeCloseTo(volume(), 5);
        // The same track, as far as anyone listening for a change can tell.
        expect(music.current()).toBe(NIGHT_TOWN_BGM);
        expect(music.track()).toBe(NIGHT_TOWN_BGM);

        const pause = vi.spyOn(first, 'pause');
        await vi.advanceTimersByTimeAsync(seam.leadMs);
        expect(pause).toHaveBeenCalled();
        expect(outgoing.disconnected).toBe(true);
    });

    it('lands the next pass on a slider moved during its fade-in', async () => {
        await music.play(NIGHT_TOWN_BGM);
        const [first] = tapped();
        const seam = BALANCE.musicLoop.nightTown;
        playingAt(first, 74.5);
        await vi.advanceTimersByTimeAsync(750 - seam.leadMs);

        TestBed.inject(AudioSettingsService).setMusic(0.1);
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(seam.fadeInMs);

        expect(audio.context().gains[1].gain.value).toBeCloseTo(0.35 * 0.3 * 0.1, 5);
    });

    it('starts Sacred Shrine\'s next pass at full level under the fading tail', async () => {
        await music.play(STORY_SCORE_BGM.sacredShrine);
        const [first] = tapped();
        const seam = BALANCE.musicLoop.sacredShrine;

        playingAt(first, 70);
        playingAt(first, 72);
        await vi.advanceTimersByTimeAsync(75_050 - 72_000 - seam.leadMs);

        expect(tapped()).toHaveLength(2);
        const [outgoing, incoming] = audio.context().gains;
        expect(incoming.gain.value).toBeCloseTo(volume(), 5);
        expect(incoming.gain.ramps()).toHaveLength(0);
        expect(outgoing.gain.ramps().at(-1)?.value).toBe(0);
    });

    it('watches the new pass for its own seam, round after round', async () => {
        await music.play(NIGHT_TOWN_BGM);
        playingAt(tapped()[0], 74.5);
        await vi.advanceTimersByTimeAsync(500);
        const second = tapped()[1];

        playingAt(second, 74.5);
        await vi.advanceTimersByTimeAsync(500);

        expect(tapped()).toHaveLength(3);
        expect(music.current()).toBe(NIGHT_TOWN_BGM);
    });

    it('leaves the native loop alone when the timer comes after the pass has wrapped (a throttled tab)', async () => {
        await music.play(NIGHT_TOWN_BGM);
        const [first] = tapped();
        playingAt(first, 74.5);
        // The element wrapped on its own before the timer fired.
        (first as { currentTime: number }).currentTime = 0.3;
        await vi.advanceTimersByTimeAsync(1_000);

        expect(tapped()).toHaveLength(1);
        expect((first as HTMLAudioElement).loop).toBe(true);
        // …and the next approach crosses as usual.
        playingAt(first, 74.5);
        await vi.advanceTimersByTimeAsync(500);
        expect(tapped()).toHaveLength(2);
    });

    describe('a track that loops inside its file', () => {
        const TRACK = 'rescue_team_dx/1-10-rescue-team-base';
        const { startS, endS } = loopPoint(TRACK)!;

        /** Play `TRACK` until its muted next pass is running, one lead-in before the seam. */
        async function leadIn(): Promise<HTMLMediaElement[]> {
            await music.play(TRACK);
            const [first] = tapped();
            playingAt(first, endS - startS - 0.5);
            await vi.advanceTimersByTimeAsync(500);
            const second = tapped()[1];
            for (const [key, value] of Object.entries({ paused: false, readyState: 4 })) {
                Object.defineProperty(second, key, { value, configurable: true });
            }
            return [first, second];
        }

        it('runs the next pass muted, then trades places with it on the same music', async () => {
            const [first, second] = await leadIn();
            const [outgoing, incoming] = audio.context().gains;
            expect(incoming.gain.value).toBe(0);
            expect(outgoing.gain.ramps()).toHaveLength(0);
            expect(music.probe().gain).toBeCloseTo(volume(), 5);

            // The muted pass keeps its silence when the player moves the slider.
            TestBed.inject(AudioSettingsService).setMusic(0.1);
            TestBed.tick();
            expect(incoming.gain.value).toBe(0);

            playingAt(second, startS - 0.2);
            playingAt(first, endS - 0.2);
            await vi.advanceTimersByTimeAsync(200);
            expect(outgoing.gain.ramps().at(-1)?.value).toBe(0);
            expect(incoming.gain.ramps().at(-1)?.value).toBeCloseTo(volume(), 5);
            expect((first as HTMLAudioElement).loop).toBe(false);
            expect((second as HTMLAudioElement).loop).toBe(true);
            expect(music.track()).toBe(TRACK);

            const pause = vi.spyOn(first, 'pause');
            await vi.advanceTimersByTimeAsync(BALANCE.musicLoop.points.crossfadeMs);
            expect(pause).toHaveBeenCalled();
            expect(incoming.gain.value).toBeCloseTo(volume(), 5);

            // …and the pass that took over is watched for its own seam.
            playingAt(second, endS - startS - 0.5);
            await vi.advanceTimersByTimeAsync(500);
            expect(tapped()).toHaveLength(3);
        });

        it('a new track, a stop or a synchronized start silences the muted pass', async () => {
            for (const leave of [
                () => music.play(NIGHT_TOWN_BGM),
                () => music.stop(),
                () => music.startSynced(TRACK, () => 0),
            ]) {
                await music.stop();
                const known = tapped().length;
                await music.play(TRACK);
                playingAt(tapped()[known], endS - startS - 0.5);
                await vi.advanceTimersByTimeAsync(500);
                const muted = tapped()[known + 1];
                const pause = vi.spyOn(muted, 'pause');
                void leave();
                expect(pause).toHaveBeenCalled();
            }
        });

        it('a track played once is left to end', async () => {
            await music.play(TRACK, { loop: false });
            playingAt(tapped()[0], endS - startS - 0.5);
            await vi.advanceTimersByTimeAsync(2_000);
            expect(tapped()).toHaveLength(1);
        });
    });

    it('a track nobody measured loops natively, and a new track or a stop cancels a pending seam', async () => {
        await music.play('explorers_of_sky/theme');
        playingAt(tapped()[0], 74.9);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(tapped()).toHaveLength(1);

        await music.play(NIGHT_TOWN_BGM);
        const night = tapped()[1];
        playingAt(night, 74.5);
        await music.stop();
        await vi.advanceTimersByTimeAsync(1_000);
        expect(tapped()).toHaveLength(2);
        expect(music.current()).toBeNull();
    });
});

