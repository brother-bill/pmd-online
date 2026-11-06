import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VIEW_3D_PINCH_LEARNED_KEY, VIEW_3D_TOOLS_COLLAPSED_KEY, View3dTouchService } from './view-3d-touch.service';

describe('View3dTouchService', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('starts with the pinch unlearned and the strip unfolded on a new device', () => {
        const touch = TestBed.inject(View3dTouchService);
        expect(touch.pinchLearned()).toBe(false);
        expect(touch.toolsCollapsed()).toBe(false);
    });

    it('remembers a learned pinch and a folded strip on the device', () => {
        const touch = TestBed.inject(View3dTouchService);
        touch.markPinchLearned();
        touch.setToolsCollapsed(true);
        expect(touch.pinchLearned()).toBe(true);
        expect(localStorage.getItem(VIEW_3D_PINCH_LEARNED_KEY)).toBe('seen');
        expect(localStorage.getItem(VIEW_3D_TOOLS_COLLAPSED_KEY)).toBe('collapsed');
        TestBed.resetTestingModule();
        const again = TestBed.inject(View3dTouchService);
        expect(again.pinchLearned()).toBe(true);
        expect(again.toolsCollapsed()).toBe(true);
        // Unfolding clears the record rather than writing a second value.
        again.setToolsCollapsed(false);
        expect(localStorage.getItem(VIEW_3D_TOOLS_COLLAPSED_KEY)).toBeNull();
    });

    it('carries both for the session when storage is blocked', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
        const touch = TestBed.inject(View3dTouchService);
        expect(touch.pinchLearned()).toBe(false);
        touch.markPinchLearned();
        touch.setToolsCollapsed(true);
        expect(touch.pinchLearned()).toBe(true);
        expect(touch.toolsCollapsed()).toBe(true);
    });
});
