import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CAMP_RENDERER_PREVIEW_KEY, CAMP_RENDERER_STORAGE_KEY, CampRendererPreferenceService } from './camp-renderer-preference.service';
import { HOME_RENDERER_STORAGE_KEY, HomeRendererPreferenceService } from './home-renderer-preference.service';

function freshService(): CampRendererPreferenceService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    return TestBed.inject(CampRendererPreferenceService);
}

/**
 * The camp's 2D/3D choice is the DEVICE's (ticket #3303), apart from the
 * room's: it lives in localStorage under `pmd:camp-renderer-v2` and is
 * nobody's save data. With nothing stored the camp opens in 3D (owner
 * 2026-11-05); the device gate is `Camp3dWalkService`'s, not this.
 */
describe('CampRendererPreferenceService (ticket #3303)', () => {
    beforeEach(() => {
        localStorage.removeItem(CAMP_RENDERER_STORAGE_KEY);
        localStorage.removeItem(CAMP_RENDERER_PREVIEW_KEY);
        localStorage.removeItem(HOME_RENDERER_STORAGE_KEY);
    });
    afterEach(() => {
        localStorage.removeItem(CAMP_RENDERER_STORAGE_KEY);
        localStorage.removeItem(CAMP_RENDERER_PREVIEW_KEY);
        localStorage.removeItem(HOME_RENDERER_STORAGE_KEY);
    });

    it('is stored under pmd:camp-renderer-v2, a key of its own', () => {
        expect(CAMP_RENDERER_STORAGE_KEY).toBe('pmd:camp-renderer-v2');
        expect(CAMP_RENDERER_STORAGE_KEY).not.toBe(HOME_RENDERER_STORAGE_KEY);
        expect(CAMP_RENDERER_STORAGE_KEY).not.toBe(CAMP_RENDERER_PREVIEW_KEY);
    });

    it('defaults to 3D, and stores nothing until the player chooses', () => {
        const service = freshService();
        expect(service.renderer()).toBe('3d');
        expect(service.choice()).toBeNull();
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBeNull();
    });

    it('lets a stored 2D win over the default, and ignores junk', () => {
        localStorage.setItem(CAMP_RENDERER_STORAGE_KEY, '2d');
        expect(freshService().renderer()).toBe('2d');
        expect(freshService().choice()).toBe('2d');
        localStorage.setItem(CAMP_RENDERER_STORAGE_KEY, 'vr');
        expect(freshService().renderer()).toBe('3d');
        expect(freshService().choice()).toBeNull();
    });

    it("drops the opt-in preview's stored choice once, unread", () => {
        localStorage.setItem(CAMP_RENDERER_PREVIEW_KEY, '2d');
        const service = freshService();
        expect(service.renderer()).toBe('3d');
        expect(service.choice()).toBeNull();
        expect(localStorage.getItem(CAMP_RENDERER_PREVIEW_KEY)).toBeNull();
        // The first choice after it is the device's, and it is kept.
        service.setRenderer('2d');
        expect(freshService().renderer()).toBe('2d');
    });

    it('survives a reload after switching to 3D, and back', () => {
        freshService().setRenderer('3d');
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBe('3d');
        expect(freshService().renderer()).toBe('3d');
        freshService().setRenderer('2d');
        expect(freshService().renderer()).toBe('2d');
        expect(freshService().choice()).toBe('2d');
    });

    it("never reads or writes the room's choice", () => {
        localStorage.setItem(HOME_RENDERER_STORAGE_KEY, '2d');
        const service = freshService();
        expect(service.renderer()).toBe('3d');
        service.setRenderer('2d');
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('2d');
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        expect(TestBed.inject(HomeRendererPreferenceService).renderer()).toBe('2d');
        localStorage.setItem(HOME_RENDERER_STORAGE_KEY, '3d');
        expect(freshService().renderer()).toBe('2d');
    });

    it('clears a live choice and reloads with no stored choice', () => {
        const service = freshService();
        service.setRenderer('2d');
        service.clearChoice();
        expect(service.choice()).toBeNull();
        expect(service.renderer()).toBe('3d');
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBeNull();
        expect(freshService().choice()).toBeNull();
    });

    it('keeps the choice for the session when storage refuses it', () => {
        const service = freshService();
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = () => { throw new Error('QuotaExceededError'); };
        try {
            service.setRenderer('2d');
        } finally {
            Storage.prototype.setItem = setItem;
        }
        expect(service.renderer()).toBe('2d');
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBeNull();
    });
});
