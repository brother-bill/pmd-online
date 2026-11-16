import { TestBed } from '@angular/core/testing';
import { gameCivilMinutes } from '@singularity/pmd-contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lightingAtTime } from '../../../shared/lib/lighting/lighting-clock';
import { LightingSpriteFixture, sceneFixture } from '../../../shared/lib/lighting/lighting-test-fixtures';
import { DistrictLighting } from '../scenes/district/district-lighting';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { atGameCivilHour, installLightingDebug, TownLightingService, type TownLightingDebug } from './town-lighting.service';

const host = window as Window & { __pmdLighting?: TownLightingDebug };
/** New York civil hours of an instant: what the lighting reads. */
const civilHour = (date: Date) => gameCivilMinutes(date) / 60;
afterEach(() => { TestBed.resetTestingModule(); vi.useRealTimers(); delete host.__pmdLighting; });

describe('town lighting client clock', () => {
    it('gates the console hook and restores its previous owner idempotently', () => {
        const previous = { setHour: vi.fn(), clear: vi.fn() };
        const next = { setHour: vi.fn(), clear: vi.fn() };
        const local = { __pmdLighting: previous };
        installLightingDebug(local, false, next)();
        expect(local.__pmdLighting).toBe(previous);
        const dispose = installLightingDebug(local, true, next);
        expect(local.__pmdLighting).toBe(next);
        dispose(); dispose();
        expect(local.__pmdLighting).toBe(previous);
        const release = installLightingDebug(local, true, next);
        local.__pmdLighting = previous;
        release();
        expect(local.__pmdLighting).toBe(previous);
    });

    it('is the server clock across New York midnight; the debug hook pins a New York hour in memory and clears to it', () => {
        vi.useFakeTimers();
        // 03:59Z on 4 October is 23:59 EDT on the 3rd.
        vi.setSystemTime(new Date('2026-10-04T03:59:00Z'));
        const service = TestBed.inject(TownLightingService);
        const saved = localStorage.getItem('pmd:ui-settings');
        expect(Math.floor(civilHour(service.now()))).toBe(23);
        vi.setSystemTime(new Date('2026-10-04T04:01:00Z'));
        expect(Math.floor(civilHour(service.now()))).toBe(0);
        host.__pmdLighting!.setHour(19.5);
        // 19:30 EDT on the same New York day as 00:01 EDT on the 4th.
        expect(service.now()).toEqual(new Date('2026-10-04T23:30:00Z'));
        host.__pmdLighting!.setHour(NaN);
        host.__pmdLighting!.setHour(24);
        expect(civilHour(service.now())).toBe(19.5);
        expect(localStorage.getItem('pmd:ui-settings')).toBe(saved);
        host.__pmdLighting!.clear();
        expect(service.now()).toEqual(new Date('2026-10-04T04:01:00Z'));
    });

    it('pins a New York hour exactly on the day the clocks change', () => {
        // 15:00Z on 1 November 2026 is 10:00 EST; 00:30 that morning was
        // still EDT, so the hook's first shift lands an hour off and the
        // second corrects it.
        const instant = new Date('2026-11-01T15:00:00Z');
        expect(atGameCivilHour(instant, 0.5)).toEqual(new Date('2026-11-01T04:30:00Z'));
        expect(atGameCivilHour(instant, 21)).toEqual(new Date('2026-11-02T02:00:00Z'));
        expect(civilHour(atGameCivilHour(new Date('2026-03-08T20:00:00Z'), 1.25))).toBe(1.25);
    });

    it('follows ServerClock rather than this device, and repaints when a re-sync moves it', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-10-04T16:00:00Z'));
        const service = TestBed.inject(TownLightingService);
        const clock = TestBed.inject(ServerClock);
        const update = vi.fn();
        service.subscribe(update);
        TestBed.tick();
        update.mockClear();
        // The server is five hours ahead of this device: 21:00Z, 17:00 EDT.
        clock.pin({ offsetMs: 5 * 3_600_000, trusted: true });
        expect(update).toHaveBeenCalledOnce();
        expect(civilHour(service.now())).toBeCloseTo(17, 6);
        host.__pmdLighting!.setHour(6);
        expect(service.now()).toEqual(new Date('2026-10-04T10:00:00Z'));
        clock.unpin();
    });

    it('notifies reduced-motion changes and releases subscriptions and the hook on disposal', () => {
        const previous = { setHour: vi.fn(), clear: vi.fn() };
        host.__pmdLighting = previous;
        const service = TestBed.inject(TownLightingService);
        const settings = TestBed.inject(UiSettingsService);
        settings.setReduceMotion(false);
        const profile = service.profile({});
        const update = vi.fn();
        const release = service.subscribe(update);
        TestBed.tick();
        update.mockClear();
        settings.setReduceMotion(true);
        TestBed.tick();
        expect(profile.reducedMotion).toBe(true);
        expect(profile.alwaysDaytime).toBe(false);
        expect(update).toHaveBeenCalledOnce();
        release(); release(); update.mockClear();
        host.__pmdLighting!.setHour(20);
        expect(update).not.toHaveBeenCalled();
        const oldHook = host.__pmdLighting!;
        TestBed.resetTestingModule();
        expect(host.__pmdLighting).toBe(previous);
        // The pinned hour went with the service: back to the (device) clock.
        expect(Math.abs(service.now().getTime() - Date.now())).toBeLessThan(1_000);
        oldHook.clear();
        expect(update).not.toHaveBeenCalled();
    });
});

describe('the Settings time-of-day slider (setDevHour, square v4 2026-10-22)', () => {
    it('pins the same New York hour the console hook does, as a signal, and the live clock clears it', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-10-04T16:00:00Z'));
        const service = TestBed.inject(TownLightingService);
        const repaint = vi.fn();
        service.subscribe(repaint);
        expect(service.pinnedHour()).toBeUndefined();
        service.setDevHour(22);
        expect(service.pinnedHour()).toBe(22);
        expect(civilHour(service.now())).toBe(22);
        expect(repaint).toHaveBeenCalled();
        // Out of range or not a number: ignored, the pin stands.
        for (const junk of [-1, 24, NaN, Infinity]) service.setDevHour(junk);
        expect(service.pinnedHour()).toBe(22);
        host.__pmdLighting!.setHour(6.5);
        expect(service.pinnedHour()).toBe(6.5);
        service.setDevHour(undefined);
        expect(service.pinnedHour()).toBeUndefined();
        expect(service.now()).toEqual(new Date('2026-10-04T16:00:00Z'));
    });
});

describe('Always daytime lighting preference', () => {
    it('repaints active outdoor controllers without a scene frame or reload', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-10-04T01:00:00Z')); // 21:00 EDT
        const service = TestBed.inject(TownLightingService);
        const settings = TestBed.inject(UiSettingsService);
        const visits = [sceneFixture(), sceneFixture()].map(({ scene }) => {
            const controller = DistrictLighting.create(scene, { lighting: {} }, service)!;
            const actor = new LightingSpriteFixture();
            controller.register({ kind: 'actor', sprite: actor.asSprite() });
            return { controller, actor };
        });
        try {
            TestBed.tick();
            const night = visits.map(({ actor }) => actor.tintTopLeft);
            expect(night.every(tint => tint !== 0xffffff)).toBe(true);
            settings.setAlwaysDaytime(true);
            TestBed.tick();
            expect(visits.map(({ actor }) => actor.tintTopLeft)).toEqual([0xffffff, 0xffffff]);
            settings.setAlwaysDaytime(false);
            TestBed.tick();
            expect(visits.map(({ actor }) => actor.tintTopLeft)).toEqual(night);
        } finally {
            for (const { controller } of visits) controller.destroy();
        }
    });

    it('refreshes all live subscribers with neutral daylight, then the current clock frame', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-10-04T01:00:00Z')); // 21:00 EDT
        const service = TestBed.inject(TownLightingService);
        const settings = TestBed.inject(UiSettingsService);
        const profile = service.profile({});
        const readFrame = () => lightingAtTime(service.now(), profile);
        const first = vi.fn(readFrame), second = vi.fn(readFrame);
        service.subscribe(first);
        service.subscribe(second);
        TestBed.tick();
        expect(first.mock.results.at(-1)?.value.duskMix).toBe(1);
        first.mockClear(); second.mockClear();
        settings.setAlwaysDaytime(true);
        TestBed.tick();
        const neutral = lightingAtTime(new Date(), { alwaysDaytime: true });
        expect(first).toHaveReturnedWith(neutral);
        expect(second).toHaveReturnedWith(neutral);
        expect(first).toHaveBeenCalledOnce();
        // Time passes while daylight is held; disabling must not restore a stale frame.
        vi.setSystemTime(new Date('2026-10-04T10:30:00Z'));
        settings.setAlwaysDaytime(false);
        TestBed.tick();
        expect(first.mock.results.at(-1)?.value).toEqual(lightingAtTime(new Date(), {}));
        expect(second.mock.results.at(-1)?.value).toEqual(lightingAtTime(new Date(), {}));
    });

    it('takes precedence over the debug clock without clearing it and keeps motion independent', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-10-04T01:00:00Z')); // 21:00 EDT
        const service = TestBed.inject(TownLightingService);
        const settings = TestBed.inject(UiSettingsService);
        const profile = service.profile({});
        settings.setReduceMotion(true);
        host.__pmdLighting!.setHour(21);
        settings.setAlwaysDaytime(true);
        expect(lightingAtTime(service.now(), profile)).toEqual(lightingAtTime(new Date(), { alwaysDaytime: true }));
        host.__pmdLighting!.setHour(22);
        settings.setReduceMotion(false);
        expect(profile.reducedMotion).toBe(false);
        expect(lightingAtTime(service.now(), profile).lightModulation).toBe(1);
        settings.setAlwaysDaytime(false);
        expect(civilHour(service.now())).toBe(22);
        expect(lightingAtTime(service.now(), profile).duskMix).toBe(1);
        settings.setReduceMotion(true);
        expect(lightingAtTime(service.now(), profile).lightModulation).toBe(1);
        host.__pmdLighting!.clear();
        expect(lightingAtTime(service.now(), profile)).toEqual(lightingAtTime(new Date(), { reducedMotion: true }));
    });

    it('retains authored daytime and reduced-motion restrictions', () => {
        const service = TestBed.inject(TownLightingService);
        const settings = TestBed.inject(UiSettingsService);
        settings.setAlwaysDaytime(false);
        settings.setReduceMotion(false);
        const profile = service.profile({ alwaysDaytime: true, reducedMotion: true });
        expect(profile.alwaysDaytime).toBe(true);
        expect(profile.reducedMotion).toBe(true);
    });
});
