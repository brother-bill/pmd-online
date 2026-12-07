// Importing the overlay pulls in every scene overlay behind it, and the real
// Phaser bundle can't boot under jsdom. Stubbed from the ONE shared factory —
// never re-inline an emitter here; see `src/testing/phaser.mock.ts`.
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import {
    MIN_UI_MAGNIFICATION,
    UI_DESIGN_FONT_SCALE,
    UI_SCALE_PREF_DEFAULT,
    UI_SCALE_PREF_MAX,
    UI_SCALE_PREF_MIN,
    UI_SCALE_PREF_STEPS,
    UI_SCALE_VARS,
    uiMagnificationFloor,
} from '../../../shared/config/ui-scale.config';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { BaseUiOverlayComponent } from './base-ui-overlay.component';

const STORAGE_KEY = 'pmd:ui-settings';

/**
 * The applied half of the UI-size setting: that the player's preference
 * actually reaches the CSS custom properties the whole interface is drawn
 * from, live, without a reload.
 *
 * This drives the REAL component — `ui-scale.config.spec.ts` already proves
 * the arithmetic, so re-checking the numbers here would prove nothing new.
 * What is only true of the component is the wiring: that it feeds the
 * service's signal into `computeUiScaleVars`, that it writes the result to
 * `:root` (where a portalled CDK dialog can see it, not on its own host),
 * and that a preference change republishes without waiting for a resize
 * that may never come — the setting is changed from a dialog, and nothing
 * resizes when you drag its slider.
 */

/** jsdom has no ResizeObserver; this one lets the spec BE the resize. */
class FakeResizeObserver {
    static callbacks: ResizeObserverCallback[] = [];
    static observed: Element[] = [];

    constructor(private readonly callback: ResizeObserverCallback) {
        FakeResizeObserver.callbacks.push(callback);
    }

    observe(target: Element): void {
        FakeResizeObserver.observed.push(target);
    }

    disconnect(): void {
        FakeResizeObserver.callbacks = FakeResizeObserver.callbacks.filter(
            cb => cb !== this.callback,
        );
    }

    unobserve(): void {}
}

/** Fire every live observer with a container of this size. */
function resizeTo(width: number, height: number): void {
    const entry = { contentRect: { width, height } } as unknown as ResizeObserverEntry;
    for (const callback of [...FakeResizeObserver.callbacks]) {
        callback([entry], null as unknown as ResizeObserver);
    }
}

const published = (name: string) =>
    document.documentElement.style.getPropertyValue(name).trim();

const magnification = () => Number.parseFloat(published('--ui-magnification'));

async function setup() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [{ provide: TranslationService, useValue: { instant: (key: string) => key } }],
    });
    // The overlay's real template pulls in every scene overlay (and Phaser
    // behind them). The behaviour under test is entirely in the class, so
    // the template is stubbed and the class is left completely alone.
    TestBed.overrideComponent(BaseUiOverlayComponent, {
        set: { template: '<div class="overlay-wrapper"></div>', imports: [], styles: [] },
    });
    // The real template @defers the café's HUD, which makes the metadata async.
    await TestBed.compileComponents();

    const settings = TestBed.inject(UiSettingsService);
    const fixture = TestBed.createComponent(BaseUiOverlayComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, settings };
}

describe('UI size preference → the published custom properties', () => {
    let originalResizeObserver: typeof ResizeObserver | undefined;

    beforeEach(() => {
        localStorage.removeItem(STORAGE_KEY);
        FakeResizeObserver.callbacks = [];
        FakeResizeObserver.observed = [];
        originalResizeObserver = globalThis.ResizeObserver;
        globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
    });

    afterEach(() => {
        if (originalResizeObserver) globalThis.ResizeObserver = originalResizeObserver;
        else delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
        for (const name of UI_SCALE_VARS) {
            document.documentElement.style.removeProperty(name);
        }
        localStorage.removeItem(STORAGE_KEY);
    });

    it('publishes the automatic magnification at the default setting', async () => {
        const { settings } = await setup();
        expect(settings.scale()).toBe(UI_SCALE_PREF_DEFAULT);
        resizeTo(1920, 1080);
        expect(magnification()).toBe(UI_DESIGN_FONT_SCALE);
        expect(published('--ui-scale')).toBe('1');
    });

    it('applies a change live, with no resize and no reload', async () => {
        const { fixture, settings } = await setup();
        resizeTo(1920, 1080);
        expect(magnification()).toBe(UI_DESIGN_FONT_SCALE);

        settings.setScale(1.5);
        fixture.detectChanges();
        await fixture.whenStable();

        // The whole interface moves together because both chains read these:
        // the pane zoom IS --ui-magnification, and the HUD's transform x its
        // font multiplier is the same number by construction.
        expect(magnification()).toBeCloseTo(UI_DESIGN_FONT_SCALE * 1.5, 10);
        expect(Number.parseFloat(published('--ui-scale'))).toBeCloseTo(1.5, 10);
        expect(Number.parseFloat(published('--ui-dialog-zoom-inv'))).toBeCloseTo(
            1 / (UI_DESIGN_FONT_SCALE * 1.5),
            10,
        );
    });

    it('moves the design box with the setting, so edge anchors stay on the edges', async () => {
        const { fixture, settings } = await setup();
        resizeTo(1920, 1080);
        expect(published('--ui-box-w')).toBe('1920px');

        settings.setScale(UI_SCALE_PREF_MAX);
        fixture.detectChanges();
        await fixture.whenStable();

        // 2x costs design-space AREA, never position: the box still covers
        // the container exactly (960 design px x scale 2 = the real 1920).
        expect(Number.parseFloat(published('--ui-box-w'))).toBeCloseTo(960, 6);
        expect(Number.parseFloat(published('--ui-box-h'))).toBeCloseTo(540, 6);
    });

    it('publishes every step of the range', async () => {
        const { fixture, settings } = await setup();
        resizeTo(1920, 1080);
        for (const step of UI_SCALE_PREF_STEPS) {
            settings.setScale(step);
            fixture.detectChanges();
            await fixture.whenStable();
            expect(magnification(), `${step}x`).toBeCloseTo(UI_DESIGN_FONT_SCALE * step, 10);
        }
    });

    it('takes the smallest setting on a phone too, floor and all', async () => {
        const { fixture, settings } = await setup();
        settings.setScale(UI_SCALE_PREF_MIN);
        fixture.detectChanges();
        resizeTo(390, 844);
        // The floor, not the constant: on a 390px-wide container
        // MIN_UI_MAGNIFICATION is capped by the reflow budget the width can
        // grant (uiMagnificationFloor, ui-scale.config.ts). A reduction takes
        // that floor down with it (Discord 2026-12-05, owner dec7 review
        // 2026-12-06): 75% on a phone is 75% of what 100% publishes.
        expect(magnification()).toBeCloseTo(uiMagnificationFloor(390) * UI_SCALE_PREF_MIN, 10);
        expect(uiMagnificationFloor(390)).toBeLessThan(MIN_UI_MAGNIFICATION);
    });

    it('restores the stored preference on the next page load', async () => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1.75 }));
        const { settings } = await setup();
        expect(settings.scale()).toBe(1.75);
        // The first measurement of a fresh load already carries it — there is
        // no flash of the default size before the preference is applied.
        resizeTo(1920, 1080);
        expect(magnification()).toBeCloseTo(UI_DESIGN_FONT_SCALE * 1.75, 10);
    });

    it('publishes onto :root rather than its own host', async () => {
        const { fixture } = await setup();
        resizeTo(1920, 1080);
        // Dialogs portal to the body-level CDK overlay container; properties
        // set on a descendant of this component would never reach them.
        const host = fixture.nativeElement as HTMLElement;
        for (const name of UI_SCALE_VARS) {
            expect(published(name), name).not.toBe('');
            expect(host.style.getPropertyValue(name), name).toBe('');
        }
        expect(FakeResizeObserver.observed).toContain(host);
    });

    it('cleans every property off :root when it is destroyed', async () => {
        const { fixture } = await setup();
        resizeTo(1920, 1080);
        fixture.destroy();
        for (const name of UI_SCALE_VARS) {
            expect(published(name), name).toBe('');
        }
    });
});
