import { TestBed } from '@angular/core/testing';
import {
    UI_SCALE_PREF_DEFAULT,
    UI_SCALE_PREF_MAX,
    UI_SCALE_PREF_MIN,
    UI_SCALE_PREF_STEPS,
} from '../../../shared/config/ui-scale.config';
import { UiSettingsService } from './ui-settings.service';

const STORAGE_KEY = 'pmd:ui-settings';

/**
 * The persistence half of the UI-size setting (WCAG 2.2 SC 1.4.4).
 *
 * "Survives a reload" is the acceptance criterion, and the only honest way
 * to test it without a browser is to build a SECOND service off the storage
 * the first one wrote — a fresh injector reads localStorage in its
 * constructor exactly as a page load does.
 */
function freshService(): UiSettingsService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    return TestBed.inject(UiSettingsService);
}

describe('UiSettingsService', () => {
    beforeEach(() => localStorage.removeItem(STORAGE_KEY));
    afterEach(() => localStorage.removeItem(STORAGE_KEY));

    it('starts at the default with nothing stored', () => {
        expect(freshService().scale()).toBe(UI_SCALE_PREF_DEFAULT);
    });

    it('survives a reload', () => {
        freshService().setScale(1.5);
        // A new injector = a new page load: the value comes back from storage,
        // not from the signal the first instance happened to be holding.
        expect(freshService().scale()).toBe(1.5);
    });

    it('persists every step of the range', () => {
        for (const step of UI_SCALE_PREF_STEPS) {
            freshService().setScale(step);
            expect(freshService().scale(), `${step}x`).toBe(step);
        }
    });

    it('writes a versioned blob, like the audio settings beside it', () => {
        freshService().setScale(1.25);
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<
            string,
            unknown
        >;
        expect(stored['scale']).toBe(1.25);
        expect(stored['v']).toBe(1);
    });

    it('clamps what it stores, so an out-of-range write cannot round-trip', () => {
        const service = freshService();
        service.setScale(99);
        expect(service.scale()).toBe(UI_SCALE_PREF_MAX);
        service.setScale(0);
        expect(service.scale()).toBe(UI_SCALE_PREF_MIN);
        expect(freshService().scale()).toBe(UI_SCALE_PREF_MIN);
    });

    it('clamps what it reads, so a hand-edited blob cannot either', () => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 12 }));
        expect(freshService().scale()).toBe(UI_SCALE_PREF_MAX);
        // ...and an off-grid value lands on a real step rather than between two
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1.31 }));
        expect(UI_SCALE_PREF_STEPS).toContain(freshService().scale());
    });

    it('keeps the default when storage is corrupt', () => {
        localStorage.setItem(STORAGE_KEY, 'not json {');
        expect(freshService().scale()).toBe(UI_SCALE_PREF_DEFAULT);
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 'large' }));
        expect(freshService().scale()).toBe(UI_SCALE_PREF_DEFAULT);
    });

    it('resets to the marked default and persists that too', () => {
        freshService().setScale(UI_SCALE_PREF_MAX);
        const service = freshService();
        expect(service.scale()).toBe(UI_SCALE_PREF_MAX);
        service.resetScale();
        expect(service.scale()).toBe(UI_SCALE_PREF_DEFAULT);
        expect(freshService().scale()).toBe(UI_SCALE_PREF_DEFAULT);
    });

    it('does not share a key with the audio settings', () => {
        // Same mechanism, separate blobs: changing UI size must not be able
        // to reset someone's volumes (or vice versa).
        freshService().setScale(1.75);
        expect(localStorage.getItem('pmd:audio-settings')).toBeNull();
    });
});
