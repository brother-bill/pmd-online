import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    CAFE_RENDERER_STORAGE_KEY,
    CafeRendererPreferenceService,
} from './cafe-renderer-preference.service';

function freshService(): CafeRendererPreferenceService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    return TestBed.inject(CafeRendererPreferenceService);
}

describe('CafeRendererPreferenceService (doc 48 C3D-10)', () => {
    beforeEach(() => localStorage.removeItem(CAFE_RENDERER_STORAGE_KEY));
    afterEach(() => localStorage.removeItem(CAFE_RENDERER_STORAGE_KEY));

    it('defaults to the equivalent 2D renderer', () => {
        expect(freshService().renderer()).toBe('2d');
    });

    it('survives a reload after choosing the 3D door', () => {
        freshService().setRenderer('3d');

        expect(freshService().renderer()).toBe('3d');
    });

    it('persists returning to the 2D door', () => {
        const service = freshService();
        service.setRenderer('3d');
        service.setRenderer('2d');

        expect(freshService().renderer()).toBe('2d');
    });

    it('ignores an unknown stored renderer', () => {
        localStorage.setItem(CAFE_RENDERER_STORAGE_KEY, 'vr');

        expect(freshService().renderer()).toBe('2d');
    });
});
