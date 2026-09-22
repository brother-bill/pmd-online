import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    installFakeAudioContext,
    stubMediaElementPlayback,
    type FakeAudioHarness,
} from '../../../../testing/fake-audio-context';
import { AudioGraphService } from '../audio-graph/audio-graph.service';
import { TitleVideoService } from './title-video.service';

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
        expect(video().src).toContain('title-intro.mp4');

        video().dispatchEvent(new Event('canplay'));
        expect(await ready).toBe(true);
    });

    it('plays at full level on the gain, not on the read-only attribute', async () => {
        const ready = service.prepare({ video: 'intro' });
        video().dispatchEvent(new Event('canplay'));
        await ready;
        await graph.unlock();

        await service.play();

        const ctx = audio.context();
        expect(ctx.sources[0].mediaElement).toBe(video());
        expect(ctx.gains[0].gain.value).toBe(1);
        expect(video().muted).toBe(false);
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
        // cannot move on iOS than one nobody can hear anywhere.
        expect(audio.context().sources).toHaveLength(0);
        expect(video().volume).toBe(1);
    });
});
