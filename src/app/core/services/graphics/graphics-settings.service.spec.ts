import { MediaMatcher } from '@angular/cdk/layout';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_GRAPHICS_LIMITS, graphicsPreset } from '../../../shared/lib/graphics/graphics-settings';
import { GraphicsAutoRun } from './graphics-auto-run';
import { GRAPHICS_REDUCED_DATA, GraphicsSettingsService } from './graphics-settings.service';

/**
 * Settings → Video's store (#3531): the row a 3D view draws at, kept per
 * device in localStorage (`worker-state.setup.ts` empties it per test), and
 * Auto's verdict on this device.
 */

const KEY = 'pmd:graphics';

function make(phone = false, reducedData = false): GraphicsSettingsService {
    TestBed.configureTestingModule({
        providers: [
            { provide: MediaMatcher, useValue: { matchMedia: () => ({ matches: phone }) } },
            { provide: GRAPHICS_REDUCED_DATA, useValue: () => reducedData },
        ],
    });
    return TestBed.inject(GraphicsSettingsService);
}

/** A second visit: a fresh service reading what the first one stored. */
function reopen(phone = false, reducedData = false): GraphicsSettingsService {
    TestBed.resetTestingModule();
    return make(phone, reducedData);
}

const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null;

afterEach(() => TestBed.resetTestingModule());

describe('GraphicsSettingsService', () => {
    it('starts at Auto with nothing stored, standing at what it can guess without a GPU: Medium on a desktop, Low on a small phone', () => {
        const desktop = make();
        expect(desktop.mode()).toBe('auto');
        expect(desktop.autoVerdict()).toBeNull();
        expect(desktop.preset()).toBe('medium');
        expect(desktop.settings()).toEqual(graphicsPreset('medium'));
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
            expect(service.autoVerdict()).toEqual({ preset: 'medium', probed: false });
            // A second guess does not move a standing one.
            service.recordAutoGuess({ gpu: 'Google SwiftShader', mobile: false });
            expect(service.preset()).toBe('medium');
            service.recordAutoProbe(30, rtx);
            expect(service.autoVerdict()).toEqual({ preset: 'low', probed: true });
            expect(service.autoWanted()).toBe(false);
            expect(service.settings()).toEqual(graphicsPreset('low'));

            const next = reopen();
            expect(next.autoVerdict()).toEqual({ preset: 'low', probed: true });
            expect(next.autoWanted()).toBe(false);
        });

        describe('never above Medium (owner, 2026-12-06)', () => {
            const strongest = { gpu: 'NVIDIA GeForce RTX 4090', memoryGb: 64, mobile: false };

            it('guesses, probes and settles at Medium on a strong device drawing fast, across a whole run', () => {
                const service = make();
                const run = new GraphicsAutoRun(service, () => undefined);
                run.begin(strongest.gpu);
                // 240 fps across the probe's window and long past it: the probe would step up, the watch never fires.
                for (let frame = 0; frame <= 2000; frame++) run.frame(frame * (1000 / 240));
                run.stop();
                expect(service.autoVerdict()).toEqual({ preset: 'medium', probed: true });
                expect(service.preset()).toBe('medium');
                expect(service.settings()).toEqual(graphicsPreset('medium'));
                expect(reopen().preset()).toBe('medium');
            });

            it('guess and probe called directly stay at Medium too', () => {
                const service = make();
                service.recordAutoGuess(strongest);
                expect(service.autoVerdict()).toEqual({ preset: 'medium', probed: false });
                service.recordAutoProbe(240, strongest);
                expect(service.autoVerdict()).toEqual({ preset: 'medium', probed: true });
            });

            it('brings a High or Ultra verdict an earlier build stored down to Medium, and the watch still steps it to Low', () => {
                for (const preset of ['high', 'ultra'] as const) {
                    localStorage.setItem(KEY, JSON.stringify({ v: 1, mode: 'auto', limits: DEFAULT_GRAPHICS_LIMITS, auto: { preset, probed: true } }));
                    const service = reopen();
                    expect(service.autoVerdict(), preset).toEqual({ preset: 'medium', probed: true });
                    expect(service.preset(), preset).toBe('medium');
                    expect(service.autoWanted(), preset).toBe(false);
                    expect(service.autoStepDown()?.preset, preset).toBe('low');
                }
            });

            it('leaves High and Ultra to the player: a chosen one is kept, on a strong device, across a reload', () => {
                for (const preset of ['high', 'ultra'] as const) {
                    const service = make();
                    service.setMode(preset);
                    service.recordAutoGuess(strongest);
                    service.recordAutoProbe(240, strongest);
                    expect(service.preset(), preset).toBe(preset);
                    expect(service.settings(), preset).toEqual(graphicsPreset(preset));
                    expect(service.autoStepDown(), preset).toBeNull();
                    expect(reopen().preset(), preset).toBe(preset);
                    TestBed.resetTestingModule();
                    localStorage.clear();
                }
            });
        });

        describe('while the browser asks to save data (owner, 2026-11-19)', () => {
            it('stands at Low, the phone model tier and 512 textures, before any verdict', () => {
                const service = make(false, true);
                expect(service.mode()).toBe('auto');
                expect(service.preset()).toBe('low');
                expect(service.settings()).toEqual(graphicsPreset('low'));
                expect(service.settings()).toMatchObject({ modelTier: 'phone', textureSize: 512 });
                expect(service.autoWanted()).toBe(false);
            });

            it('never climbs above Low from the fps probe, and records no verdict for it', () => {
                const service = make(false, true);
                const run = new GraphicsAutoRun(service, () => undefined);
                run.begin(rtx.gpu);
                // A fast desktop: 120 fps across the probe's whole window and well past it.
                for (let frame = 0; frame <= 200; frame++) run.frame(frame * (1000 / 120));
                run.stop();
                expect(service.preset()).toBe('low');
                expect(service.autoVerdict()).toBeNull();
                // Called directly, the store refuses too.
                service.recordAutoGuess(rtx);
                service.recordAutoProbe(120, rtx);
                expect(service.autoVerdict()).toBeNull();
                expect(service.preset()).toBe('low');
                expect(service.autoStepDown()).toBeNull();
            });

            it('caps a stored verdict at Low and keeps it for when the browser stops asking', () => {
                make().recordAutoProbe(120, rtx);
                const saving = reopen(false, true);
                expect(saving.autoVerdict()).toEqual({ preset: 'medium', probed: true });
                expect(saving.preset()).toBe('low');
                expect(reopen().preset()).toBe('medium');
            });

            it('keeps the software row below Low', () => {
                const service = make(false, true);
                service.noteSoftwareRenderer(service.device('Google SwiftShader'));
                expect(service.preset()).toBe('software');
            });

            it('leaves a preset or a Custom row the player chose alone', () => {
                const service = make(false, true);
                service.setMode('ultra');
                expect(service.settings()).toEqual(graphicsPreset('ultra'));
                expect(reopen(false, true).preset()).toBe('ultra');
                const custom = reopen(false, true);
                custom.setControl('foliageDensity', 0.5);
                expect(custom.preset()).toBeNull();
                expect(custom.settings()).toEqual({ ...graphicsPreset('ultra'), foliageDensity: 0.5 });
            });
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
            expect(service.preset()).toBe('medium');
            expect(service.autoStepDown()).toEqual({ preset: 'low', tell: true });
            expect(service.autoStepDown()).toBeNull();
            // Told once per device: a fresh verdict's step down says nothing.
            const next = reopen();
            next.resetToAuto();
            next.recordAutoProbe(50, rtx);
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

        it('Reset to Auto with a 3D view up stands at the guess from the GPU it told, never the blind Medium', () => {
            const service = make();
            // The camp's context told a software rasteriser; the player had picked Low.
            service.device('Google SwiftShader');
            service.setMode('low');
            service.resetToAuto();
            expect(service.autoVerdict()).toBeNull();
            expect(service.preset()).toBe('software');
            expect(service.autoWanted()).toBe(true);
        });

        describe('on a software rasteriser', () => {
            const swiftShader = { gpu: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', mobile: false };
            const llvmpipe = { gpu: 'llvmpipe (LLVM 15.0.7, 256 bits)', mobile: false };

            it('Auto\'s verdict is the software row at once, final, and kept for the next visit', () => {
                const service = make();
                service.noteSoftwareRenderer(swiftShader);
                expect(service.autoVerdict()).toEqual({ preset: 'software', probed: true });
                expect(service.autoWanted()).toBe(false);
                expect(service.settings()).toEqual(graphicsPreset('software'));
                // The watch never steps below it, and a probe never moves it.
                expect(service.autoStepDown()).toBeNull();
                service.recordAutoProbe(120, swiftShader);
                expect(service.preset()).toBe('software');
                expect(reopen().autoVerdict()).toEqual({ preset: 'software', probed: true });
            });

            it('replaces a verdict an earlier visit stored, and the guess alone picks it too', () => {
                localStorage.setItem(KEY, JSON.stringify({ v: 1, mode: 'auto', limits: DEFAULT_GRAPHICS_LIMITS, auto: { preset: 'low', probed: true } }));
                const service = make();
                expect(service.preset()).toBe('low');
                service.noteSoftwareRenderer(llvmpipe);
                expect(service.autoVerdict()).toEqual({ preset: 'software', probed: true });

                service.setMode('auto');
                service.recordAutoGuess({ gpu: 'Microsoft Basic Render Driver', mobile: false });
                expect(service.autoVerdict()).toEqual({ preset: 'software', probed: false });
            });

            it('leaves a chosen preset alone: the player can still pick Low to Ultra, and Auto brings it back', () => {
                const service = make();
                service.setMode('low');
                service.noteSoftwareRenderer(swiftShader);
                expect(service.autoVerdict()).toBeNull();
                expect(service.settings()).toEqual(graphicsPreset('low'));
                service.setMode('medium');
                expect(service.preset()).toBe('medium');
                service.setMode('auto');
                service.noteSoftwareRenderer(swiftShader);
                expect(service.preset()).toBe('software');
            });

            it('does nothing for a graphics chip, so every other device keeps its verdict', () => {
                const service = make();
                service.recordAutoProbe(50, rtx);
                service.noteSoftwareRenderer(rtx);
                service.noteSoftwareRenderer({ gpu: '', mobile: false });
                expect(service.autoVerdict()).toEqual({ preset: 'medium', probed: true });
            });

            it('Custom from the software row keeps its levers across a reload; a stored "software" mode is not a choice', () => {
                const service = make();
                service.noteSoftwareRenderer(swiftShader);
                service.setControl('bloom', true);
                const custom = { ...graphicsPreset('software'), bloom: true };
                expect(service.settings()).toEqual(custom);
                expect(reopen().settings()).toEqual(custom);

                localStorage.setItem(KEY, JSON.stringify({ v: 1, mode: 'software', limits: DEFAULT_GRAPHICS_LIMITS }));
                expect(reopen().mode()).toBe('auto');
            });
        });

        it('reads the device off navigator and the phone layout query', () => {
            expect(make(true).device('Mali-G78').mobile).toBe(true);
            expect(reopen(false).device('NVIDIA').gpu).toBe('NVIDIA');
        });
    });
});
