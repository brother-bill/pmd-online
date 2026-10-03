import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
