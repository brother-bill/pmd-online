import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    installFakeAudioContext,
    stubMediaElementPlayback,
    type FakeAudioHarness,
} from '../../../../testing/fake-audio-context';
import { AudioGraphService } from './audio-graph.service';

/**
 * The iOS fix, at the level it actually lives at (bug, 2026-09-22: *"audio
 * sliders do nothing on iOS"*).
 *
 * `HTMLMediaElement.volume` is read-only on every iOS browser — the
 * assignment is accepted and discarded — so what these specs are really
 * asserting is a negative: **once an element is on the graph, nothing
 * writes `el.volume` again**. A spec that only checked `gain.value` would
 * stay green through a regression that wrote both and let the element win
 * on desktop while iOS heard nothing change.
 *
 * The other half is WHEN. A context created before the page has been
 * gestured at is `suspended`, and an element routed into a suspended
 * context is silent though its `play()` resolves — so the service must
 * hold elements on the fallback until a gesture, then upgrade them.
 */
describe('AudioGraphService', () => {
    let audio: FakeAudioHarness;
    let restoreMedia: () => void;

    beforeEach(() => {
        audio = installFakeAudioContext();
        restoreMedia = stubMediaElementPlayback();
    });

    afterEach(() => {
        audio.restore();
        restoreMedia();
        vi.useRealTimers();
    });

    function service(): AudioGraphService {
        return TestBed.inject(AudioGraphService);
    }

    /** An element that would stream from the CDN in a browser. */
    function element(): HTMLAudioElement {
        const el = new Audio();
        el.crossOrigin = 'anonymous';
        el.src = 'https://assets.example/sound/theme.mp3';
        return el;
    }

    it('keeps the level on el.volume until a gesture gets the context running', () => {
        const el = element();
        const level = service().volumeFor(el);

        level.set(0.5);

        expect(level.routed).toBe(false);
        expect(el.volume).toBe(0.5);
        // Nothing was built: a suspended context's nodes are a silent track.
        expect(audio.contexts).toHaveLength(0);
    });

    it('routes the element through source → gain → destination on unlock', async () => {
        const graph = service();
        const el = element();
        const level = graph.volumeFor(el);

        expect(await graph.unlock()).toBe(true);

        const ctx = audio.context();
        expect(ctx.resumeCalls).toBe(1);
        expect(ctx.state).toBe('running');
        expect(level.routed).toBe(true);
        expect(ctx.sources[0].mediaElement).toBe(el);
        expect(ctx.sources[0].connectedTo).toBe(ctx.gains[0]);
        expect(ctx.gains[0].connectedTo).toBe(ctx.destination);
        // The graph owns the level now; the element is left wide open so a
        // browser where `el.volume` works does not apply the gain twice.
        expect(el.volume).toBe(1);
    });

    it('writes the slider to the gain and never back to the element', async () => {
        const graph = service();
        const el = element();
        const level = graph.volumeFor(el);
        await graph.unlock();

        level.set(0.42);

        expect(audio.context().gains[0].gain.value).toBeCloseTo(0.42, 5);
        expect(el.volume).toBe(1);
    });

    it('carries the level across the upgrade, so a fade-in does not blast', async () => {
        const graph = service();
        const el = element();
        const level = graph.volumeFor(el);
        level.set(0); // muted for a fade-in, while still on the fallback

        await graph.unlock();

        expect(audio.context().gains[0].gain.value).toBe(0);
        expect(level.value).toBe(0);
    });

    it('takes 0 as silence rather than clamping it away', async () => {
        const graph = service();
        const level = graph.volumeFor(element());
        await graph.unlock();

        level.set(0);

        expect(audio.context().gains[0].gain.value).toBe(0);
    });

    it('clamps out of range levels — a gain node would happily clip', async () => {
        const graph = service();
        const level = graph.volumeFor(element());
        await graph.unlock();

        level.set(4);
        expect(audio.context().gains[0].gain.value).toBe(1);
        level.set(-1);
        expect(audio.context().gains[0].gain.value).toBe(0);
    });

    it('fades by scheduling a ramp on the gain, and lands exactly on target', async () => {
        vi.useFakeTimers();
        const graph = service();
        const el = element();
        const level = graph.volumeFor(el);
        await graph.unlock();
        level.set(0.8);

        const gain = audio.context().gains[0].gain;
        const done = level.fadeTo(0, 600);

        const ramp = gain.ramps().at(-1);
        expect(ramp?.value).toBe(0);
        // τ = ms/1000/4: four time constants is ~98% of the way down.
        expect(ramp?.tau).toBeCloseTo(0.15, 5);
        expect(level.fading).toBe(true);
        expect(el.volume).toBe(1); // untouched throughout — the iOS guarantee

        await vi.advanceTimersByTimeAsync(600);
        await done;

        expect(level.fading).toBe(false);
        expect(gain.value).toBe(0);
        expect(el.volume).toBe(1);
    });

    it('steps el.volume for a fade when there is no WebAudio at all', async () => {
        vi.useFakeTimers();
        audio.restore();
        const scope = window as unknown as Record<string, unknown>;
        const had = Object.prototype.hasOwnProperty.call(scope, 'AudioContext');
        delete scope['AudioContext'];

        const graph = service();
        const el = element();
        const level = graph.volumeFor(el);
        level.set(1);

        expect(await graph.unlock()).toBe(false);
        expect(graph.state()).toBe('unsupported');

        const done = level.fadeTo(0, 200);
        await vi.advanceTimersByTimeAsync(100);
        expect(el.volume).toBeGreaterThan(0);
        expect(el.volume).toBeLessThan(1);
        await vi.advanceTimersByTimeAsync(100);
        await done;
        expect(el.volume).toBe(0);

        if (had) scope['AudioContext'] = undefined;
    });

    it('resolves a cancelled fade instead of leaving its caller hanging', async () => {
        vi.useFakeTimers();
        const graph = service();
        const level = graph.volumeFor(element());
        await graph.unlock();
        level.set(1);

        const done = level.fadeTo(0, 5000);
        level.cancel();

        await expect(done).resolves.toBeUndefined();
        expect(level.fading).toBe(false);
        // Frozen where it got to, and no longer gliding toward 0.
        const ops = audio.context().gains[0].gain.ops();
        expect(ops.at(-1)).toBe('setValueAtTime');
    });

    it('stays suspended, and on the fallback, when resume is refused', async () => {
        const graph = service();
        const el = element();
        const level = graph.volumeFor(el);
        // First unlock builds the context; make that one refuse.
        void graph.unlock();
        audio.context().allowResume = false;
        audio.context().state = 'suspended';

        expect(await graph.unlock()).toBe(false);
        expect(level.routed).toBe(false);

        level.set(0.25);
        expect(el.volume).toBe(0.25);
    });

    it('unlocks itself on the first gesture, with nobody asking it to', async () => {
        const graph = service();
        const level = graph.volumeFor(element());

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await Promise.resolve();
        await Promise.resolve();

        expect(level.routed).toBe(true);
        expect(audio.context().state).toBe('running');
    });

    it('disconnects a released element and refuses to re-route it', async () => {
        const graph = service();
        const el = element();
        graph.volumeFor(el);
        await graph.unlock();
        const ctx = audio.context();

        graph.release(el);

        expect(ctx.sources[0].disconnected).toBe(true);
        expect(ctx.gains[0].disconnected).toBe(true);
        // A second tap of the same element throws in every real engine; the
        // revived handle must fall back rather than blow up.
        const again = graph.volumeFor(el);
        again.set(0.3);
        expect(again.routed).toBe(false);
        expect(el.volume).toBe(0.3);
    });

    it('honours route:false — a tainted element must stay off the graph', async () => {
        const graph = service();
        const el = element();
        const level = graph.volumeFor(el, { route: false });

        await graph.unlock();

        expect(level.routed).toBe(false);
        level.set(0.6);
        expect(el.volume).toBe(0.6);
        expect(audio.context().sources).toHaveLength(0);
    });
    it('an element made while the context is interrupted waits, and the next gesture routes it', async () => {
        const graph = service();
        graph.volumeFor(element());
        await graph.unlock();
        const ctx = audio.context();
        // iOS, the page back from the background: the first gesture's hook is long gone.
        ctx.moveTo('suspended');

        const el = element();
        const level = graph.volumeFor(el);
        expect(level.routed).toBe(false);

        window.dispatchEvent(new PointerEvent('pointerdown'));
        await Promise.resolve();
        await Promise.resolve();

        expect(level.routed).toBe(true);
        level.set(0.1);
        expect(ctx.gains.at(-1)?.gain.value).toBeCloseTo(0.1, 5);
        expect(el.volume).toBe(1);
    });

    it('a context that resumes by itself routes everything waiting at once', async () => {
        const graph = service();
        await graph.unlock();
        const ctx = audio.context();
        ctx.moveTo('suspended');
        const level = graph.volumeFor(element());
        expect(level.routed).toBe(false);

        ctx.moveTo('running');
        await Promise.resolve();

        expect(level.routed).toBe(true);
    });
});
