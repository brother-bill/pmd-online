import { MediaMatcher } from '@angular/cdk/layout';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_GRAPHICS_LIMITS, graphicsPreset } from '../../../shared/lib/graphics/graphics-settings';
import { GraphicsSettingsService } from './graphics-settings.service';

/**
 * Settings → Video's store (#3531): the row a 3D view draws at, kept per
 * device in localStorage (`worker-state.setup.ts` empties it per test), and
 * Auto's verdict on this device.
 */

const KEY = 'pmd:graphics';

function make(phone = false): GraphicsSettingsService {
    TestBed.configureTestingModule({
        providers: [{ provide: MediaMatcher, useValue: { matchMedia: () => ({ matches: phone }) } }],
    });
    return TestBed.inject(GraphicsSettingsService);
}

/** A second visit: a fresh service reading what the first one stored. */
function reopen(phone = false): GraphicsSettingsService {
    TestBed.resetTestingModule();
    return make(phone);
}

const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null;

afterEach(() => TestBed.resetTestingModule());

describe('GraphicsSettingsService', () => {
    it('starts at Auto with nothing stored, standing at what it can guess without a GPU: High on a desktop, Low on a small phone', () => {
        const desktop = make();
        expect(desktop.mode()).toBe('auto');
        expect(desktop.autoVerdict()).toBeNull();
        expect(desktop.preset()).toBe('high');
        expect(desktop.settings()).toEqual(graphicsPreset('high'));
        expect(desktop.limits()).toEqual(DEFAULT_GRAPHICS_LIMITS);
        expect(stored()).toBeNull();

        TestBed.resetTestingModule();
        // jsdom tells no memory, which Auto counts as 8 GB: a phone screen with 8 GB is Medium.
        expect(make(true).preset()).toBe('medium');
    });

    it('persists a preset, a Custom row and the caps per device, and reads them back', () => {
        const first = make();
        first.setMode('ultra');
        expect(first.settings()).toEqual(graphicsPreset('ultra'));
        expect(reopen().mode()).toBe('ultra');

        const second = reopen();
        second.setControl('foliageDensity', 0.5);
        expect(second.mode()).toBe('custom');
        expect(second.preset()).toBeNull();
        // Custom starts from the row in force: Ultra, with one control moved.
        expect(second.settings()).toEqual({ ...graphicsPreset('ultra'), foliageDensity: 0.5 });
        second.setLimit('fpsCap', 30);
        second.setLimit('devicePixelRatioCap', 1);

        const third = reopen();
        expect(third.mode()).toBe('custom');
        expect(third.settings()).toEqual({ ...graphicsPreset('ultra'), foliageDensity: 0.5 });
        expect(third.limits()).toEqual({ devicePixelRatioCap: 1, fpsCap: 30 });
        expect(stored()).toMatchObject({ v: 1, mode: 'custom' });

        // A preset again keeps the Custom row for later; the settings are the preset's.
        third.setMode('low');
        expect(third.settings()).toEqual(graphicsPreset('low'));
        third.setControl('bloom', true);
        expect(third.settings()).toEqual({ ...graphicsPreset('low'), bloom: true });
    });

    it('a cap never makes the quality Custom', () => {
        const service = make();
        service.setMode('medium');
        service.setLimit('fpsCap', 60);
        expect(service.mode()).toBe('medium');
        // A value no control offers is not stored.
        service.setLimit('fpsCap', 144);
        expect(service.limits().fpsCap).toBe(0);
    });

    it('reads a corrupt or hand-edited record as safely as it can', () => {
        localStorage.setItem(KEY, '{not json');
        expect(make().mode()).toBe('auto');
        localStorage.setItem(KEY, JSON.stringify({
            v: 1, mode: 'extreme', custom: { shadowMapSize: 99999 }, limits: { fpsCap: 7 }, auto: { preset: 'mega', probed: true },
        }));
        const service = reopen();
        expect(service.mode()).toBe('auto');
        expect(service.autoVerdict()).toBeNull();
        expect(service.limits()).toEqual(DEFAULT_GRAPHICS_LIMITS);
        // A Custom row asking for a 64k shadow map gets the largest there is.
        localStorage.setItem(KEY, JSON.stringify({ v: 1, mode: 'custom', custom: { shadowMapSize: 65536 } }));
        const custom = reopen();
        expect(custom.mode()).toBe('custom');
        expect(custom.settings()).toEqual({ ...graphicsPreset('high'), shadowMapSize: 4096 });
    });

    it('carries a pinned two-step choice over on the first visit: Light is Low, Full is High', () => {
        localStorage.setItem('pmd:3d-quality', 'light');
        expect(make().mode()).toBe('low');
        localStorage.setItem('pmd:3d-quality', 'full');
        expect(reopen().mode()).toBe('high');
        localStorage.setItem('pmd:3d-quality', 'auto');
        expect(reopen().mode()).toBe('auto');
        // Once Video has a record of its own, the old key is not read.
        localStorage.setItem('pmd:3d-quality', 'light');
        const service = reopen();
        service.setMode('ultra');
        expect(reopen().mode()).toBe('ultra');
    });

    describe('Auto', () => {
        const rtx = { gpu: 'NVIDIA GeForce RTX 3070', memoryGb: 16, mobile: false };

        it('guesses once, probes once, and keeps the verdict for the next visit', () => {
            const service = make();
            expect(service.autoWanted()).toBe(true);
            service.recordAutoGuess(rtx);
            expect(service.autoVerdict()).toEqual({ preset: 'ultra', probed: false });
            // A second guess does not move a standing one.
            service.recordAutoGuess({ gpu: 'Google SwiftShader', mobile: false });
            expect(service.preset()).toBe('ultra');
            service.recordAutoProbe(30, rtx);
            expect(service.autoVerdict()).toEqual({ preset: 'high', probed: true });
            expect(service.autoWanted()).toBe(false);
            expect(service.settings()).toEqual(graphicsPreset('high'));

            const next = reopen();
            expect(next.autoVerdict()).toEqual({ preset: 'high', probed: true });
            expect(next.autoWanted()).toBe(false);
        });

        it('records nothing while a preset is chosen', () => {
            const service = make();
            service.setMode('medium');
            expect(service.autoWanted()).toBe(false);
            service.recordAutoGuess(rtx);
            service.recordAutoProbe(120, rtx);
            expect(service.autoVerdict()).toBeNull();
            expect(service.autoStepDown()).toBeNull();
            expect(service.preset()).toBe('medium');
        });

        it('steps down one preset at a time, to Low and no further, telling the player only the first time on this device', () => {
            const service = make();
            service.recordAutoProbe(50, rtx);
            expect(service.preset()).toBe('ultra');
            expect(service.autoStepDown()).toEqual({ preset: 'high', tell: true });
            expect(service.autoStepDown()).toEqual({ preset: 'medium', tell: false });
            const next = reopen();
            expect(next.preset()).toBe('medium');
            expect(next.autoStepDown()).toEqual({ preset: 'low', tell: false });
            expect(next.autoStepDown()).toBeNull();
        });

        it('choosing Auto, or Reset to Auto, forgets the verdict and the caps go back to their defaults', () => {
            const service = make();
            service.recordAutoProbe(50, rtx);
            service.setLimit('fpsCap', 30);
            service.setMode('auto');
            expect(service.autoVerdict()).toBeNull();
            expect(service.limits().fpsCap).toBe(30);
            service.recordAutoProbe(50, rtx);
            service.setControl('renderScale', 0.5);
            service.resetToAuto();
            expect(service.mode()).toBe('auto');
            expect(service.autoVerdict()).toBeNull();
            expect(service.autoWanted()).toBe(true);
            expect(service.limits()).toEqual(DEFAULT_GRAPHICS_LIMITS);
            expect(reopen().mode()).toBe('auto');
        });

        it('Reset to Auto with a 3D view up stands at the guess from the GPU it told, never the blind High', () => {
            const service = make();
            // The camp's context told a software rasteriser; the player had picked Low.
            service.device('Google SwiftShader');
            service.setMode('low');
            service.resetToAuto();
            expect(service.autoVerdict()).toBeNull();
            expect(service.preset()).toBe('low');
            expect(service.autoWanted()).toBe(true);
        });

        it('reads the device off navigator and the phone layout query', () => {
            expect(make(true).device('Mali-G78').mobile).toBe(true);
            expect(reopen(false).device('NVIDIA').gpu).toBe('NVIDIA');
        });
    });
});
