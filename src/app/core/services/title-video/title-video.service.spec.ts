import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    FakeAudioContext,
    installFakeAudioContext,
    stubMediaElementPlayback,
    type FakeAudioHarness,
} from '../../../../testing/fake-audio-context';
import { AudioGraphService } from '../audio-graph/audio-graph.service';
import { AudioSettingsService } from '../audio-settings/audio-settings.service';
import { TitleVideoService, filmGain } from './title-video.service';
import { BootSequence, playWithGestureGate, settleWithin } from '../../boot/boot-sequence';
import { BALANCE } from '../../../shared/config/balance.config';
import { MUSIC_BASE_VOLUME } from '../music/music.service';
import { WHITE_FADE_CSS_EASING } from '../../../shared/lib/rendering/white-flash-curve';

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

    it('shows the gate at the video cap even when resume and canplay never settle', async () => {
        vi.useFakeTimers();
        const resume = vi.spyOn(FakeAudioContext.prototype, 'resume')
            .mockImplementation(() => new Promise<void>(() => {}));
        const play = vi.fn<() => Promise<void>>()
            .mockRejectedValueOnce({ name: 'NotAllowedError' })
            .mockResolvedValue(undefined);
        let tap: (() => void) | undefined;
        const prompt = vi.fn((retry: () => void) => { tap = retry; });
        const cap = BALANCE.titleSequence.videoReadyCapMs;
        const sequence = new BootSequence([{
            key: 'title.boot.video',
            run: () => settleWithin(service.prepare({ video: 'intro' }).then(() => undefined), cap, undefined),
        }], () => {});
        const boot = sequence.run().then(() => playWithGestureGate({
            unlock: () => graph.unlock(),
            // The unbuffered film is skipped; this stands in for title music.
            attempt: play,
            showPrompt: prompt,
            limitMs: BALANCE.titleSequence.playStartCapMs,
        }));
        await vi.advanceTimersByTimeAsync(cap - 1);
        expect(prompt).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(service.isReady()).toBe(false);
        expect(prompt).toHaveBeenCalledOnce();
        expect(resume).toHaveBeenCalledOnce();
        tap?.();
        // The second play is issued synchronously in the tap, even though
        // BOTH resume calls remain pending forever.
        expect(play).toHaveBeenCalledTimes(2);
        await expect(boot).resolves.toBe('playing');
        resume.mockRestore();
    });

    it('a film the browser refuses to start waits for the first tap or key, then plays; the refusal goes nowhere (PMD-ONLINE-10)', async () => {
        const ready = service.prepare({ video: 'intro' });
        video().dispatchEvent(new Event('canplay'));
        expect(await ready).toBe(true);
        const refusal = new DOMException(
            'The play method is not allowed by the user agent or the platform in the current context, possibly because the user denied permission.',
            'NotAllowedError',
        );
        const play = vi.spyOn(video(), 'play').mockRejectedValueOnce(refusal).mockResolvedValue(undefined);
        let tap: (() => void) | undefined;
        const prompt = vi.fn((retry: () => void) => { tap = retry; });

        // The preloader's gate, as it calls it (`openTheDoor`).
        const outcome = playWithGestureGate({
            unlock: () => graph.unlock(),
            attempt: () => service.play(),
            showPrompt: prompt,
            limitMs: BALANCE.titleSequence.playStartCapMs,
        });
        await Promise.resolve();
        await Promise.resolve();
        // Refused: the "press anything" prompt stands, nothing has moved on.
        expect(play).toHaveBeenCalledOnce();
        expect(prompt).toHaveBeenCalledOnce();

        tap?.();
        expect(play).toHaveBeenCalledTimes(2);
        await expect(outcome).resolves.toBe('playing');
        expect(video().muted).toBe(false);
    });

    it('fetches the film CORS-clean so its audio can be tapped', async () => {
        const ready = service.prepare({ video: 'intro' });
        expect(video().crossOrigin).toBe('anonymous');
        expect(video().src).toMatch(/title-intro-[\d.-]+\.mp4\?v=/);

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
        // The music service's own level at the default sliders (0.3 × 0.7):
        // the film is exactly as loud as the title theme that follows it.
        expect(ctx.gains[0].gain.value).toBeCloseTo(MUSIC_BASE_VOLUME * 0.21, 5);
        expect(video().muted).toBe(false);
    });

    it('follows the sliders exactly as the music does, live', async () => {
        const settings = TestBed.inject(AudioSettingsService);
        const ready = service.prepare({ video: 'intro' });
        video().dispatchEvent(new Event('canplay'));
        await ready;
        await graph.unlock();

        settings.setMusic(0.35); // half the default music slider
        await service.play();
        expect(audio.context().gains[0].gain.value).toBeCloseTo(MUSIC_BASE_VOLUME * 0.3 * 0.35, 5);

        // Turned all the way up: the music's full level, no cap above it.
        settings.setMaster(1);
        settings.setMusic(1);
        TestBed.tick();
        expect(audio.context().gains[0].gain.value).toBeCloseTo(MUSIC_BASE_VOLUME, 5);

        // And back down follows again, live, while the film plays.
        settings.setMaster(0.3);
        settings.setMusic(0.7);
        TestBed.tick();
        expect(audio.context().gains[0].gain.value).toBeCloseTo(MUSIC_BASE_VOLUME * 0.21, 5);
    });

    it('ends in white: the plate comes up over the picture as the sound goes', async () => {
        vi.useFakeTimers();
        const ready = service.prepare({ video: 'intro' });
        video().dispatchEvent(new Event('canplay'));
        await ready;
        await graph.unlock();
        await service.play();
        service.showSkip('Skip', 'skip');

        const plate = host.querySelector<HTMLElement>('.pmd-intro-plate');
        expect(plate?.style.opacity).toBe('0');
        const done = service.fadeOut(700);
        expect(plate?.style.opacity).toBe('1');
        expect(plate?.style.transition).toContain('700ms');
        // On the game's one white-fade curve (owner R9), not a hard ease-in.
        expect(plate?.style.transition).toContain(WHITE_FADE_CSS_EASING);
        // The Skip button goes with the picture, on a quarter second at most.
        expect(service.skip()?.leavingMs).toBe(250);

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
        // cannot move on iOS than one nobody can hear anywhere. The level
        // still applies, on the attribute this time.
        expect(audio.context().sources).toHaveLength(0);
        expect(video().volume).toBeCloseTo(MUSIC_BASE_VOLUME * 0.21, 5);
    });
});

describe('TitleVideoService: the picture and its Skip button', () => {
    let restoreMedia: () => void;
    let host: HTMLDivElement;
    let service: TitleVideoService;

    beforeEach(() => {
        restoreMedia = stubMediaElementPlayback();
        host = document.createElement('div');
        document.body.appendChild(host);
        service = TestBed.inject(TitleVideoService);
        service.attach(host);
    });

    afterEach(() => {
        service.teardown();
        host.remove();
        restoreMedia();
    });

    /** jsdom lays nothing out: give the layer the canvas box's size. */
    function sizeLayer(width: number, height: number): HTMLElement {
        const root = host.querySelector<HTMLElement>('.pmd-intro-layer');
        if (!root) throw new Error('prepare() built no layer');
        Object.defineProperty(root, 'clientWidth', { configurable: true, value: width });
        Object.defineProperty(root, 'clientHeight', { configurable: true, value: height });
        return root;
    }

    it('sizes the element to the contained picture, the rule the title loop uses (filmRect)', () => {
        void service.prepare({ video: 'intro' });
        sizeLayer(2520, 1080);
        expect(service.picture()).toBeNull();
        service.reveal();

        // A 21:9 box: the 16:9 picture in the middle, bars either side.
        expect(service.picture()).toEqual({ x: 300, y: 0, width: 1920, height: 1080 });
        const video = host.querySelector<HTMLVideoElement>('video')!;
        expect([video.style.left, video.style.top, video.style.width, video.style.height]).toEqual([
            '300px',
            '0px',
            '1920px',
            '1080px',
        ]);
    });

    it('publishes no picture while the layer has no size', () => {
        void service.prepare({ video: 'intro' });
        sizeLayer(0, 0);
        service.reveal();
        expect(service.picture()).toBeNull();
    });

    it('raises the Skip button once, and its press reaches every listener', () => {
        void service.prepare({ video: 'intro' });
        const skipped: string[] = [];
        service.onSkip(() => skipped.push('scene'));

        service.showSkip('Skip ▸', 'Skip the intro');
        service.showSkip('again', 'again');
        expect(service.skip()).toEqual({ text: 'Skip ▸', label: 'Skip the intro', leavingMs: null });

        service.requestSkip();
        expect(skipped).toEqual(['scene']);
    });

    it('has no Skip button before the layer exists', () => {
        service.showSkip('Skip ▸', 'Skip the intro');
        expect(service.skip()).toBeNull();
    });

    it('takes the button, the picture and the listeners down with the layer, and can build it again', () => {
        void service.prepare({ video: 'intro' });
        sizeLayer(1920, 1080);
        service.reveal();
        const skipped: string[] = [];
        service.onSkip(() => skipped.push('old'));
        service.showSkip('Skip ▸', 'Skip the intro');

        service.teardown();
        expect(service.skip()).toBeNull();
        expect(service.picture()).toBeNull();
        service.requestSkip();
        expect(skipped).toEqual([]);

        void service.prepare({ video: 'intro' });
        expect(host.querySelectorAll('.pmd-intro-layer')).toHaveLength(1);
    });
});

describe('filmGain: the film under the player\'s sliders', () => {
    it('is the music service\'s own level at every slider', () => {
        for (const m of [0, 0.05, 0.21, 0.5, 1]) expect(filmGain(m)).toBeCloseTo(MUSIC_BASE_VOLUME * m, 6);
    });

    it('never goes negative', () => {
        expect(filmGain(-1)).toBe(0);
    });
});
