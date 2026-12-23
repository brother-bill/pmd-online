import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_RENDERER_PREVIEW_KEY, CAMP_RENDERER_STORAGE_KEY, CampRendererPreferenceService } from './camp-renderer-preference.service';
import { HomeRendererPreferenceService } from './home-renderer-preference.service';

/** A service as a page load builds it. */
function freshService(): CampRendererPreferenceService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    return TestBed.inject(CampRendererPreferenceService);
}

/**
 * The camp is always wanted in 3D (owner 2026-12-21: "get rid of 2d view for
 * everyone"): nothing is stored, and a choice an older build stored is
 * dropped unread, or that player would never leave 2D. `setRenderer` is a
 * test's pin, for the page. Whether the device can draw 3D is not asked here.
 */
describe('CampRendererPreferenceService', () => {
    it('wants 3D, and stores nothing', () => {
        const service = freshService();
        expect(service.renderer()).toBe('3d');
        expect(service.choice()).toBeNull();
        expect(localStorage.length).toBe(0);
    });

    it.each([
        [CAMP_RENDERER_STORAGE_KEY, '2d'],
        [CAMP_RENDERER_STORAGE_KEY, '3d'],
        [CAMP_RENDERER_PREVIEW_KEY, '2d'],
    ])('drops what an older build stored under %s (%s), and opens in 3D', (key, stored) => {
        localStorage.setItem(key, stored);
        const service = freshService();
        expect(service.renderer()).toBe('3d');
        expect(service.choice()).toBeNull();
        expect(localStorage.getItem(key)).toBeNull();
    });

    it('keeps a pin for the page alone', () => {
        const service = freshService();
        service.setRenderer('2d');
        expect(service.renderer()).toBe('2d');
        expect(service.choice()).toBe('2d');
        expect(localStorage.length).toBe(0);
        expect(freshService().renderer()).toBe('3d');
    });

    it.each(['2d', '3d'] as const)('clears a %s pin', renderer => {
        const service = freshService();
        service.setRenderer(renderer);
        service.clearChoice();
        expect(service.choice()).toBeNull();
        expect(service.renderer()).toBe('3d');
    });

    it('pins the camp apart from the room', () => {
        const camp = freshService();
        const room = TestBed.inject(HomeRendererPreferenceService);
        camp.setRenderer('2d');
        expect(room.renderer()).toBe('3d');
        camp.clearChoice();
        room.setRenderer('2d');
        expect(camp.renderer()).toBe('3d');
    });

    it('opens in 3D where the browser blocks storage', () => {
        const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('SecurityError'); });
        try {
            const service = freshService();
            expect(removeItem).toHaveBeenCalled();
            expect(service.renderer()).toBe('3d');
        } finally {
            removeItem.mockRestore();
        }
    });
});
