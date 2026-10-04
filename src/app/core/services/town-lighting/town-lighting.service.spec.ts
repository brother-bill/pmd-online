import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lightingAtTime } from '../../../shared/lib/lighting/lighting-clock';
import { LightingSpriteFixture, sceneFixture } from '../../../shared/lib/lighting/lighting-test-fixtures';
import { DistrictLighting } from '../../scenes/district/district-lighting';
import { UiSettingsService } from '../ui-settings/ui-settings.service';
import { installLightingDebug, TownLightingService, type TownLightingDebug } from './town-lighting.service';

const host = window as Window & { __pmdLighting?: TownLightingDebug };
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

    it('uses local civil time across midnight, keeps overrides in memory and clears to the current clock', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 9, 3, 23, 59));
        const service = TestBed.inject(TownLightingService);
        const saved = localStorage.getItem('pmd:ui-settings');
        expect(service.now().getHours()).toBe(23);
        vi.setSystemTime(new Date(2026, 9, 4, 0, 1));
        expect(service.now().getDate()).toBe(4);
        expect(service.now().getHours()).toBe(0);
        host.__pmdLighting!.setHour(19.5);
        expect([service.now().getHours(), service.now().getMinutes()]).toEqual([19, 30]);
        host.__pmdLighting!.setHour(NaN);
        host.__pmdLighting!.setHour(24);
        expect(service.now().getHours()).toBe(19);
        expect(localStorage.getItem('pmd:ui-settings')).toBe(saved);
        host.__pmdLighting!.clear();
        expect(service.now().getHours()).toBe(0);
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
        expect(service.now().getHours()).toBe(new Date().getHours());
        oldHook.clear();
        expect(update).not.toHaveBeenCalled();
    });
});

describe('Always daytime lighting preference', () => {
    it('repaints active outdoor controllers without a scene frame or reload', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 9, 3, 21));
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
        vi.setSystemTime(new Date(2026, 9, 3, 21));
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
        vi.setSystemTime(new Date(2026, 9, 4, 6, 30));
        settings.setAlwaysDaytime(false);
        TestBed.tick();
        expect(first.mock.results.at(-1)?.value).toEqual(lightingAtTime(new Date(), {}));
        expect(second.mock.results.at(-1)?.value).toEqual(lightingAtTime(new Date(), {}));
    });

    it('takes precedence over the debug clock without clearing it and keeps motion independent', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 9, 3, 21));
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
        expect(service.now().getHours()).toBe(22);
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
