import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    installFakeAudioContext,
    stubMediaElementPlayback,
    type FakeAudioHarness,
} from '../../../../testing/fake-audio-context';
import { AudioGraphService } from '../audio-graph/audio-graph.service';
import { AudioSettingsService } from '../audio-settings/audio-settings.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { TitleVideoService, filmGain } from './title-video.service';

/**
 * The intro film's SOUND (doc 40 §3), which has the same iOS problem the
 * music had: `video.volume` is read-only there, so the fade-out at the end
 * of the film cut the picture and left the song playing at full level until
 * the layer came down.
 *
 * The film is also the one element we cannot be sure the CDN will serve
 * CORS-clean — it is a 404 until the owner uploads it — and a tainted
 * element tapped for WebAudio emits SILENCE rather than throwing. So
 * `prepare()` asks for it CORS-clean, and falls back to a film that plays
 * without a fade rather than one that plays without sound.
 */
describe('TitleVideoService: the film has a soundtrack', () => {
    let audio: FakeAudioHarness;
    let restoreMedia: () => void;
    let host: HTMLDivElement;
    let service: TitleVideoService;
    let graph: AudioGraphService;

    beforeEach(() => {
        audio = installFakeAudioContext();
        restoreMedia = stubMediaElementPlayback();
        host = document.createElement('div');
        document.body.appendChild(host);
        graph = TestBed.inject(AudioGraphService);
        service = TestBed.inject(TitleVideoService);
        service.attach(host);
    });

    afterEach(() => {
        service.teardown();
        host.remove();
        audio.restore();
        restoreMedia();
        vi.useRealTimers();
    });

    function video(): HTMLVideoElement {
        const el = host.querySelector('video');
        if (!el) throw new Error('prepare() built no video element');
        return el;
    }

    it('fetches the film CORS-clean so its audio can be tapped', async () => {
        const ready = service.prepare({ video: 'intro' });
        expect(video().crossOrigin).toBe('anonymous');
        expect(video().src).toContain('title-intro.mp4?v=');

        video().dispatchEvent(new Event('canplay'));
        expect(await ready).toBe(true);
    });

    it('plays at the capped film level on the gain, not on the read-only attribute', async () => {
        const ready = service.prepare({ video: 'intro' });
        video().dispatchEvent(new Event('canplay'));
        await ready;
        await graph.unlock();

        await service.play();

        const ctx = audio.context();
        expect(ctx.sources[0].mediaElement).toBe(video());
        // The default sliders sit exactly on the cap (doc 40 §3): the film
        // was the one sound with no BASE_VOLUME under it and played at ~13×
        // the title theme that follows.
        expect(ctx.gains[0].gain.value).toBeCloseTo(BALANCE.titleSequence.filmGainCap, 5);
        expect(video().muted).toBe(false);
    });

    it('follows the sliders below the cap, and never rises above it', async () => {
        const settings = TestBed.inject(AudioSettingsService);
        const ready = service.prepare({ video: 'intro' });
        video().dispatchEvent(new Event('canplay'));
        await ready;
        await graph.unlock();

        settings.setMusic(0.35); // half the default music slider
        await service.play();
        expect(audio.context().gains[0].gain.value).toBeCloseTo(BALANCE.titleSequence.filmGainCap / 2, 5);

        // Turning it up past the reference stops at the cap.
        settings.setMaster(1);
        settings.setMusic(1);
        TestBed.tick();
        expect(audio.context().gains[0].gain.value).toBeCloseTo(BALANCE.titleSequence.filmGainCap, 5);

        // And back down follows again, live, while the film plays.
        settings.setMaster(0.3);
        settings.setMusic(0.7);
        TestBed.tick();
        expect(audio.context().gains[0].gain.value).toBeCloseTo(BALANCE.titleSequence.filmGainCap, 5);
    });

    it('ends in white: the plate comes up over the picture as the sound goes', async () => {
        vi.useFakeTimers();
        const ready = service.prepare({ video: 'intro' });
        video().dispatchEvent(new Event('canplay'));
        await ready;
        await graph.unlock();
        await service.play();
        service.showHint('Skip', 'skip');

        const plate = host.querySelector<HTMLElement>('.pmd-intro-plate');
        expect(plate?.style.opacity).toBe('0');
        const done = service.fadeOut(700);
        expect(plate?.style.opacity).toBe('1');
        expect(plate?.style.transition).toContain('700ms');
        expect(host.querySelector<HTMLElement>('.pmd-intro-skip')?.style.opacity).toBe('0');

        await vi.advanceTimersByTimeAsync(700);
        await done;
        // The layer is still there for the caller to take down; the plate stayed up.
        expect(host.querySelector('.pmd-intro-layer')).not.toBeNull();
        expect(plate?.style.opacity).toBe('1');
    });

    it('fades the sound out with the picture', async () => {
        vi.useFakeTimers();
        const ready = service.prepare({ video: 'intro' });
        video().dispatchEvent(new Event('canplay'));
        await ready;
        await graph.unlock();
        await service.play();

        const done = service.fadeOut(600);
        expect(audio.context().gains[0].gain.ramps().at(-1)?.value).toBe(0);

        await vi.advanceTimersByTimeAsync(600);
        await done;
        expect(audio.context().gains[0].gain.value).toBe(0);
    });

    it('retries without CORS when the fetch fails, and then never taps it', async () => {
        const ready = service.prepare({ video: 'intro' });

        video().dispatchEvent(new Event('error'));
        await Promise.resolve();
        expect(video().crossOrigin).toBeNull();

        video().dispatchEvent(new Event('canplay'));
        expect(await ready).toBe(true);

        await graph.unlock();
        await service.play();

        // A tainted tap would be a silent film — better a film whose level
        // cannot move on iOS than one nobody can hear anywhere. The cap
        // still applies, on the attribute this time.
        expect(audio.context().sources).toHaveLength(0);
        expect(video().volume).toBeCloseTo(BALANCE.titleSequence.filmGainCap, 5);
    });
});

describe('filmGain: the film under the player\'s sliders', () => {
    const { filmGainCap, filmGainReference } = BALANCE.titleSequence;

    it('sits on the cap at the reference (default) sliders', () => {
        expect(filmGain(filmGainReference)).toBeCloseTo(filmGainCap, 6);
    });

    it('scales down with the music gain', () => {
        expect(filmGain(filmGainReference / 4)).toBeCloseTo(filmGainCap / 4, 6);
        expect(filmGain(0)).toBe(0);
    });

    it('never exceeds the cap, whatever the sliders say', () => {
        expect(filmGain(1)).toBe(filmGainCap);
        expect(filmGain(filmGainReference * 3)).toBe(filmGainCap);
    });
});
