import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    installFakeAudioContext,
    stubMediaElementPlayback,
    type FakeAudioHarness,
    type FakeGainNode,
} from '../../../../testing/fake-audio-context';
import { BALANCE } from '../../../shared/config/balance.config';
import { AudioGraphService } from '../audio-graph/audio-graph.service';
import { AudioSettingsService } from '../audio-settings/audio-settings.service';
import { AMBIENCE_REGISTRY, AMBIENCE_TRACKS } from './ambience-registry';
import type { AmbienceTrack } from './ambience-registry';
import { AmbienceService } from './ambience.service';

/**
 * The ambient beds (owner R21 point 33): the sea at the Landing, the lake at
 * the pond, at row level × master × SFX, through the graph's gain (never
 * `el.volume`, which iOS ignores), fading in and out.
 */
describe('AmbienceService', () => {
    const SHIPPED: readonly AmbienceTrack[] = [
        { id: 'landing-sea', file: 'sound/ambience/landing-sea.mp3', shipped: true, level: 0.5 },
        { id: 'pond-lake', file: 'sound/ambience/pond-lake.mp3', shipped: true, level: 0.25 },
    ];

    let audio: FakeAudioHarness;
    let restoreMedia: () => void;
    let played: string[];
    let paused: string[];

    beforeEach(() => {
        localStorage.clear();
        vi.useFakeTimers();
        audio = installFakeAudioContext();
        restoreMedia = stubMediaElementPlayback();
        played = [];
        paused = [];
        const proto = HTMLMediaElement.prototype as unknown as Record<string, unknown>;
        proto['play'] = function play(this: HTMLMediaElement): Promise<void> {
            played.push(this.src);
            return Promise.resolve();
        };
        proto['pause'] = function pause(this: HTMLMediaElement): void {
            paused.push(this.src);
        };
    });

    afterEach(() => {
        // The service lets its elements go on teardown: while playback is still stubbed.
        TestBed.resetTestingModule();
        audio.restore();
        restoreMedia();
        vi.useRealTimers();
    });

    async function setup(tracks: readonly AmbienceTrack[] = SHIPPED) {
        TestBed.configureTestingModule({ providers: [{ provide: AMBIENCE_REGISTRY, useValue: tracks }] });
        const graph = TestBed.inject(AudioGraphService);
        await graph.unlock();
        const settings = TestBed.inject(AudioSettingsService);
        const ambience = TestBed.inject(AmbienceService);
        ambience.start();
        TestBed.tick();
        return { ambience, settings };
    }

    /** The gain the bed streaming `file` runs through. */
    function gainOf(file: string): FakeGainNode {
        const ctx = audio.context();
        const at = ctx.sources.findIndex(source => source.mediaElement.src.endsWith(file));
        const gain = ctx.gains[at];
        if (at < 0 || !gain) throw new Error(`${file} was never routed`);
        return gain;
    }

    async function settle(ms: number) {
        await vi.advanceTimersByTimeAsync(ms);
    }

    it('swells a bed in from silence to row level × master × SFX, on the gain', async () => {
        const { ambience, settings } = await setup();
        settings.setMaster(0.8);
        settings.setSfx(0.5);

        ambience.play('landing-sea');
        expect(played.at(-1)).toContain('sound/ambience/landing-sea.mp3');
        const gain = gainOf('landing-sea.mp3');
        expect(gain.gain.ramps().at(-1)?.value).toBeCloseTo(0.5 * 0.8 * 0.5, 5);

        await settle(BALANCE.ambience.fadeInMs);
        expect(gain.gain.value).toBeCloseTo(0.2, 5);
        expect(audio.context().sources.at(-1)?.mediaElement.volume).toBe(1);
    });

    it('loops, and asks for CORS before the source (a tainted element is silent through the graph)', async () => {
        const { ambience } = await setup();
        ambience.play('landing-sea');
        const el = audio.context().sources.at(-1)?.mediaElement;
        expect(el?.loop).toBe(true);
        expect(el?.crossOrigin).toBe('anonymous');
    });

    it('follows the master and SFX sliders live, and goes silent with SFX at 0 (no slider of its own)', async () => {
        const { ambience, settings } = await setup();
        ambience.play('landing-sea');
        await settle(BALANCE.ambience.fadeInMs);
        const gain = gainOf('landing-sea.mp3');

        settings.setSfx(0.4);
        TestBed.tick();
        expect(gain.gain.value).toBeCloseTo(0.5 * 0.3 * 0.4, 5);

        settings.setSfx(0);
        TestBed.tick();
        expect(gain.gain.value).toBe(0);

        settings.setSfx(1);
        settings.setMusic(0);
        TestBed.tick();
        // The music slider is not the bed's.
        expect(gain.gain.value).toBeCloseTo(0.5 * 0.3, 5);
    });

    it('lands on a slider moved during the swell', async () => {
        const { ambience, settings } = await setup();
        ambience.play('landing-sea');
        settings.setSfx(0.5);
        TestBed.tick();
        await settle(BALANCE.ambience.fadeInMs);
        expect(gainOf('landing-sea.mp3').gain.value).toBeCloseTo(0.5 * 0.3 * 0.5, 5);
    });

    it('ebbs a bed out on stop, then pauses it', async () => {
        const { ambience } = await setup();
        ambience.play('landing-sea');
        await settle(BALANCE.ambience.fadeInMs);

        ambience.stop('landing-sea');
        expect(ambience.current()).toBeNull();
        expect(paused).toEqual([]);
        await settle(BALANCE.ambience.fadeOutMs);
        expect(gainOf('landing-sea.mp3').gain.value).toBe(0);
        expect(paused.at(-1)).toContain('landing-sea.mp3');
    });

    it('a play during the ebb keeps the bed going (a quick leave and return)', async () => {
        const { ambience } = await setup();
        ambience.play('landing-sea');
        await settle(BALANCE.ambience.fadeInMs);
        ambience.stop('landing-sea');
        await settle(BALANCE.ambience.fadeOutMs / 2);
        ambience.play('landing-sea');
        await settle(BALANCE.ambience.fadeOutMs + BALANCE.ambience.fadeInMs);

        expect(paused).toEqual([]);
        expect(gainOf('landing-sea.mp3').gain.value).toBeCloseTo(0.5 * 0.3, 5);
        // One element for the session, never re-tapped.
        expect(audio.context().sources).toHaveLength(1);
    });

    it('the pond replaces the sea while it is up and gives it back after', async () => {
        const { ambience } = await setup();
        ambience.play('landing-sea');
        await settle(BALANCE.ambience.fadeInMs);

        ambience.play('pond-lake');
        expect(ambience.current()).toBe('pond-lake');
        await settle(BALANCE.ambience.fadeInMs);
        expect(gainOf('pond-lake.mp3').gain.value).toBeCloseTo(0.25 * 0.3, 5);
        expect(gainOf('landing-sea.mp3').gain.value).toBe(0);
        expect(paused.at(-1)).toContain('landing-sea.mp3');

        ambience.stop('pond-lake');
        expect(ambience.current()).toBe('landing-sea');
        await settle(BALANCE.ambience.fadeInMs);
        expect(gainOf('landing-sea.mp3').gain.value).toBeCloseTo(0.5 * 0.3, 5);
        expect(gainOf('pond-lake.mp3').gain.value).toBe(0);
    });

    it('claims are idempotent: a second play moves a bed up, a stop of nothing does nothing', async () => {
        const { ambience } = await setup();
        ambience.stop('pond-lake');
        ambience.play('landing-sea');
        ambience.play('pond-lake');
        ambience.play('landing-sea');
        expect(ambience.current()).toBe('landing-sea');
        ambience.stop('landing-sea');
        expect(ambience.current()).toBe('pond-lake');
        ambience.stop('pond-lake');
        expect(ambience.current()).toBeNull();
    });

    it('an unshipped row is claimed but never fetched, and a shipped claim under it keeps sounding', async () => {
        const { ambience } = await setup([SHIPPED[0], { ...SHIPPED[1], shipped: false }]);
        ambience.play('landing-sea');
        ambience.play('pond-lake');
        expect(ambience.isClaimed('pond-lake')).toBe(true);
        expect(ambience.current()).toBe('landing-sea');
        expect(played.some(src => src.includes('pond-lake'))).toBe(false);
    });

    it('a bed the autoplay policy refused starts on the next gesture, if still wanted', async () => {
        const { ambience } = await setup();
        const proto = HTMLMediaElement.prototype as unknown as Record<string, unknown>;
        let refuse = true;
        proto['play'] = function play(this: HTMLMediaElement): Promise<void> {
            played.push(this.src);
            if (refuse) return Promise.reject(Object.assign(new Error('no gesture'), { name: 'NotAllowedError' }));
            return Promise.resolve();
        };
        ambience.play('landing-sea');
        await settle(0);
        expect(played).toHaveLength(1);

        refuse = false;
        window.dispatchEvent(new KeyboardEvent('keydown'));
        await settle(0);
        expect(played).toHaveLength(2);
        // …once: the retry unhooks itself.
        window.dispatchEvent(new KeyboardEvent('keydown'));
        expect(played).toHaveLength(2);
    });

    it('today every row is unshipped, so nothing is asked of the CDN until its loop is uploaded', async () => {
        expect(AMBIENCE_TRACKS.map(track => track.id).sort()).toEqual(['landing-sea', 'pond-lake']);
        for (const track of AMBIENCE_TRACKS) expect(track.file.startsWith('sound/ambience/')).toBe(true);
        const { ambience } = await setup(AMBIENCE_TRACKS);
        ambience.play('landing-sea');
        ambience.play('pond-lake');
        expect(played).toEqual([]);
    });
});
