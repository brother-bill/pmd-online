import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HOME_RENDERER_STORAGE_KEY, HomeRendererPreferenceService } from './home-renderer-preference.service';

function freshService(): HomeRendererPreferenceService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    return TestBed.inject(HomeRendererPreferenceService);
}

/**
 * The home editor's 2D/3D choice is the DEVICE's (ticket #1583): it lives in
 * localStorage under `pmd:home-renderer` and is nobody's save data — the save
 * and the wire never see it. With nothing stored the editor wants 3D (owner
 * playtest 2026-10-07); whether the device can draw it is the editor's check.
 */
describe('HomeRendererPreferenceService (ticket #1583)', () => {
    beforeEach(() => localStorage.removeItem(HOME_RENDERER_STORAGE_KEY));
    afterEach(() => localStorage.removeItem(HOME_RENDERER_STORAGE_KEY));

    it('is stored under pmd:home-renderer', () => {
        expect(HOME_RENDERER_STORAGE_KEY).toBe('pmd:home-renderer');
    });

    it('defaults to 3D, and stores nothing until the player chooses', () => {
        const service = freshService();
        expect(service.renderer()).toBe('3d');
        expect(service.choice()).toBeNull();
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();
    });

    it('lets a stored 2D win over the default', () => {
        localStorage.setItem(HOME_RENDERER_STORAGE_KEY, '2d');
        const service = freshService();
        expect(service.renderer()).toBe('2d');
        expect(service.choice()).toBe('2d');
    });

    it('survives a reload after switching to 3D', () => {
        freshService().setRenderer('3d');

        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('3d');
        expect(freshService().renderer()).toBe('3d');
    });

    it('persists switching back to 2D', () => {
        const service = freshService();
        service.setRenderer('3d');
        service.setRenderer('2d');

        expect(freshService().renderer()).toBe('2d');
    });

    it.each(['2d', '3d'] as const)('clears a live %s choice and reloads with no stored choice', renderer => {
        const service = freshService();
        service.setRenderer(renderer);
        service.clearChoice();

        expect(service.choice()).toBeNull();
        expect(service.renderer()).toBe('3d');
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();
        const reloaded = freshService();
        expect(reloaded.choice()).toBeNull();
        expect(reloaded.renderer()).toBe('3d');
    });

    it('clears the live choice even when storage refuses removal', () => {
        const service = freshService();
        service.setRenderer('2d');
        const removeItem = Storage.prototype.removeItem;
        Storage.prototype.removeItem = () => { throw new Error('SecurityError'); };
        try {
            service.clearChoice();
        } finally {
            Storage.prototype.removeItem = removeItem;
        }
        expect(service.choice()).toBeNull();
        expect(service.renderer()).toBe('3d');
    });

    it('treats an unknown stored renderer as no choice at all', () => {
        localStorage.setItem(HOME_RENDERER_STORAGE_KEY, 'vr');

        const service = freshService();
        expect(service.choice()).toBeNull();
        expect(service.renderer()).toBe('3d');
    });

    it('still answers when storage refuses it, for this session', () => {
        const service = freshService();
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = () => {
            throw new Error('QuotaExceededError');
        };
        try {
            service.setRenderer('3d');
        } finally {
            Storage.prototype.setItem = setItem;
        }
        expect(service.renderer()).toBe('3d');
    });
});
