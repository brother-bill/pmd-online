import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { GraphicsSettingsService } from '../../../../../core/services/graphics/graphics-settings.service';
import { InputBindingsService } from '../../../../../core/services/input/input-bindings.service';
import { PerformanceOverlayService } from '../../../../../core/services/performance-overlay/performance-overlay.service';
import { GRAPHICS } from '../../../../../shared/config/graphics.config';
import { INPUT_ACTIONS } from '../../../../../shared/config/input-bindings.config';
import { DEFAULT_GRAPHICS_LIMITS, graphicsPreset } from '../../../../../shared/lib/graphics/graphics-settings';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { HOME_DEVICE_CANNOT_DRAW_3D, View2dOnlyService } from '../../../../home/services/view-2d-only.service';
import { VideoSettingsSectionComponent } from './video-settings-section.component';

/**
 * Settings → Video (#3531): the quality's radios with their one line each,
 * Reset to Auto, and the Advanced controls, every one a native control the
 * keyboard and the pad already reach in this dialog, writing the store a
 * 3D view applies live. The English is the shipped pack (`enTranslation`),
 * so a missing key fails here.
 */

let fixture: ComponentFixture<VideoSettingsSectionComponent>;
let el: HTMLElement;
let graphics: GraphicsSettingsService;
let confirm: ReturnType<typeof vi.fn<DialogService['confirm']>>;

function render(): void {
    fixture.detectChanges();
}

const radios = (name: string) => [...el.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${name}"]`)];
const checked = (name: string) => radios(name).find(radio => radio.checked)?.value;
const labelOf = (input: HTMLInputElement) => input.closest('label')!.textContent!.trim();
const button = (cls: string) => el.querySelector<HTMLButtonElement>(`button.${cls}`)!;

/** Pick a radio the way the keyboard and the pad do: check it and fire `change`. */
function pick(input: HTMLInputElement): void {
    input.checked = true;
    input.dispatchEvent(new Event('change'));
    render();
}

function setUp(cannotDraw = false): void {
    confirm = vi.fn<DialogService['confirm']>(async () => true);
    TestBed.configureTestingModule({
        imports: [VideoSettingsSectionComponent],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: DialogService, useValue: { confirm } },
            { provide: HOME_DEVICE_CANNOT_DRAW_3D, useValue: () => cannotDraw },
        ],
    });
    graphics = TestBed.inject(GraphicsSettingsService);
    fixture = TestBed.createComponent(VideoSettingsSectionComponent);
    el = fixture.nativeElement;
    document.body.append(el);
    render();
}

beforeEach(() => setUp());

afterEach(() => {
    el.remove();
    TestBed.resetTestingModule();
});

describe('the simple camp (owner 2026-12-29)', () => {
    const box = () => el.querySelector<HTMLInputElement>('#video-simple-camp');
    const press = async (): Promise<void> => {
        box()!.click();
        await fixture.whenStable();
        render();
    };

    it('says what it is before it is touched, and warns before it is on: no decorating, nothing lost, the way back', async () => {
        const modes = TestBed.inject(View2dOnlyService);
        expect(labelOf(box()!)).toBe('Simple camp (2D)');
        expect(el.querySelector(`#${box()!.getAttribute('aria-describedby')}`)!.textContent).toContain("can't decorate");
        let answer = (_: boolean): void => undefined;
        confirm.mockImplementation(() => new Promise(done => { answer = done; }));
        await press();
        const asked = confirm.mock.lastCall![0];
        expect(asked.title).toBe('Switch to the simple camp?');
        for (const word of ["can't decorate", 'Nothing is lost', 'at any time']) expect(asked.body).toContain(word);
        expect([box()!.checked, modes.simple()], 'not before the answer').toEqual([false, false]);
        answer(true);
        await fixture.whenStable();
        render();
        expect([box()!.checked, modes.simple()]).toEqual([true, true]);
        expect(el.textContent).toContain('The simple camp is on.');
    });

    it('stays in 3D when the player thinks better of it', async () => {
        confirm.mockResolvedValue(false);
        await press();
        expect([box()!.checked, TestBed.inject(View2dOnlyService).simple()]).toEqual([false, false]);
    });

    it('goes back to 3D at once, with nothing asked', async () => {
        TestBed.inject(View2dOnlyService).choose(true);
        render();
        expect(box()!.checked).toBe(true);
        await press();
        expect([box()!.checked, TestBed.inject(View2dOnlyService).simple()]).toEqual([false, false]);
        expect(confirm).not.toHaveBeenCalled();
        expect(el.textContent).toContain('Your camp is in 3D again.');
    });

    it('is no choice on a device that cannot draw 3D', () => {
        el.remove();
        TestBed.resetTestingModule();
        setUp(true);
        expect(box()).toBeNull();
    });
});

describe('VideoSettingsSectionComponent', () => {
    it('offers Auto and the four presets in a named radio group, each with its one-line description', () => {
        expect(el.querySelector('h2')!.textContent).toBe('Video');
        const group = el.querySelector('[role="radiogroup"]')!;
        expect(el.querySelector(`#${group.getAttribute('aria-labelledby')}`)!.textContent).toBe('Quality');
        expect(radios('pmd-video-quality').map(labelOf)).toEqual(['Auto', 'Low', 'Medium', 'High', 'Ultra']);
        expect(checked('pmd-video-quality')).toBe('auto');
        for (const radio of radios('pmd-video-quality')) {
            const desc = el.querySelector(`#${radio.getAttribute('aria-describedby')}`)!.textContent!.trim();
            expect(desc.length, radio.value).toBeGreaterThan(20);
        }
        // Auto says it has not picked yet.
        expect(el.querySelector('#video-quality-auto-desc')!.textContent).toContain('first time you open the camp in 3D');
    });

    it('a preset radio sets the store, and Auto then says what it picked', () => {
        pick(radios('pmd-video-quality').find(radio => radio.value === 'low')!);
        expect(graphics.mode()).toBe('low');
        expect(graphics.settings()).toEqual(graphicsPreset('low'));
        graphics.setMode('auto');
        // A strong desktop drawing fast: Auto says Medium, its ceiling (owner, 2026-12-06).
        graphics.recordAutoProbe(60, { gpu: 'NVIDIA GeForce RTX 3070', memoryGb: 16, mobile: false });
        render();
        expect(el.querySelector('#video-quality-auto-desc')!.textContent).toContain('Using Medium on this device.');
    });

    it('Auto names Medium, never High or Ultra, for a verdict an earlier build stored above it', () => {
        localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode: 'auto', limits: DEFAULT_GRAPHICS_LIMITS, auto: { preset: 'ultra', probed: true } }));
        el.remove();
        TestBed.resetTestingModule();
        setUp();
        expect(graphics.mode()).toBe('auto');
        expect(el.querySelector('#video-quality-auto-desc')!.textContent).toContain('Using Medium on this device.');
    });

    it('Advanced is a disclosure: closed at first, its button says so, and opens the controls', () => {
        const toggle = button('video-advanced');
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(el.querySelector('#video-advanced')).toBeNull();
        toggle.click();
        render();
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(el.querySelector('#video-advanced')).not.toBeNull();
        expect(radios('pmd-video-texture').map(labelOf)).toEqual(['512 px', '1024 px', '2048 px']);
        expect(radios('pmd-video-shadow').map(labelOf)).toEqual(['Off', 'Low', 'Medium', 'High']);
        expect(radios('pmd-video-dpr').map(labelOf)).toEqual(['1×', '1.5×', '2×']);
        expect(radios('pmd-video-fps').map(labelOf)).toEqual(['30 fps', '60 fps', 'Unlimited']);
        // Every control has a name.
        for (const input of el.querySelectorAll<HTMLInputElement>('#video-advanced input[id]')) {
            expect(input.labels?.[0]?.textContent?.trim(), input.id).toBeTruthy();
        }
    });

    it('shows the row in force, and any Advanced control makes it Custom, said aloud once', () => {
        graphics.setMode('high');
        button('video-advanced').click();
        render();
        expect(checked('pmd-video-texture')).toBe('1024');
        expect(checked('pmd-video-shadow')).toBe('2048');
        expect(el.querySelector<HTMLInputElement>('#video-ao')!.checked).toBe(true);
        const foliage = el.querySelector<HTMLInputElement>('#video-foliage')!;
        expect(foliage.value).toBe('85');
        expect(foliage.getAttribute('aria-valuetext')).toBe('85%');
        expect(el.querySelector<HTMLInputElement>('#video-draw')!.getAttribute('aria-valuetext')).toBe('90 m');

        pick(radios('pmd-video-texture').find(radio => radio.value === '512')!);
        expect(graphics.mode()).toBe('custom');
        expect(graphics.settings()).toMatchObject({ textureSize: 512, modelTier: 'phone', shadowMapSize: 2048 });
        expect(radios('pmd-video-quality').map(labelOf)).toEqual(['Auto', 'Low', 'Medium', 'High', 'Ultra', 'Custom']);
        expect(checked('pmd-video-quality')).toBe('custom');
        expect(el.querySelector('p.sr-only[role="status"]')!.textContent).toBe('Video quality is now Custom.');

        const ao = el.querySelector<HTMLInputElement>('#video-ao')!;
        ao.checked = false;
        ao.dispatchEvent(new Event('change'));
        foliage.value = '50';
        foliage.dispatchEvent(new Event('input'));
        const scale = el.querySelector<HTMLInputElement>('#video-scale')!;
        expect([scale.min, scale.max, scale.step]).toEqual(['50', '150', '5']);
        scale.value = '60';
        scale.dispatchEvent(new Event('input'));
        render();
        expect(graphics.settings()).toMatchObject({ ambientOcclusion: false, foliageDensity: 0.5, renderScale: 0.6 });
    });

    it('the caps change the limits and leave the quality as it was', () => {
        graphics.setMode('medium');
        button('video-advanced').click();
        render();
        expect(checked('pmd-video-fps')).toBe('0');
        pick(radios('pmd-video-fps').find(radio => radio.value === '30')!);
        pick(radios('pmd-video-dpr').find(radio => radio.value === '1')!);
        expect(graphics.limits()).toEqual({ devicePixelRatioCap: 1, fpsCap: 30 });
        expect(graphics.mode()).toBe('medium');
        expect(GRAPHICS.controls.devicePixelRatioCaps).toEqual([1, 1.5, 2]);
    });

    it('Reset to Auto puts back Auto and both caps, keeps focus on itself, and says so', () => {
        graphics.setMode('ultra');
        graphics.setLimit('fpsCap', 60);
        render();
        const reset = button('video-reset');
        reset.focus();
        reset.click();
        render();
        expect(graphics.mode()).toBe('auto');
        expect(graphics.limits()).toEqual(DEFAULT_GRAPHICS_LIMITS);
        expect(reset.disabled).toBe(false);
        expect(document.activeElement).toBe(reset);
        expect(el.querySelector('p.sr-only[role="status"]')!.textContent).toBe('Video quality reset to Auto.');
        expect(checked('pmd-video-quality')).toBe('auto');
    });

    it('builds every button from the shared library, and every input is a native control', () => {
        button('video-advanced').click();
        render();
        for (const b of el.querySelectorAll('button')) expect(b.classList.contains('lib-game-btn'), b.textContent!).toBe(true);
        for (const range of el.querySelectorAll('input[type="range"]')) expect(range.classList.contains('lib-game-range')).toBe(true);
    });

    it('Show performance turns the overlay on and off, and its hint names the key while it has one', () => {
        const overlay = TestBed.inject(PerformanceOverlayService);
        const box = el.querySelector<HTMLInputElement>('#video-performance')!;
        const hint = () => el.querySelector(`#${box.getAttribute('aria-describedby')}`)!.textContent!;
        expect(labelOf(box)).toBe('Show performance');
        expect(box.checked).toBe(false);
        expect(hint()).toContain('Ctrl + Shift + F');
        box.click();
        render();
        expect(overlay.shown()).toBe(true);
        overlay.toggle();
        render();
        expect(box.checked).toBe(false);
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.PERFORMANCE_OVERLAY, { keys: [] });
        render();
        expect(hint()).not.toContain('turns it on or off');
        TestBed.inject(InputBindingsService).reset(INPUT_ACTIONS.PERFORMANCE_OVERLAY);
    });
});
